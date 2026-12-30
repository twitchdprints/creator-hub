"""UI-004C: isolated server permission regression tests."""

import tempfile
import pathlib
import json
import sqlite3
import threading
import time
import urllib.request
import urllib.error
import http.cookiejar

from contextlib import closing
from http.server import ThreadingHTTPServer
from unittest.mock import Mock

import server
import modules


with tempfile.TemporaryDirectory() as td:
    path = pathlib.Path(td) / 'test.sqlite3'
    server.init_db(path)

    password = 'studio-test-password-123'
    modules.set_password(path, password)

    class Handler(server.Handler):
        db_path = path
        sessions = {}
        attempts = {}
        agent = Mock()
        backup = Mock()
        youtube = Mock()
        nas_backup = Mock()
        workstation_backup = Mock()
        klipper_monitor = Mock()

    for name in (
        'backup', 'youtube', 'nas_backup',
        'workstation_backup', 'klipper_monitor'
    ):
        getattr(Handler, name).status.return_value = {
            'status': 'test'
        }

    def snapshot():
        with closing(sqlite3.connect(path)) as db:
            return '\n'.join(db.iterdump())

    with ThreadingHTTPServer(
        ('127.0.0.1', 0), Handler
    ) as srv:

        worker = threading.Thread(
            target=srv.serve_forever, daemon=True
        )
        worker.start()

        try:
            base = f'http://127.0.0.1:{srv.server_port}'

            def client():
                jar = http.cookiejar.CookieJar()
                opener = urllib.request.build_opener(
                    urllib.request.HTTPCookieProcessor(jar)
                )
                return opener, jar

            def req(c, url, body=None,
                    method=None, headers=None):
                h = {'Content-Type': 'application/json'}
                h.update(headers or {})

                request = urllib.request.Request(
                    base + url,
                    data=None if body is None else
                        json.dumps(body).encode(),
                    headers=h,
                    method=method
                )

                try:
                    with c[0].open(request, timeout=10) as r:
                        return r.status, json.load(r)
                except urllib.error.HTTPError as e:
                    with e:
                        return e.code, json.load(e)

            admin = client()
            display = client()
            guest = client()

            assert req(guest, '/api/state')[0] == 401

            code, result = req(admin, '/api/login', {
                'password': password
            })
            assert code == 200
            assert result['mode'] == 'management'

            code, result = req(display, '/api/login', {
                'password': password,
                'mode': 'display'
            })
            assert code == 200
            assert result['mode'] == 'display'

            code, data = req(display, '/api/state')
            assert code == 200
            assert data['mode'] == 'display'

            print("PASS: Independent authenticated sessions")

            before = snapshot()

            for endpoint in (
                '/api/youtube/status',
                '/api/backup/status',
                '/api/nas-backup/status',
                '/api/workstation-backup/status',
                '/api/klipper/status',
            ):
                assert req(display, endpoint)[0] == 200

            print("PASS: Display monitoring permitted")

            assert req(display, '/api/state', {
                'version': data['version'],
                'state': data['state']
            }, 'PUT')[0] == 403

            for endpoint in (
                '/api/ai/ask',
                '/api/backup/run',
                '/api/youtube/run'
            ):
                assert req(display, endpoint, {})[0] == 403

            assert req(display, '/api/ai/status')[0] == 403

            Handler.agent.ask.assert_not_called()
            Handler.backup.start.assert_not_called()
            Handler.youtube.start.assert_not_called()

            assert snapshot() == before

            print("PASS: Restricted operations blocked")
            print("PASS: No operational side effects")
            print("PASS: Database unchanged")

            assert req(display, '/api/state',
                headers={'X-Session-Mode': 'management'}
            )[1]['mode'] == 'display'

            assert req(display, '/api/login', {
                'password': 'incorrect-password',
                'mode': 'management'
            })[0] == 401

            assert req(display, '/api/state')[1][
                'mode'
            ] == 'display'

            assert req(display, '/api/login', {
                'password': password,
                'mode': 'unknown'
            })[0] == 400

            assert req(display, '/api/login', [])[0] == 400

            print("PASS: Invalid elevation attempts rejected")

            assert req(admin, '/api/state')[1][
                'mode'
            ] == 'management'

            assert req(admin, '/api/state', {
                'version': data['version'],
                'state': data['state']
            }, 'PUT')[0] == 200

            print("PASS: Management writes preserved")

            # EQ-001: equipment lifecycle writes require management.
            from copy import deepcopy

            code, equipment_fixture = req(admin, '/api/state')
            assert code == 200

            fixture = deepcopy(equipment_fixture['state'])
            fixture['equipment'].append({
                'id': 'studio-eq-test',
                'name': 'Synthetic studio camera',
                'category': 'Camera',
                'condition': 'Ready',
                'notes': '',
                'purchaseCost': '435.00'
            })

            assert req(admin, '/api/state', {
                'version': equipment_fixture['version'],
                'state': fixture
            }, 'PUT')[0] == 200

            _, current = req(admin, '/api/state')
            before_equipment = snapshot()

            for action in ('archive', 'restore', 'delete'):
                candidate = deepcopy(current['state'])
                item = next(
                    item for item in candidate['equipment']
                    if item['id'] == 'studio-eq-test'
                )

                if action == 'archive':
                    item['archived'] = True
                    item['archivedAt'] = '2026-12-29T12:00:00Z'
                elif action == 'delete':
                    candidate['equipment'].remove(item)

                payload = {
                    'version': current['version'],
                    'state': candidate,
                    'equipmentAction': {
                        'equipmentId': 'studio-eq-test',
                        'action': action
                    }
                }

                assert req(
                    display, '/api/state', payload, 'PUT'
                )[0] == 403

                assert req(
                    guest, '/api/state', payload, 'PUT'
                )[0] == 401

                assert snapshot() == before_equipment

                print('PASS EQ-001 Display and guest '+action+' blocked')

            assert req(display, '/api/state', {
                'version': current['version'],
                'state': current['state'],
                'backupRestore': True
            }, 'PUT')[0] == 403

            assert snapshot() == before_equipment

            print('PASS EQ-001 Display backup restoration blocked')

            assert req(admin, '/api/state', {
                'version': current['version'],
                'state': equipment_fixture['state'],
                'backupRestore': True
            }, 'PUT')[0] == 200

            print('PASS EQ-001 original permission fixture restored')

            old_token = next(
                c.value for c in display[1]
                if c.name == 'hub_session'
            )

            code, result = req(display, '/api/login', {
                'password': password,
                'mode': 'management'
            })
            assert code == 200
            assert result['mode'] == 'management'

            assert old_token not in Handler.sessions

            assert req(guest, '/api/state', headers={
                'Cookie': 'hub_session=' + old_token
            })[0] == 401

            print("PASS: Password-required elevation")
            print("PASS: Previous session invalidated")

            assert req(display, '/api/logout', {})[0] == 200
            assert req(display, '/api/state')[0] == 401

            token = next(
                c.value for c in admin[1]
                if c.name == 'hub_session'
            )

            with Handler.auth_lock:
                Handler.sessions[token] = (
                    time.time() - 1, 'management'
                )

            assert req(admin, '/api/state')[0] == 401

            print("PASS: Logout and session expiry")

        finally:
            srv.shutdown()
            worker.join(timeout=5)

print("PASS: UI-004C permission regression suite")
