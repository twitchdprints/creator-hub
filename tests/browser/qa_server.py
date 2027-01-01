import os
from pathlib import Path
from http.server import ThreadingHTTPServer
from unittest.mock import Mock

import server
import modules

root = Path(os.environ['QA_DIR'])
db = root / 'qa.sqlite3'

server.init_db(db)
modules.set_password(db, 'studio-test-password-123')


import datetime as dt
import importlib.util
import sqlite3
import json

spec = importlib.util.spec_from_file_location(
    'demo', Path.cwd() / 'scripts/seed-demo.py'
)
demo = importlib.util.module_from_spec(spec)
spec.loader.exec_module(demo)

demo.seed(db, dt.date.today())

today = dt.date.today().isoformat()

with sqlite3.connect(db) as conn:
    version, raw = conn.execute(
        'SELECT version,data FROM workspace'
    ).fetchone()

    state = json.loads(raw)

    state['projects'].extend([
        {
            'id': 'qa-active',
            'title': 'QA Cinematic Product Film',
            'type': 'YouTube video',
            'status': 'Filming',
            'date': today,
            'description': 'Synthetic browser acceptance project.',
            'shots': [{
                'id': 'qa-shot-1',
                'text': 'QA Product close-up',
                'done': False,
                'camera': {
                    'body': 'Canon EOS R50 V',
                    'lens': 'Sigma 18-50mm',
                    'fps': '23.98 fps',
                    'aperture': 'f/2.8',
                    'shutter': '1/50'
                }
            }],
            'checklist': [{
                'id': 'qa-check-1',
                'text': 'QA Charge batteries',
                'done': True
            }]
        },
        {
            'id': 'qa-archived',
            'title': 'QA Archived Production',
            'type': 'YouTube Short',
            'status': 'Published',
            'date': today,
            'description': 'Synthetic archived project.',
            'archived': True,
            'archivedAt': dt.datetime.now(
                dt.timezone.utc
            ).isoformat(
                timespec='milliseconds'
            ).replace('+00:00', 'Z'),
            'shots': [],
            'checklist': []
        }
    ])

    state['equipment'].append({
        'id': 'qa-camera',
        'name': 'QA Cinema Camera',
        'category': 'Camera',
        'condition': 'Ready',
        'notes': 'Synthetic equipment record.',
        'purchaseCost': '435.00'
    })

    state['events'].append({
        'id': 'qa-event',
        'title': 'QA Product filming session',
        'date': today,
        'type': 'Filming',
        'notes': 'QA Overhead product footage',
        'projectId': 'qa-active'
    })


    state['prints'].append({
        'id': 'qa-print',
        **dict.fromkeys(modules.FIELDS['prints'], ''),
        'name': 'QA Camera Mount',
        'printer': 'QA Printer',
        'material': 'PETG',
        'status': 'Completed',
        'grams': '85',
        'hours': '3',
        'cost': '2.50',
        'file': 'qa-camera-mount.stl',
        'notes': 'Synthetic print record'
    })

    state['sessions'].append({
        'id': 'qa-session',
        **dict.fromkeys(modules.FIELDS['sessions'], ''),
        'name': 'QA Studio Filming Plan',
        'project': 'qa-active',
        'date': today,
        'start': '10:00',
        'minutes': '60',
        'work': '15',
        'rest': '10',
        'notes': 'Synthetic filming session'
    })

    # Include existing preset schema defaults before
    # recording the synthetic workspace baseline.
    for preset in state.get('presets', []):
        for field in ('audio', 'lut', 'mist', 'nd', 'cpl'):
            preset.setdefault(field, '')

    if not server.valid_state(state):
        import sys
        import linecache

        def trace(frame, event, arg):
            if (
                frame.f_globals.get('__name__')
                in ('server', 'modules')
                and event == 'return'
                and arg is False
            ):
                print(
                    'Validation rejected:',
                    frame.f_code.co_name,
                    'line', frame.f_lineno
                )

                print(linecache.getline(
                    frame.f_code.co_filename,
                    frame.f_lineno
                ).strip())

                for key in ('key', 'x', 'p', 't'):
                    if key in frame.f_locals:
                        print(
                            key,
                            repr(frame.f_locals[key])[:1500]
                        )

            return trace

        sys.settrace(trace)
        try:
            server.valid_state(state)
        finally:
            sys.settrace(None)

        raise AssertionError(
            'Synthetic workspace failed schema validation'
        )

    print('PASS: Server schema validation', flush=True)

    raw = json.dumps(state)

    conn.execute(
        'UPDATE workspace SET version=?,data=?',
        (version + 1, raw)
    )

    (root / 'workspace-before.json').write_text(
        json.dumps([version + 1, raw])
    )

print('PASS: Valid synthetic workspace', flush=True)

for key in ['projects', 'equipment', 'events', 'sessions']:
    print(key, len(state.get(key, [])), flush=True)

class Handler(server.Handler):
    db_path = db
    sessions = {}
    attempts = {}
    agent = Mock()
    backup = Mock()
    youtube = Mock()
    nas_backup = Mock()
    workstation_backup = Mock()
    klipper_monitor = Mock()

for name in (
    'backup',
    'youtube',
    'nas_backup',
    'workstation_backup',
    'klipper_monitor'
):
    getattr(Handler, name).status.return_value = {
        'status': 'test',
        'message': 'Isolated QA telemetry'
    }

with ThreadingHTTPServer(
    ('127.0.0.1', 0), Handler
) as httpd:
    (root / 'server-port').write_text(
        str(httpd.server_port)
    )
    httpd.serve_forever()
