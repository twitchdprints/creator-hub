"""Project conversation isolation and persistence tests."""
from contextlib import closing as _sqlite_closing

import io
import json
import sqlite3
import tempfile
from pathlib import Path
from unittest.mock import patch

import server
import agent30
import modules

with tempfile.TemporaryDirectory() as td:
    path = Path(td) / 'creator-hub.sqlite3'
    server.init_db(path)

    (path.parent / 'ai-key.txt').write_text('test-key-not-real')

    def project(ident, title, description, shots):
        return {
            'id': ident,
            'title': title,
            'type': 'YouTube Short',
            'status': 'Planning',
            'date': '',
            'description': description,
            'shots': shots,
            'checklist': []
        }

    original = modules.extend({
        'projects': [
            project('p1', 'PROJECT_ALPHA', 'PRIVATE_ALPHA', [
                {
                    'id': 'shot1',
                    'text': 'ALPHA_HERO_SHOT',
                    'done': False,
                    'camera': {'iso': '800'}
                }
            ]),
            project('p2', 'PROJECT_BETA', 'PRIVATE_BETA', [])
        ],
        'equipment': [],
        'events': [],
        'ai_chats': [{
            'id': 'legacy-chat',
            'title': 'Existing general conversation',
            'updated': '2026-12-16T20:00:00+00:00',
            'turns': '[]'
        }]
    })

    def store(state):
        with _sqlite_closing(sqlite3.connect(path)) as db, db:
            db.execute(
                'UPDATE workspace SET version=version+1,data=? WHERE id=1',
                (json.dumps(state),)
            )

    def load():
        with _sqlite_closing(sqlite3.connect(path)) as db, db:
            return json.loads(db.execute(
                'SELECT data FROM workspace WHERE id=1'
            ).fetchone()[0])

    store(original)

    agent = agent30.Agent(
        path,
        {'ai_daily_requests': 20},
        modules.BackupWorker(path, {})
    )

    requests = []

    def mock(request, timeout):
        requests.append(json.loads(request.data))
        return io.BytesIO(json.dumps({
            'status': 'completed',
            'usage': {
                'input_tokens': 20,
                'output_tokens': 10
            },
            'output': [{
                'type': 'message',
                'content': [{
                    'type': 'output_text',
                    'text': 'TEST_ASSISTANT_RESPONSE'
                }]
            }]
        }).encode())

    body = {
        'question': 'Review my project',
        'mode': 'chat',
        'consent': True,
        'workspace': True,
        'notes': False,
        'projectId': 'p1',
        'chatId': 'alpha-chat',
        'chatNew': True
    }

    def rejected(body):
        count = len(requests)
        try:
            agent.ask(body)
        except agent30.AgentError:
            assert len(requests) == count
            return
        raise AssertionError('Invalid request accepted')

    with patch.object(agent30, 'urlopen', mock):
        response = agent.ask(body)
        assert response['chatSaved'] is True

        sent = json.dumps(requests[-1])
        assert 'PROJECT_ALPHA' in sent
        assert 'ALPHA_HERO_SHOT' in sent
        assert 'PROJECT_BETA' not in sent
        assert 'PRIVATE_ALPHA' not in sent
        assert 'PRIVATE_BETA' not in sent

        saved = load()
        chat = next(c for c in saved['ai_chats']
                    if c['id'] == 'alpha-chat')

        assert chat['projectId'] == 'p1'
        assert len(json.loads(chat['turns'])) == 1
        assert saved['projects'] == original['projects']

        followup = {
            **body,
            'question': 'Continue the plan',
            'chatNew': False,
            'notes': True,
            'history': [{
                'question': 'UNTRUSTED_HISTORY',
                'answer': 'UNRELATED_ANSWER'
            }]
        }

        assert agent.ask(followup)['chatSaved'] is True

        sent = json.dumps(requests[-1])
        assert 'TEST_ASSISTANT_RESPONSE' in sent
        assert 'PRIVATE_ALPHA' in sent
        assert 'PRIVATE_BETA' not in sent
        assert 'UNTRUSTED_HISTORY' not in sent

        rejected({**followup, 'projectId': 'p2'})
        rejected({**body, 'projectId': 'missing'})
        rejected({**body, 'consent': False})

        # Project conversations cannot attach unrelated experiments.
        rejected({
            **followup,
            'mode': 'thumbnail',
            'experiment': 'unrelated-experiment'
        })

        # Workspace sharing disabled in a fresh project chat.
        assert agent.ask({
            **body,
            'chatId': 'private-alpha-chat',
            'workspace': False,
            'notes': True,
            'profile': False
        })['chatSaved'] is True

        sent = json.dumps(requests[-1])
        assert 'PROJECT_ALPHA' not in sent
        assert 'PROJECT_BETA' not in sent
        assert 'PRIVATE_ALPHA' not in sent
        assert 'PRIVATE_BETA' not in sent
        assert 'ALPHA_HERO_SHOT' not in sent
        assert 'Workspace sharing disabled' in sent

        print('PASS project experiment isolation and workspace privacy')


        saved = load()
        saved['projects'][0]['title'] = 'RENAMED_ALPHA'
        store(saved)

        assert agent.ask(followup)['chatSaved'] is True
        assert 'RENAMED_ALPHA' in json.dumps(requests[-1])

        saved = load()
        saved['projects'] = [
            p for p in saved['projects'] if p['id'] != 'p1'
        ]
        store(saved)

        rejected(followup)

        assert any(
            c['id'] == 'alpha-chat'
            for c in load()['ai_chats']
        )

        # Existing general conversations remain usable.
        result = agent.ask({
            'question': 'General conversation',
            'mode': 'chat',
            'consent': True,
            'workspace': False,
            'chatId': 'legacy-chat',
            'chatNew': False
        })

        assert result['chatSaved'] is True

    print('PASS project isolation, consent, saved history, rename, deletion preservation and legacy conversations')
