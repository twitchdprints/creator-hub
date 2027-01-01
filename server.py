#!/usr/bin/env python3
"""TwitchdPrints Creator Hub — standard library only."""
from contextlib import closing as _sqlite_closing
import argparse
import getpass, secrets, time, threading
from http.cookies import SimpleCookie
from modules import FIELDS, extend, valid_extra, set_password, password_exists, verify_password, read_config, BackupWorker, youtube_snapshot
import json
from datetime import datetime, timezone, timedelta
import re
from hub21 import YoutubeWorker
from nas_backup import NasBackupMonitor
from workstation_backup import WorkstationBackupMonitor
from klipper_monitor import MoonrakerMonitor, monitor_environment_allowed
from agent30 import Agent, AgentError
import os
import socket
import sqlite3
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parent
MAX_BODY = 20 * 1024 * 1024
EMPTY = {"projects": [], "equipment": [], "events": []}


# RC.14: authoritative project modification metadata.
def project_modified_datetime(value):
    """Return a valid UTC timestamp or None for legacy records."""
    if not isinstance(value, str):
        return None

    if not re.fullmatch(
        r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z",
        value
    ):
        return None

    try:
        return datetime.fromisoformat(
            value.replace('Z', '+00:00')
        )
    except ValueError:
        return None


def apply_project_modified_metadata(previous, proposed, now=None):
    """Stamp changed projects without altering legacy history."""
    stamp = now if now is not None else datetime.now(timezone.utc)

    if stamp.tzinfo is None:
        raise ValueError('Modification time must be timezone-aware.')

    stamp = stamp.astimezone(timezone.utc)

    before = {
        p['id']: p for p in previous.get('projects', [])
    }

    def content(project):
        return {
            k: v for k, v in project.items()
            if k != 'modifiedAt'
        }

    for project in proposed.get('projects', []):
        old = before.get(project['id'])

        # Incoming metadata is not authoritative.
        project.pop('modifiedAt', None)

        old_stamp = project_modified_datetime(
            old.get('modifiedAt')
        ) if old is not None else None

        if old is not None and content(old) == content(project):
            if old_stamp is not None:
                project['modifiedAt'] = old['modifiedAt']
            continue

        # Ensure a genuine edit advances its previous timestamp,
        # even if the host clock has not advanced.
        effective = stamp

        if old_stamp is not None and effective <= old_stamp:
            try:
                effective = old_stamp + timedelta(microseconds=1)
            except OverflowError:
                # An extreme imported timestamp must not prevent
                # subsequent editing of the project.
                effective = stamp

        project['modifiedAt'] = effective.isoformat(
            timespec='microseconds'
        ).replace('+00:00', 'Z')

    return proposed


# EQ-001: equipment lifecycle metadata.
def valid_equipment_archive(item):
    archived = item.get('archived', False)

    if type(archived) is not bool:
        return False

    if not archived:
        return 'archivedAt' not in item

    return project_modified_datetime(
        item.get('archivedAt')
    ) is not None


def equipment_archive_content(item):
    return {
        key: value for key, value in item.items()
        if key not in ('archived', 'archivedAt')
    }


def equipment_reference_locations(state, item):
    """Conservative dependency checks for legacy text references."""
    import unicodedata

    def normalize(value):
        value = unicodedata.normalize('NFKC', str(value))
        value = re.sub(r'[–—−]', '-', value)
        return ' '.join(value.casefold().split())

    name = normalize(item.get('name', ''))
    ident = item.get('id', '')
    matches = []

    def contains_reference(value):
        if isinstance(value, str):
            normalized = normalize(value)
            return bool(
                (name and name in normalized)
                or (ident and ident == value)
            )

        if isinstance(value, dict):
            return any(
                contains_reference(v)
                for v in value.values()
            )

        if isinstance(value, list):
            return any(
                contains_reference(v)
                for v in value
            )

        return False

    for key in (
        'projects',
        'presets',
        'ai_chats',
        'ai_reports',
        'sessions',
        'experiments',
        'events',
        'prints',
    ):
        for record in state.get(key, []):
            if not isinstance(record, dict):
                continue

            if contains_reference(record):
                matches.append({
                    'collection': key,
                    'id': record.get('id', '')
                })

    return matches


def equipment_transition_error(previous, proposed, intent=None):
    before = {
        item['id']: item
        for item in previous.get('equipment', [])
    }

    after = {
        item['id']: item
        for item in proposed.get('equipment', [])
    }

    changes = []

    for ident, item in after.items():
        if ident not in before and item.get('archived', False):
            return 'Add equipment before archiving it.'

    for ident, old in before.items():
        new = after.get(ident)
        was_archived = old.get('archived', False)

        if new is None:
            if not was_archived:
                return 'Archive equipment before permanently deleting it.'

            if (
                equipment_reference_locations(previous, old)
                or equipment_reference_locations(proposed, old)
            ):
                return (
                    'Equipment is referenced by historical records. '
                    'Keep it archived instead of deleting it.'
                )

            changes.append({
                'equipmentId': ident,
                'action': 'delete'
            })
            continue

        is_archived = new.get('archived', False)

        if was_archived != is_archived:
            if equipment_archive_content(old) != equipment_archive_content(new):
                return 'Save equipment changes separately from archiving or restoration.'

            changes.append({
                'equipmentId': ident,
                'action': 'archive' if is_archived else 'restore'
            })

        elif was_archived and old != new:
            return 'Restore archived equipment before editing it.'

    if not changes:
        if intent is not None:
            return 'No matching equipment archive operation.'
        return None

    if len(changes) != 1 or intent != changes[0]:
        return 'Use the explicit equipment Archive, Restore or Delete action.'

    return None


def valid_project_archive(project):
    archived = project.get('archived', False)
    if type(archived) is not bool:
        return False

    if not archived:
        return 'archivedAt' not in project

    if project.get('status') != 'Published':
        return False

    stamp = project.get('archivedAt')
    if not isinstance(stamp, str):
        return False

    if not re.fullmatch(
        r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z",
        stamp
    ):
        return False

    try:
        datetime.fromisoformat(stamp.replace('Z', '+00:00'))
    except ValueError:
        return False

    return True


def archive_transition_error(previous, proposed):
    previous = extend(previous)
    proposed = extend(proposed)
    before = {p['id']: p for p in previous['projects']}
    after = {p['id']: p for p in proposed['projects']}

    def content(project):
        return {
            k: v for k, v in project.items()
            if k not in ('archived', 'archivedAt')
        }

    for ident, old in before.items():
        new = after.get(ident)
        was_archived = old.get('archived', False)

        if was_archived:
            if new is None:
                return 'Restore archived projects before deleting them.'

            if new.get('archived', False):
                if new != old:
                    return 'Archived projects are read-only.'
            elif content(old) != content(new):
                return 'Restore the project before editing it.'

        elif new is not None and new.get('archived', False):
            if old['status'] != 'Published':
                return 'Only published projects can be archived.'

            if content(old) != content(new):
                return 'Save project changes before archiving.'

    # Preserve associated records during archiving,
    # while archived, and during restoration.
    protected = {
        ident for ident, old in before.items()
        if old.get('archived', False)
        or after.get(ident, {}).get('archived', False)
    }

    for key, relation in (
        ('ai_chats', 'projectId'),
        ('events', 'projectId'),
        ('sessions', 'project'),
        ('experiments', 'project'),
    ):
        def linked(state):
            return {
                x['id']: x
                for x in state.get(key, [])
                if x.get(relation) in protected
            }

        if linked(previous) != linked(proposed):
            return 'Restore archived projects before changing associated records.'

    return None


def chat_association_error(previous, proposed, intent):
    """Allow explicit General-to-project association only."""
    before = {c['id']: c for c in previous['ai_chats']}
    after = {c['id']: c for c in proposed['ai_chats']}

    changes = [
        ident for ident in before.keys() & after.keys()
        if (before[ident].get('projectId') or '') !=
           (after[ident].get('projectId') or '')
    ]

    if intent is None:
        if changes:
            return 'Explicit conversation association required.'
        return None

    if not isinstance(intent, dict) or set(intent) != {
        'chatId', 'projectId'
    }:
        return 'Invalid conversation association request.'

    chat_id = intent['chatId']
    project_id = intent['projectId']

    if not all(
        isinstance(v, str) and 0 < len(v) <= 200
        for v in (chat_id, project_id)
    ):
        return 'Invalid conversation association identifiers.'

    if changes != [chat_id]:
        return 'Select exactly one saved General conversation.'

    old = before[chat_id]
    new = after[chat_id]

    if old.get('projectId'):
        return 'An already linked conversation cannot be reassigned.'

    if new.get('projectId') != project_id:
        return 'Conversation destination does not match the request.'

    old_content = {k: v for k, v in old.items() if k != 'projectId'}
    new_content = {k: v for k, v in new.items() if k != 'projectId'}

    if old_content != new_content:
        return 'Conversation history must remain unchanged.'

    projects_before = {p['id']: p for p in previous['projects']}
    projects_after = {p['id']: p for p in proposed['projects']}

    target = projects_after.get(project_id)

    if not target or target.get('archived'):
        return 'Choose an active project for the conversation.'

    if projects_before.get(project_id, {}).get('archived'):
        return 'Restore the project before associating a conversation.'

    if (
        {k: v for k, v in projects_before.items() if k != project_id}
        !=
        {k: v for k, v in projects_after.items() if k != project_id}
    ):
        return 'Unrelated projects must remain unchanged.'

    if (
        {k: v for k, v in before.items() if k != chat_id}
        !=
        {k: v for k, v in after.items() if k != chat_id}
    ):
        return 'Unrelated conversations must remain unchanged.'

    return None


def archive_intent_error(previous, proposed, intent):
    before = {p['id']: p for p in previous['projects']}
    changes = []

    for p in proposed['projects']:
        old = before.get(p['id'])
        if old is None:
            continue

        was = old.get('archived', False)
        now = p.get('archived', False)

        if was != now:
            changes.append({
                'projectId': p['id'],
                'action': 'archive' if now else 'restore'
            })

    if not changes:
        if intent is not None:
            return 'No matching archive operation.'
        return None

    if len(changes) != 1 or intent != changes[0]:
        return 'Use the explicit Archive or Restore project action.'

    return None


# WF-003 — Optional project camera settings snapshot.
PROJECT_PRESET_SETTINGS = frozenset({
    'focal', 'fps', 'shutter', 'aperture',
    'body', 'lens', 'resolution', 'iso', 'wb',
    'profile', 'focus', 'stabilization',
    'orientation', 'preset', 'nd',
    'mist', 'lut', 'audio', 'cpl'
})

# WF-005 — Shared supported shot settings.
# Shot-specific settings are not inherited from library presets.
SHOT_CAMERA_SETTINGS = PROJECT_PRESET_SETTINGS | frozenset({
    'lighting', 'movement', 'duration', 'exposure'
})


def valid_project_default_camera_preset(project):
    if 'defaultCameraPreset' not in project:
        return True

    snapshot = project['defaultCameraPreset']

    if not isinstance(snapshot, dict):
        return False

    if set(snapshot) != {'presetId', 'settings'}:
        return False

    preset_id = snapshot['presetId']

    if (
        not isinstance(preset_id, str)
        or not preset_id.strip()
        or len(preset_id) > 200
    ):
        return False

    settings = snapshot['settings']

    if not isinstance(settings, dict) or not settings:
        return False

    if not set(settings) <= PROJECT_PRESET_SETTINGS:
        return False

    if not all(
        isinstance(value, str)
        and bool(value.strip())
        and len(value) <= 250
        for value in settings.values()
    ):
        return False

    return bool(
        settings.get('preset') and settings.get('body')
    )


def valid_state(s):
    if not isinstance(s, dict) or not set(EMPTY).issubset(s) or not set(s).issubset(set(EMPTY)|set(FIELDS)):
        return False
    ids = set()
    def string_fields(obj, fields):
        return all(isinstance(obj.get(k), str) for k in fields)
    def check_id(obj):
        if not isinstance(obj, dict) or not isinstance(obj.get('id'), str) or not obj['id'] or obj['id'] in ids:
            return False
        ids.add(obj['id'])
        return True
    for key, arr in s.items():
        if not isinstance(arr, list): return False
        if key=='ai_chats' and (len(arr)>60 or sum(len(x.get('turns','').encode('utf8')) for x in arr if isinstance(x,dict) and isinstance(x.get('turns'),str))>2_000_000): return False
        if key=='ai_rates' and len(arr)>100: return False
        for x in arr:
            if not check_id(x): return False
            if key == 'projects':
                if not string_fields(x, ['title','type','status','date','description']): return False
                if x['status'] not in ['Planning','Filming','Editing','Ready','Published']: return False
                if 'productionType' in x and x['productionType'] not in ('Photography', 'Videography', 'Hybrid'): return False
                if not valid_project_archive(x): return False
                if not valid_project_default_camera_preset(x): return False
                for k in ['shots','checklist']:
                    if not isinstance(x.get(k), list): return False
                    for t in x[k]:
                        if not check_id(t) or not isinstance(t.get('text'), str) or type(t.get('done')) is not bool: return False
                        if 'camera' in t:
                            c=t['camera']
                            if k!='shots' or not isinstance(c,dict) or not set(c)<= SHOT_CAMERA_SETTINGS or not all(isinstance(v,str) and len(v)<=250 for v in c.values()): return False
            elif key == 'equipment':
                if not string_fields(x, ['name','category','condition','notes']): return False
                if not valid_equipment_archive(x): return False
                if 'purchaseCost' in x:
                    import re
                    cost = x['purchaseCost']
                    if not isinstance(cost,str): return False
                    if cost and not re.fullmatch(r'[0-9]{1,9}(?:\.[0-9]{1,2})?',cost):
                        return False
            elif key == 'events':
                if not string_fields(x, ['title','date','type','notes']): return False
                if 'projectId' in x and (
                    not isinstance(x['projectId'], str)
                    or len(x['projectId']) > 200
                ): return False
            elif not valid_extra(key,x): return False
    return True


def init_db(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    with _sqlite_closing(sqlite3.connect(path)) as db, db:
        db.execute('CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK(id=1), version INTEGER NOT NULL, data TEXT NOT NULL)')
        db.execute('INSERT OR IGNORE INTO workspace VALUES (1,0,?)', (json.dumps(EMPTY),))


class Handler(SimpleHTTPRequestHandler):
    db_path = None
    sessions = {}
    attempts = {}
    auth_lock = threading.Lock()
    secure_cookie = False
    config = {}
    backup = None
    nas_backup = NasBackupMonitor()
    workstation_backup = WorkstationBackupMonitor()
    klipper_monitor = MoonrakerMonitor()
    youtube = None
    agent = None
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT / 'static'), **kwargs)


    def send_head(self):
        # Version JS and CSS URLs using their actual file contents.
        path = urlsplit(self.path).path
        pages = {
            '/': 'index.html',
            '/index.html': 'index.html',
            '/worksheet34.html': 'worksheet34.html',
        }

        if path not in pages:
            return super().send_head()

        import hashlib
        import io
        import re

        static = ROOT / 'static'

        try:
            html = (static / pages[path]).read_text(
                encoding='utf-8'
            )
        except OSError:
            self.send_error(404)
            return None

        pattern = re.compile(
            r"""(\b(?:src|href)=["'])(/?(?:app\.js|v2\.js|v21\.js|v30\.js|theme\.js|style\.css|worksheet34\.js|worksheet34\.css))(["'])"""
        )

        def version_asset(match):
            prefix, asset, suffix = match.groups()
            data = (static / asset.lstrip('/')).read_bytes()
            version = hashlib.sha256(data).hexdigest()[:16]
            return f'{prefix}{asset}?v={version}{suffix}'

        try:
            html = pattern.sub(version_asset, html)
        except OSError:
            self.send_error(500, 'Static asset unavailable')
            return None

        body = html.encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        return io.BytesIO(body)

    def end_headers(self):
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'DENY')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def json_response(self, status, payload, cookie=None):
        b = json.dumps(payload, ensure_ascii=False).encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        if cookie: self.send_header('Set-Cookie',cookie)
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def token(self):
        try:
            c=SimpleCookie(self.headers.get('Cookie','')); return c['hub_session'].value if 'hub_session' in c else ''
        except Exception: return ''

    def session_mode(self):
        with self.auth_lock:
            session = self.sessions.get(self.token())
            if not session:
                return None
            expires, mode = session
            if expires <= time.time():
                return None
            if mode not in ('management', 'display'):
                return None
            return mode

    def authorized(self):
        return self.session_mode() is not None

    def same_origin(self):
        origin=self.headers.get('Origin'); host=self.headers.get('Host','')
        return not origin or origin in ('http://'+host,'https://'+host)

    def cookie(self,token,age):
        return f'hub_session={token}; Path=/; Max-Age={age}; HttpOnly; SameSite=Strict'+('; Secure' if self.secure_cookie else '')

    def do_POST(self):
        p=urlsplit(self.path).path
        if not self.same_origin(): return self.json_response(403,{'error':'Cross-origin request blocked.'})
        if p=='/api/login':
            if self.headers.get_content_type()!='application/json': return self.json_response(415,{'error':'Expected JSON.'})
            try:
                n=int(self.headers.get('Content-Length','0'))
                if not 0<n<=4096: raise ValueError()
                body = json.loads(self.rfile.read(n))
                if not isinstance(body, dict):
                    raise ValueError('Invalid login payload')
                password = body.get('password')
                mode = body.get('mode', 'management')
                if mode not in ('management', 'display'):
                    return self.json_response(400, {'error':'Invalid session mode.'})
                if not isinstance(password,str) or len(password)>1024: raise ValueError()
            except Exception: return self.json_response(400,{'error':'Invalid login.'})
            ip=self.client_address[0]; now=time.time()
            with self.auth_lock:
                recent=[t for t in self.attempts.get(ip,[]) if now-t<300]
                if len(recent)>=8: return self.json_response(429,{'error':'Too many attempts. Try again in five minutes.'})
                self.attempts[ip]=recent+[now]
            if not verify_password(self.db_path,password): return self.json_response(401,{'error':'Incorrect password.'})
            token=secrets.token_urlsafe(32)
            with self.auth_lock:
                self.attempts.pop(ip,None)
                for k in list(self.sessions):
                    if self.sessions[k][0] <= now:
                        self.sessions.pop(k, None)
                self.sessions.pop(self.token(), None)
                self.sessions[token] = (now + 86400, mode)
            return self.json_response(200, {'ok':True, 'mode':mode}, self.cookie(token,86400))
        mode = self.session_mode()
        if mode is None:
            return self.json_response(401, {'error':'Sign in first.'})
        if mode == 'display' and p != '/api/logout':
            return self.json_response(403, {'error':'Studio Display is read-only.'})
        if p=='/api/logout':
            with self.auth_lock: self.sessions.pop(self.token(),None)
            return self.json_response(200,{'ok':True},self.cookie('',0))
        if p=='/api/ai/ask':
            if self.headers.get_content_type()!='application/json': return self.json_response(415,{'error':'Expected JSON.'})
            try:
                n=int(self.headers.get('Content-Length','0'))
                if not 0<n<=65536: return self.json_response(413,{'error':'AI request too large.'})
                body=json.loads(self.rfile.read(n))
                return self.json_response(200,self.agent.ask(body))
            except AgentError as e: return self.json_response(400,{'error':str(e)})
            except (ValueError,UnicodeError): return self.json_response(400,{'error':'Invalid AI request.'})
            except Exception: return self.json_response(500,{'error':'AI request failed. Check setup and service status.'})
        if p=='/api/youtube/run': return self.json_response(202 if self.youtube.start() else 409,self.youtube.status())
        if p=='/api/backup/run': return self.json_response(202 if self.backup.start() else 409,self.backup.status())
        return self.send_error(404)

    def do_GET(self):
        p = urlsplit(self.path).path
        mode = self.session_mode()
        if p.startswith('/api/'):
            if mode is None:
                return self.json_response(401, {'error':'Sign in first.'})
            if mode == 'display' and p not in (
                '/api/state',
                '/api/youtube',
                '/api/youtube/status',
                '/api/backup/status',
                '/api/nas-backup/status',
                '/api/workstation-backup/status',
                '/api/klipper/status',
            ):
                return self.json_response(403, {'error':'Unavailable in Studio Display.'})
        if p=='/api/ai/status': return self.json_response(200,self.agent.status())
        if p=='/api/youtube/status': return self.json_response(200,self.youtube.status())
        if p=='/api/backup/status': return self.json_response(200,self.backup.status())
        if p=='/api/nas-backup/status': return self.json_response(200,self.nas_backup.status())
        if p=='/api/workstation-backup/status': return self.json_response(200,self.workstation_backup.status())
        if p=='/api/klipper/status': return self.json_response(200,self.klipper_monitor.status())
        if p=='/api/youtube':
            try: return self.json_response(200,youtube_snapshot(self.config))
            except ValueError as e: return self.json_response(400,{'error':str(e)})
        if p == '/api/state':
            with _sqlite_closing(sqlite3.connect(self.db_path)) as db, db:
                version, data = db.execute('SELECT version,data FROM workspace WHERE id=1').fetchone()
            return self.json_response(200, {'version':version,'state':extend(json.loads(data)), 'mode':mode})
        if p not in ('/', '/index.html', '/app.js', '/v2.js', '/v21.js', '/v30.js', '/style.css', '/theme.js', '/favicon.svg', '/favicon-light.svg', '/worksheet34.html', '/worksheet34.js', '/worksheet34.css'):
            return self.send_error(404)
        return super().do_GET()

    def do_HEAD(self):
        if urlsplit(self.path).path not in ('/', '/index.html', '/app.js', '/v2.js', '/v21.js', '/v30.js', '/style.css', '/theme.js', '/favicon.svg', '/favicon-light.svg', '/worksheet34.html', '/worksheet34.js', '/worksheet34.css'):
            return self.send_error(404)
        return super().do_HEAD()

    def do_PUT(self):
        if urlsplit(self.path).path != '/api/state': return self.send_error(404)
        mode = self.session_mode()
        if mode is None:
            return self.json_response(401, {'error':'Sign in first.'})
        if mode != 'management':
            return self.json_response(403, {'error':'Studio Display is read-only.'})
        # Block cross-origin browser requests; the app is intended for a trusted local network.
        origin = self.headers.get('Origin')
        if origin and origin != 'http://' + self.headers.get('Host', '') and origin != 'https://' + self.headers.get('Host', ''):
            return self.json_response(403, {'error':'Cross-origin request blocked.'})
        if self.headers.get_content_type() != 'application/json':
            return self.json_response(415, {'error':'Expected JSON.'})
        try:
            n = int(self.headers.get('Content-Length','0'))
            if n <= 0 or n > MAX_BODY: return self.json_response(413, {'error':'Request too large or empty.'})
            body = json.loads(self.rfile.read(n))
            if not isinstance(body, dict) or type(body.get('version')) is not int or not valid_state(body.get('state')) or set(body['state'])!=set(EMPTY)|set(FIELDS):
                return self.json_response(400, {'error':'Invalid workspace data.'})
        except (ValueError, UnicodeError):
            return self.json_response(400, {'error':'Invalid JSON.'})
        with _sqlite_closing(sqlite3.connect(self.db_path, timeout=10)) as db, db:
            db.execute('BEGIN IMMEDIATE')
            current_version, current_data = db.execute(
                'SELECT version,data FROM workspace WHERE id=1'
            ).fetchone()

            if current_version != body['version']:
                return self.json_response(409, {
                    'error':'Another device changed the workspace. Refresh and try again.'
                })

            previous = extend(json.loads(current_data))

            backup_restore = body.get('backupRestore', False)

            if type(backup_restore) is not bool:
                return self.json_response(400, {
                    'error': 'Invalid backup restoration intent.'
                })

            equipment_action = body.get('equipmentAction')

            if equipment_action is not None:
                if (
                    not isinstance(equipment_action, dict)
                    or set(equipment_action) != {'equipmentId', 'action'}
                    or not isinstance(equipment_action['equipmentId'], str)
                    or not 0 < len(equipment_action['equipmentId']) <= 200
                    or equipment_action['action'] not in (
                        'archive', 'restore', 'delete'
                    )
                ):
                    return self.json_response(400, {
                        'error': 'Invalid equipment lifecycle request.'
                    })

                if (
                    backup_restore
                    or body.get('archiveAction') is not None
                    or body.get('chatAssociation') is not None
                ):
                    return self.json_response(400, {
                        'error': 'Equipment lifecycle actions must be separate operations.'
                    })

            if backup_restore:
                if body.get('archiveAction') is not None or body.get('chatAssociation') is not None:
                    return self.json_response(400, {
                        'error': 'Backup restoration must be a separate operation.'
                    })

                for project in body['state']['projects']:
                    if (
                        'modifiedAt' in project
                        and project_modified_datetime(
                            project['modifiedAt']
                        ) is None
                    ):
                        return self.json_response(400, {
                            'error': 'Invalid project modification timestamp in backup.'
                        })

            archive_error = archive_transition_error(
                previous,
                body['state']
            ) or archive_intent_error(
                previous,
                body['state'],
                body.get('archiveAction')
            )
            if archive_error:
                return self.json_response(409, {'error':archive_error})

            association_error = chat_association_error(
                previous,
                body['state'],
                body.get('chatAssociation')
            )
            if association_error:
                return self.json_response(
                    409, {'error':association_error}
                )

            # EQ-001: protect equipment records during workspace saves.
            if not backup_restore:
                equipment_error = equipment_transition_error(
                    previous,
                    body['state'],
                    equipment_action
                )

                if equipment_error:
                    return self.json_response(409, {
                        'error': equipment_error
                    })

                if equipment_action is not None:
                    # A lifecycle operation must not alter unrelated data.
                    if any(
                        previous[key] != body['state'][key]
                        for key in previous
                        if key != 'equipment'
                    ):
                        return self.json_response(409, {
                            'error': 'Equipment actions must not change unrelated workspace records.'
                        })

                    target = equipment_action['equipmentId']

                    before_other = [
                        item for item in previous['equipment']
                        if item['id'] != target
                    ]

                    after_other = [
                        item for item in body['state']['equipment']
                        if item['id'] != target
                    ]

                    if before_other != after_other:
                        return self.json_response(409, {
                            'error': 'Unrelated equipment records must remain unchanged.'
                        })

            # Generate modification metadata only after all
            # workspace permission and transition checks pass.
            if backup_restore:
                # Preserve historical timestamps exactly.
                # Legacy backups retain unknown modification dates.
                saved_state = extend(body['state'])
            else:
                saved_state = apply_project_modified_metadata(
                    previous,
                    extend(body['state'])
                )

            cur = db.execute(
                'UPDATE workspace SET version=version+1,'
                'data=? WHERE id=1 AND version=?',
                (
                    json.dumps(saved_state, ensure_ascii=False),
                    body['version']
                )
            )
            if cur.rowcount != 1:
                return self.json_response(409, {'error':'Another device changed the workspace. Refresh and try again.'})
        return self.json_response(200, {
            'version': body['version'] + 1,
            'projectModifiedAt': {
                project['id']: project.get('modifiedAt')
                for project in saved_state['projects']
            }
        })


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--host', default=os.environ.get('HUB_HOST','127.0.0.1'))
    parser.add_argument('--port', type=int, default=int(os.environ.get('HUB_PORT','8787')))
    parser.add_argument('--data-dir', type=Path, default=Path(os.environ.get('HUB_DATA_DIR', ROOT / 'data')))
    parser.add_argument('--set-password',action='store_true',help='Create or reset password while server is stopped')
    parser.add_argument('--secure-cookie',action='store_true',help='Require HTTPS for session cookie (behind HTTPS reverse proxy)')
    parser.add_argument('--simulate-ai',action='store_true',help='Use fixed offline AI fixtures on the development sandbox only')
    parser.add_argument('--enable-klipper-monitor', action='store_true', help='Enable read-only VZBot monitoring in an approved environment')
    args = parser.parse_args()
    if args.simulate_ai and (socket.gethostname().split('.')[0]!='twitchd-dev' or ROOT.resolve()!=(Path.home()/'creator-hub-sandbox').resolve() or args.data_dir.resolve()!=(ROOT/'data').resolve() or args.port!=8788):
        raise SystemExit('Simulation is restricted to the twitchd-dev sandbox on port 8788 and its own data directory.')
    if args.enable_klipper_monitor and not monitor_environment_allowed(
        socket.gethostname(), ROOT, args.data_dir,
        args.port, args.simulate_ai, Path.home()
    ):
        raise SystemExit(
            'Klipper monitoring requires an approved environment.'
        )
    Handler.db_path = args.data_dir.resolve() / 'creator-hub.sqlite3'
    init_db(Handler.db_path)
    if args.set_password:
        pw=getpass.getpass('New password (12+ characters): ')
        if pw!=getpass.getpass('Confirm password: '): raise SystemExit('Passwords do not match.')
        set_password(Handler.db_path,pw); print('Password saved.'); return
    if not password_exists(Handler.db_path): raise SystemExit('First run: use server.py --set-password with the same data directory.')
    Handler.config=read_config(Handler.db_path); Handler.secure_cookie=args.secure_cookie
    Handler.backup=BackupWorker(Handler.db_path,Handler.config)
    Handler.nas_backup=NasBackupMonitor(
        history_path=args.data_dir / "nas-backup-history.json",
        enabled=socket.gethostname().split('.')[0]=='twitchd-nas',
        simulate=args.simulate_ai,
    )
    Handler.workstation_backup=WorkstationBackupMonitor(
        history_path=args.data_dir / "workstation-backup-history.json",
        enabled=socket.gethostname().split('.')[0]=='twitchd-nas',
        simulate=args.simulate_ai,
    )
    Handler.klipper_monitor=MoonrakerMonitor(enabled=args.enable_klipper_monitor)
    Handler.youtube=YoutubeWorker(Handler.db_path,Handler.config)
    Handler.agent=Agent(Handler.db_path,Handler.config,Handler.backup,simulate=args.simulate_ai)
    server = ThreadingHTTPServer((args.host,args.port), Handler)
    Handler.backup.schedule()
    Handler.youtube.schedule()
    Handler.agent.schedule()
    print(f'TwitchdPrints Creator Hub | http://{args.host}:{args.port}', flush=True)
    print(f'Database: {Handler.db_path}', flush=True)
    if args.host != '127.0.0.1': print('LAN mode: trusted private networks only. Password login enabled; HTTP is not encrypted.',flush=True)
    try: server.serve_forever()
    except KeyboardInterrupt: pass
    finally: server.server_close()

if __name__ == '__main__': main()
