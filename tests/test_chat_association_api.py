"""WF-001D: authenticated API tests using temporary SQLite storage."""

import copy
import json
import tempfile
import threading
import urllib.request
import urllib.error
import http.cookiejar

from pathlib import Path
from http.server import ThreadingHTTPServer

import server
import modules


def project(ident, title):
    return {
        'id': ident,
        'title': title,
        'type': 'YouTube video',
        'status': 'Planning',
        'date': '',
        'description': '',
        'shots': [],
        'checklist': []
    }


def conversation(ident):
    stamp = '2030-01-01T12:00:00+00:00'
    return {
        'id': ident,
        'title': 'Production planning',
        'projectId': '',
        'updated': stamp,
        'turns': json.dumps([{
            'question': 'Create a cinematic shot list',
            'answer': 'Seven reviewed shots',
            'mode': 'shots',
            'date': stamp
        }])
    }


with tempfile.TemporaryDirectory() as td:
    path = Path(td) / 'test.sqlite3'
    server.init_db(path)
    modules.set_password(path, 'test-password-123')

    class Handler(server.Handler):
        db_path = path
        sessions = {}
        attempts = {}

    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as srv:
        worker = threading.Thread(
            target=srv.serve_forever,
            daemon=True
        )
        worker.start()

        try:
            base = 'http://127.0.0.1:' + str(srv.server_port)

            op = urllib.request.build_opener(
                urllib.request.ProxyHandler({}),
                urllib.request.HTTPCookieProcessor(
                    http.cookiejar.CookieJar()
                )
            )

            def req(route, body=None, method=None):
                request = urllib.request.Request(
                    base + route,
                    data=None if body is None
                    else json.dumps(body).encode(),
                    headers={'Content-Type': 'application/json'},
                    method=method
                )
                try:
                    with op.open(request, timeout=10) as response:
                        return response.status, json.load(response)
                except urllib.error.HTTPError as error:
                    with error:
                        return error.code, json.load(error)

            def read():
                code, data = req('/api/state')
                assert code == 200, data
                return data

            def save(body):
                return req('/api/state', body, 'PUT')

            assert req('/api/state')[0] == 401
            assert req('/api/login', {
                'password': 'test-password-123'
            })[0] == 200

            seed = read()
            empty_workspace = copy.deepcopy(seed['state'])
            seed['state']['projects'] = [
                project('stitch', 'Stitch Fix Unboxing')
            ]
            seed['state']['ai_chats'] = [
                conversation('general-chat'),
                conversation('other-chat')
            ]

            assert save(seed)[0] == 200
            original = read()

            proposed = copy.deepcopy(original)
            new_project = project(
                'unbound',
                'Unbound Development Video'
            )

            new_project['shots'] = [
                {
                    'id': 'shot-' + str(i),
                    'text': 'Reviewed shot ' + str(i),
                    'done': False
                }
                for i in range(1, 8)
            ]

            proposed['state']['projects'].append(new_project)
            proposed['state']['ai_chats'][0]['projectId'] = 'unbound'
            proposed['chatAssociation'] = {
                'chatId': 'general-chat',
                'projectId': 'unbound'
            }

            def rejected(label, body, expected):
                code, result = save(body)
                assert code == 409, (label, code, result)
                assert read() == expected, label
                print('PASS rejected without mutation:', label)

            # Missing explicit association intent.
            bad = copy.deepcopy(proposed)
            del bad['chatAssociation']
            rejected('silent association', bad, original)

            # Mismatched conversation identifier.
            bad = copy.deepcopy(proposed)
            bad['chatAssociation']['chatId'] = 'other-chat'
            rejected('wrong conversation', bad, original)

            # Mismatched destination.
            bad = copy.deepcopy(proposed)
            bad['chatAssociation']['projectId'] = 'stitch'
            rejected('wrong destination', bad, original)

            # Missing destination.
            bad = copy.deepcopy(proposed)
            bad['state']['projects'].pop()
            rejected('missing project', bad, original)

            # Conversation content modification.
            bad = copy.deepcopy(proposed)
            bad['state']['ai_chats'][0]['title'] = 'Changed title'
            rejected('conversation modification', bad, original)

            # Unrelated project modification.
            bad = copy.deepcopy(proposed)
            bad['state']['projects'][0]['title'] = 'Changed Stitch Fix'
            rejected('unrelated project modification', bad, original)

            # Unrelated conversation modification.
            bad = copy.deepcopy(proposed)
            bad['state']['ai_chats'][1]['title'] = 'Changed chat'
            rejected('unrelated conversation modification', bad, original)

            # Stale workspace version.
            bad = copy.deepcopy(proposed)
            bad['version'] -= 1
            rejected('stale workspace version', bad, original)

            # Malformed association intent.
            bad = copy.deepcopy(proposed)
            bad['chatAssociation'] = 'invalid'
            rejected('malformed intent', bad, original)

            # Successful atomic creation.
            code, result = save(proposed)
            assert code == 200, result

            committed = read()

            assert committed['version'] == original['version'] + 1
            assert len(committed['state']['projects']) == 2
            assert committed['state']['projects'][0] == \
                original['state']['projects'][0]

            assert committed['state']['projects'][1]['id'] == 'unbound'
            assert len(committed['state']['projects'][1]['shots']) == 7

            saved_chat = committed['state']['ai_chats'][0]
            assert saved_chat['projectId'] == 'unbound'

            assert saved_chat['turns'] == \
                original['state']['ai_chats'][0]['turns']

            assert committed['state']['ai_chats'][1] == \
                original['state']['ai_chats'][1]

            print('PASS atomic project, seven shots and association')
            print('PASS conversation history and Stitch Fix preserved')

            # Replaying the old request cannot create duplicates.
            rejected('stale request replay', proposed, committed)

            # An already linked conversation cannot move.
            bad = copy.deepcopy(committed)
            bad['state']['ai_chats'][0]['projectId'] = 'stitch'
            bad['chatAssociation'] = {
                'chatId': 'general-chat',
                'projectId': 'stitch'
            }
            rejected('linked conversation reassignment', bad, committed)

            # A second General conversation may link to an existing project.
            existing = copy.deepcopy(committed)
            existing['state']['ai_chats'][1]['projectId'] = 'stitch'
            existing['chatAssociation'] = {
                'chatId': 'other-chat',
                'projectId': 'stitch'
            }

            code, result = save(existing)
            assert code == 200, result

            final = read()
            assert final['state']['ai_chats'][1]['projectId'] == 'stitch'
            assert final['state']['projects'] == \
                committed['state']['projects']

            print('PASS explicit association with existing project')
            # Current backup remains compatible.
            backup = copy.deepcopy(final['state'])
            current = read()

            assert save({
                'version': current['version'],
                'state': backup,
                'backupRestore': True
            })[0] == 200

            assert read()['state'] == backup

            print('PASS current backup restoration preserves associations')

            # Older backup would detach a linked conversation.
            current = read()
            older = copy.deepcopy(committed['state'])

            rejected(
                'older backup would reverse association',
                {
                    'version': current['version'],
                    'state': older,
                    'backupRestore': True
                },
                current
            )

            # Restore to an empty workspace in the temporary DB.
            current = read()

            assert save({
                'version': current['version'],
                'state': empty_workspace
            })[0] == 200

            current = read()

            assert save({
                'version': current['version'],
                'state': backup,
                'backupRestore': True
            })[0] == 200

            assert read()['state'] == backup

            print('PASS empty workspace backup restoration')

            # Archived targets cannot receive associations.
            before = copy.deepcopy(original['state'])
            after = copy.deepcopy(proposed['state'])
            after['projects'][-1]['archived'] = True

            assert server.chat_association_error(
                before,
                after,
                proposed['chatAssociation']
            )

            print('PASS archived destination association rejected')

            # Restoring and associating an archived project in
            # the same association request must also be rejected.
            before['projects'][0]['archived'] = True
            after = copy.deepcopy(before)
            after['projects'][0]['archived'] = False
            after['ai_chats'][0]['projectId'] = 'stitch'

            assert server.chat_association_error(
                before,
                after,
                {
                    'chatId': 'general-chat',
                    'projectId': 'stitch'
                }
            )

            print('PASS archived project restore-and-associate blocked')

            # Deleting an active project preserves saved chats.
            current = read()
            deletion = copy.deepcopy(current)
            deletion['state']['projects'] = [
                p for p in deletion['state']['projects']
                if p['id'] != 'unbound'
            ]

            assert save(deletion)[0] == 200
            assert read()['state']['ai_chats'] == backup['ai_chats']

            print('PASS project deletion preserves conversation history')

            print('=== WF-001D API TRANSACTION TESTS PASSED ===')

        finally:
            srv.shutdown()
            worker.join(timeout=10)
