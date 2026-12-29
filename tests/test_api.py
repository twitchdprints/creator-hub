"""Run in a patched V3 source directory (uses a temporary database, mock API)."""
from contextlib import closing as _sqlite_closing
import tempfile, pathlib, json, sqlite3, threading, urllib.request, urllib.error, http.cookiejar, io
import server, agent30, modules
from http.server import ThreadingHTTPServer
from unittest.mock import patch
with tempfile.TemporaryDirectory() as td:
    path=pathlib.Path(td)/'creator-hub.sqlite3'; server.init_db(path); modules.set_password(path,'test-password-123')
    with _sqlite_closing(sqlite3.connect(path)) as db, db:
        raw={'projects':[{'id':'p','title':'Existing project','type':'YouTube Short','status':'Editing','date':'2030-01-01','description':'PRIVATE NOTE','shots':[],'checklist':[]}],'equipment':[{'id':'e','name':'R50 V','category':'Camera','condition':'Ready','notes':'PRIVATE GEAR NOTE'}],'events':[]}
        db.execute('UPDATE workspace SET data=?',(json.dumps(raw),))
    (path.parent/'ai-key.txt').write_text('test-key-not-real')
    backup=modules.BackupWorker(path,{})
    H=server.Handler; H.db_path=path; H.backup=backup; H.agent=agent30.Agent(path,{'ai_daily_requests':2},backup)
    assert H.agent.status()['dailyUsed']==0
    assert modules.verify_password(path,'test-password-123')
    with ThreadingHTTPServer(('127.0.0.1',0),H) as srv:
        worker=threading.Thread(
            target=srv.serve_forever,
            daemon=True
        )
        worker.start()
        try:
            base='http://127.0.0.1:'+str(srv.server_port)
            op=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
            def req(p,body=None,method=None):
                try:
                    r=op.open(urllib.request.Request(base+p,data=None if body is None else json.dumps(body).encode(),headers={'Content-Type':'application/json'},method=method),timeout=10);return r.status,json.load(r)
                except urllib.error.HTTPError as e: return e.code,json.load(e)
            # Theme assets must be served before login, with valid content types.
            for asset, content_types, content in [
                ('/theme.js', ('text/javascript', 'application/javascript'), b'UnboundTheme'),
                ('/favicon-light.svg', ('image/svg+xml',), b'<svg'),
            ]:
                for method in ('GET', 'HEAD'):
                    with op.open(urllib.request.Request(base+asset, method=method), timeout=10) as r:
                        assert r.status == 200 and r.headers.get_content_type() in content_types
                        assert content in r.read() if method == 'GET' else r.read() == b''
            for asset in ('/server.py', '/data/ai-key.txt', '/config.json'):
                try:
                    op.open(base+asset, timeout=10)
                    raise AssertionError('Private path served: '+asset)
                except urllib.error.HTTPError as e:
                    assert e.code == 404
            print('PASS theme HTTP GET/HEAD, MIME types and private path restrictions')
            assert req('/api/workstation-backup/status')[0]==401
            with patch.object(H.klipper_monitor, 'status') as monitor:
                assert req('/api/klipper/status')[0] == 401
                monitor.assert_not_called()

            assert req('/api/ai/status')[0]==401
            assert req('/api/ai/ask',{'question':'hello'})[0]==401
            assert req('/api/login',{'password':'test-password-123'})[0]==200

            # UI-005: authenticated, read-only workstation monitoring.
            code, result = req('/api/workstation-backup/status')
            assert code == 200
            assert result['status'] == 'unavailable'

            with patch.object(
                H, 'workstation_backup',
                server.WorkstationBackupMonitor(simulate=True)
            ):
                code, result = req('/api/workstation-backup/status')
                assert code == 200
                assert result['simulated'] is True
                assert result['status'] == 'running'
                assert result['folders_completed'] == 1
                assert result['folders_total'] == 5

                for method in ('POST', 'PUT'):
                    try:
                        op.open(urllib.request.Request(
                            base+'/api/workstation-backup/status',
                            data=b'{}',
                            headers={'Content-Type':'application/json'},
                            method=method
                        ), timeout=10)
                        raise AssertionError('Unexpected write access')
                    except urllib.error.HTTPError as e:
                        assert e.code == 404
                        e.close()

            print('PASS UI-005 authentication and read-only API')

            # UI-006A: authenticated, read-only Klipper monitoring.
            code, result = req('/api/klipper/status')
            assert code == 200
            assert result['connection'] == 'disabled'

            with patch.object(
                H, 'klipper_monitor',
                server.MoonrakerMonitor(enabled=True)
            ) as monitor:
                with patch.object(monitor, '_get', side_effect=[
                    {'klippy_connected': True, 'klippy_state': 'ready'},
                    {'status': {
                        'print_stats': {'state': 'standby', 'info': {}},
                        'extruder': {'temperature': 25.35, 'target': 0},
                        'heater_bed': {'temperature': 24.43, 'target': 0},
                        'display_status': {'progress': 0},
                    }},
                ]) as request:
                    code, result = req('/api/klipper/status')
                    assert code == 200
                    assert result['connection'] == 'online'
                    assert result['state'] == 'standby'
                    assert result['nozzle_c'] == 25.35
                    assert request.call_count == 2

                    for method in ('POST', 'PUT'):
                        try:
                            op.open(urllib.request.Request(
                                base+'/api/klipper/status',
                                data=b'{}',
                                headers={'Content-Type':'application/json'},
                                method=method
                            ), timeout=10)
                            raise AssertionError('Unexpected write access')
                        except urllib.error.HTTPError as e:
                            assert e.code == 404
                            e.close()

                    assert request.call_count == 2

            print('PASS UI-006A authentication and read-only API')


            assert req('/api/ai/ask',{'question':'hello','consent':False})[0]==400
            def mock(req,timeout):
                data=json.loads(req.data); assert data['store'] is False
                assert 'PRIVATE NOTE' not in json.dumps(data); assert 'Existing project' in json.dumps(data)
                return io.BytesIO(json.dumps({'status':'completed','usage':{'input_tokens':22,'output_tokens':10},'output':[{'type':'message','content':[{'type':'output_text','text':'1. Hero shot'}]}]}).encode())
            with patch.object(agent30,'urlopen',mock):
                body={'question':'plan shots','mode':'shots','consent':True,'workspace':True,'chatId':'test-chat','chatNew':True}
                assert req('/api/ai/ask',body)==(200,{'answer':'1. Hero shot','model':'gpt-4.1-mini','inputTokens':22,'outputTokens':10,'incomplete':False,'incompleteReason':None,'chatSaved':True})
                H.agent.weekly_once()
                assert req('/api/ai/ask',body)[0]==400
            code,x=req('/api/state'); assert code==200 and x['state']['projects'][0]['title']=='Existing project' and len(x['state']['ai_reports'])==1
            assert len(x['state']['ai_chats'])==1 and json.loads(x['state']['ai_chats'][0]['turns'])[0]['answer']=='1. Hero shot'
            assert server.valid_state(x['state']); assert req('/api/state',x,'PUT')[0]==200
            assert req('/api/state',x,'PUT')[0]==409
            assert H.agent.status()['dailyUsed']==2
            backup.lock.acquire();backup.run();f=next((path.parent/'backups').glob('*.json'));saved=json.loads(f.read_text());assert saved['state']['ai_reports'];assert 'test-key' not in f.read_text()

            # EQ-001: actual HTTP equipment lifecycle integration.
            from copy import deepcopy

            _, eq_baseline = req('/api/state')

            def eq_read():
                code, result = req('/api/state')
                assert code == 200
                return result

            def eq_save(mutator, expected=200, **options):
                before = eq_read()
                candidate = deepcopy(before)
                mutator(candidate['state'])
                candidate.update(options)

                code, result = req('/api/state', candidate, 'PUT')
                assert code == expected, (expected, code, result)

                after = eq_read()

                if expected != 200:
                    assert after == before, 'Rejected save changed workspace'
                else:
                    assert after['version'] == before['version'] + 1

                return after

            def eq_item(state):
                return next(
                    item for item in state['equipment']
                    if item['id'] == 'eq001-test'
                )

            def eq_archive(state):
                item = eq_item(state)
                item['archived'] = True
                item['archivedAt'] = '2026-12-29T12:00:00Z'

            def eq_restore(state):
                item = eq_item(state)
                item.pop('archived', None)
                item.pop('archivedAt', None)

            def eq_delete(state):
                state['equipment'] = [
                    item for item in state['equipment']
                    if item['id'] != 'eq001-test'
                ]

            def eq_intent(action):
                return {
                    'equipmentId': 'eq001-test',
                    'action': action
                }

            original = {
                'id': 'eq001-test',
                'name': 'EQ001 Synthetic Camera',
                'category': 'Camera',
                'condition': 'Ready',
                'notes': 'Original metadata',
                'purchaseCost': '435.00',
                'purchaseDate': '2026-12-15',
                'favorite': True
            }

            eq_save(
                lambda s:s['equipment'].append(deepcopy(original))
            )

            print('PASS EQ-001 ordinary equipment creation')

            eq_save(eq_archive, 409)

            print('PASS EQ-001 silent archive rejected')

            eq_save(eq_delete, 409, equipmentAction=eq_intent('delete'))

            print('PASS EQ-001 active deletion rejected')

            result = eq_save(
                eq_archive,
                equipmentAction=eq_intent('archive')
            )

            expected_item = deepcopy(original)
            expected_item['archived'] = True
            expected_item['archivedAt'] = '2026-12-29T12:00:00Z'

            assert eq_item(result['state']) == expected_item
            assert result['state']['projects'] == eq_baseline['state']['projects']

            print('PASS EQ-001 archive preserves complete record and project metadata')

            eq_save(
                lambda s:eq_item(s).update({'notes':'Unexpected edit'}),
                409
            )

            print('PASS EQ-001 archived equipment read-only')

            eq_save(eq_restore, 409)

            print('PASS EQ-001 silent restore rejected')

            eq_save(eq_delete, 409)

            print('PASS EQ-001 silent permanent deletion rejected')

            eq_save(
                eq_restore,
                400,
                equipmentAction={'equipmentId':'eq001-test','action':'invalid'}
            )

            print('PASS EQ-001 invalid action rejected')

            eq_save(
                eq_restore,
                400,
                equipmentAction=eq_intent('restore'),
                backupRestore=True
            )

            print('PASS EQ-001 combined recovery and lifecycle operation rejected')

            def eq_unrelated(state):
                eq_restore(state)
                state['projects'][0]['title'] = 'Unexpected project edit'

            eq_save(
                eq_unrelated,
                409,
                equipmentAction=eq_intent('restore')
            )

            print('PASS EQ-001 unrelated project mutation rejected')

            def eq_other_gear(state):
                eq_restore(state)
                state['equipment'][0]['notes'] = 'Unexpected gear edit'

            eq_save(
                eq_other_gear,
                409,
                equipmentAction=eq_intent('restore')
            )

            print('PASS EQ-001 unrelated equipment mutation rejected')

            result = eq_save(
                eq_restore,
                equipmentAction=eq_intent('restore')
            )

            assert eq_item(result['state']) == original

            print('PASS EQ-001 restoration preserves original ID and metadata')

            stale = eq_read()

            eq_save(
                eq_archive,
                equipmentAction=eq_intent('archive')
            )

            eq_archive(stale['state'])
            stale['equipmentAction'] = eq_intent('archive')

            before = eq_read()
            assert req('/api/state', stale, 'PUT')[0] == 409
            assert eq_read() == before

            print('PASS EQ-001 stale revision rejected without mutation')

            # Restore the original record before creating a historical reference.
            eq_save(
                eq_restore,
                equipmentAction=eq_intent('restore')
            )

            def eq_reference(state):
                state['projects'][0]['description'] += (
                    ' | ' + original['name']
                )

            eq_save(eq_reference)

            eq_save(
                eq_archive,
                equipmentAction=eq_intent('archive')
            )

            eq_save(
                eq_delete,
                409,
                equipmentAction=eq_intent('delete')
            )

            print('PASS EQ-001 referenced equipment deletion rejected')

            def eq_remove_reference_and_delete(state):
                state['projects'][0]['description'] = (
                    eq_baseline['state']['projects'][0]['description']
                )
                eq_delete(state)

            eq_save(
                eq_remove_reference_and_delete,
                409,
                equipmentAction=eq_intent('delete')
            )

            print('PASS EQ-001 simultaneous reference removal and deletion rejected')

            # Remove only the synthetic reference in a separate save.
            eq_save(
                lambda s:s['projects'][0].update({
                    'description':
                        eq_baseline['state']['projects'][0]['description']
                })
            )

            archived_snapshot = eq_read()

            result = eq_save(
                eq_delete,
                equipmentAction=eq_intent('delete')
            )

            assert not any(
                item['id'] == 'eq001-test'
                for item in result['state']['equipment']
            )

            print('PASS EQ-001 explicit unreferenced deletion accepted')

            # Recovery of an archived record through explicit backup restore.
            result = eq_save(
                lambda s:s['equipment'].append(
                    deepcopy(eq_item(archived_snapshot['state']))
                ),
                backupRestore=True
            )

            assert eq_item(result['state']) == eq_item(
                archived_snapshot['state']
            )

            print('PASS EQ-001 backup recovery preserves archived metadata')

            eq_save(
                lambda s:eq_item(s).update({'archivedAt':'invalid'}),
                400
            )

            print('PASS EQ-001 malformed archive metadata rejected')

            # Restore the complete original test fixture.
            current = eq_read()

            code, result = req('/api/state', {
                'version': current['version'],
                'state': deepcopy(eq_baseline['state']),
                'backupRestore': True
            }, 'PUT')

            assert code == 200, result
            assert eq_read()['state'] == eq_baseline['state']

            print('PASS EQ-001 original test workspace restored')
            print('=== EQ-001 HTTP INTEGRATION PASSED ===')

            # RC14: timestamp HTTP edge cases.
            timestamp_baseline = eq_read()

            # Ordinary saves cannot manufacture modification dates.
            candidate = deepcopy(timestamp_baseline)
            candidate['state']['projects'][0]['modifiedAt'] = (
                '2099-01-01T00:00:00Z'
            )

            code, response = req('/api/state', candidate, 'PUT')
            assert code == 200, response

            current = eq_read()
            assert current['state'] == timestamp_baseline['state']

            assert response['projectModifiedAt']['p'] == (
                timestamp_baseline['state']['projects'][0].get('modifiedAt')
            )

            print('PASS RC14 ordinary timestamp forgery ignored')

            # Explicit recovery must reject malformed timestamps.
            for invalid in (
                'invalid',
                '2026-02-30T12:00:00Z',
                123,
                None
            ):
                before = eq_read()
                candidate = deepcopy(before)
                candidate['backupRestore'] = True
                candidate['state']['projects'][0]['modifiedAt'] = invalid

                code, response = req('/api/state', candidate, 'PUT')
                assert code == 400, response
                assert eq_read() == before

            print('PASS RC14 invalid backup timestamps rejected')

            # Backup restoration intent must be Boolean.
            before = eq_read()
            candidate = deepcopy(before)
            candidate['backupRestore'] = 'true'

            assert req('/api/state', candidate, 'PUT')[0] == 400
            assert eq_read() == before

            print('PASS RC14 invalid recovery intent rejected')

            # Explicit restoration preserves historical timestamps.
            candidate = deepcopy(before)
            candidate['backupRestore'] = True
            candidate['state']['projects'][0]['modifiedAt'] = (
                '2026-12-01T12:00:00.123456Z'
            )

            code, response = req('/api/state', candidate, 'PUT')
            assert code == 200, response

            current = eq_read()
            assert current['state'] == candidate['state']

            assert response['projectModifiedAt']['p'] == (
                '2026-12-01T12:00:00.123456Z'
            )

            print('PASS RC14 historical timestamp recovery and response metadata')

            # A genuine project edit advances modification metadata.
            before = eq_read()
            candidate = deepcopy(before)
            candidate['state']['projects'][0]['title'] = (
                'Synthetic timestamp edit'
            )

            code, response = req('/api/state', candidate, 'PUT')
            assert code == 200, response

            current = eq_read()
            stamp = current['state']['projects'][0]['modifiedAt']

            assert server.project_modified_datetime(stamp) > (
                server.project_modified_datetime(
                    before['state']['projects'][0]['modifiedAt']
                )
            )

            assert response['projectModifiedAt']['p'] == stamp

            print('PASS RC14 genuine edit advances saved timestamp')

            # An extreme imported timestamp cannot prevent editing.
            candidate = deepcopy(current)
            candidate['backupRestore'] = True
            candidate['state']['projects'][0]['modifiedAt'] = (
                '9999-12-31T23:59:59.999999Z'
            )

            assert req('/api/state', candidate, 'PUT')[0] == 200

            candidate = eq_read()
            candidate['state']['projects'][0]['title'] = (
                'Extreme timestamp recovery test'
            )

            code, response = req('/api/state', candidate, 'PUT')
            assert code == 200, response

            current = eq_read()
            stamp = current['state']['projects'][0]['modifiedAt']

            assert server.project_modified_datetime(stamp) is not None
            assert not stamp.startswith('9999')
            assert response['projectModifiedAt']['p'] == stamp

            print('PASS RC14 extreme imported timestamp remains editable')

            # Restore the original synthetic test fixture.
            code, response = req('/api/state', {
                'version': current['version'],
                'state': deepcopy(timestamp_baseline['state']),
                'backupRestore': True
            }, 'PUT')

            assert code == 200, response
            assert eq_read()['state'] == timestamp_baseline['state']

            print('PASS RC14 original timestamp fixture restored')
            print('=== RC14 TIMESTAMP HTTP EDGE CASES PASSED ===')

            # P0-001: incomplete responses must preserve project data.
            _, before = req('/api/state')
            H.agent.daily = 4  # Temporary test instance only.

            def mock_incomplete(request, timeout):
                return io.BytesIO(json.dumps({
                    'status': 'incomplete',
                    'incomplete_details': {
                        'reason': 'max_output_tokens'
                    },
                    'usage': {
                        'input_tokens': 22,
                        'output_tokens': 1400
                    },
                    'output': [{
                        'type': 'message',
                        'content': [{
                            'type': 'output_text',
                            'text': '[[CALENDAR]]\\n2030-01-01 | Filming'
                        }]
                    }]
                }).encode())

            body = {
                'question': 'Continue production plan',
                'mode': 'schedule',
                'consent': True,
                'workspace': True,
                'chatId': 'test-chat',
                'chatNew': False
            }

            with patch.object(agent30, 'urlopen', mock_incomplete):
                code, result = req('/api/ai/ask', body)
                assert code == 200, result
                assert result['incomplete'] is True
                assert result['chatSaved'] is True
                assert '[Response reached output limit.]' not in result['answer']
                first_reason = result['incompleteReason']
                assert first_reason in ('max_output_tokens', 'content_filter', 'provider_incomplete')

            def mock_oversized(request, timeout):
                return io.BytesIO(json.dumps({
                    'status': 'completed',
                    'usage': {
                        'input_tokens': 22,
                        'output_tokens': 1400
                    },
                    'output': [{
                        'type': 'message',
                        'content': [{
                            'type': 'output_text',
                            'text': 'x' * 24001
                        }]
                    }]
                }).encode())

            with patch.object(agent30, 'urlopen', mock_oversized):
                code, result = req('/api/ai/ask', body)
                assert code == 200, result
                assert result['incomplete'] is True
                assert len(result['answer']) == 24000
                assert result['incompleteReason'] == 'local_character_limit'
                assert result['chatSaved'] is True

            _, after = req('/api/state')
            assert before['state']['projects'] == after['state']['projects']
            assert before['state']['events'] == after['state']['events']

            turns = json.loads(after['state']['ai_chats'][0]['turns'])
            assert len(turns) == 3
            assert 'incompleteReason' not in turns[0]
            assert turns[1]['incompleteReason'] == first_reason
            assert turns[2]['incompleteReason'] == 'local_character_limit'
            assert turns[-1]['answer'].endswith('[Response reached output limit.]')
            assert server.valid_state(after['state'])
            print('PASS backend truncation, saved drafts and project preservation')

            # Project archive lifecycle through authenticated HTTP API.
            import copy

            _, current = req('/api/state')
            original = copy.deepcopy(current)
            original['state']['projects'][0]['status'] = 'Published'

            original['state']['events'].append({
                'id': 'archive-event',
                'title': 'Published film',
                'date': '2030-01-01',
                'type': 'Publishing',
                'notes': 'Preserve publishing history',
                'projectId': 'p'
            })

            original['state']['ai_chats'].append({
                'id': 'archive-chat',
                'title': 'Production conversation',
                'updated': '2030-01-01T00:00:00+00:00',
                'turns': '[]',
                'projectId': 'p'
            })

            original['state']['sessions'].append({
                'id': 'archive-session',
                'name': 'Original filming session',
                'project': 'p',
                'date': '2030-01-01',
                'start': '10:00',
                'minutes': '60',
                'work': '15',
                'rest': '10',
                'notes': 'Preserve filming history'
            })

            original['state']['experiments'].append({
                'id': 'archive-experiment',
                'name': 'Original thumbnail test',
                'project': 'p',
                'variantA': 'Original thumbnail',
                'variantB': 'Alternative thumbnail',
                'impressionsA': '100',
                'clicksA': '10',
                'impressionsB': '100',
                'clicksB': '8',
                'winner': 'A',
                'notes': 'Preserve experiment history',
                'imageA': '',
                'imageB': ''
            })

            assert req('/api/state', original, 'PUT')[0] == 200
            _, published = req('/api/state')

            candidate = copy.deepcopy(published)
            candidate['state']['projects'][0].update({
                'archived': True,
                'archivedAt': '2030-01-01T00:00:00.000Z'
            })

            # Ordinary saves cannot change archive status.
            assert req('/api/state', candidate, 'PUT')[0] == 409

            candidate['archiveAction'] = {
                'projectId': 'p',
                'action': 'archive'
            }

            assert req('/api/state', candidate, 'PUT')[0] == 200
            assert req('/api/state', candidate, 'PUT')[0] == 409

            _, archived = req('/api/state')

            assert archived['state']['projects'][0]['status'] == 'Published'
            assert archived['state']['projects'][0]['archived'] is True
            assert archived['state']['events'] == published['state']['events']
            assert archived['state']['ai_chats'] == published['state']['ai_chats']

            # Reject archived project and associated record modifications.
            for key in ('projects', 'events', 'ai_chats'):
                changed = copy.deepcopy(archived)
                if key == 'projects':
                    changed['state'][key][0]['title'] = 'Invalid edit'
                elif key == 'events':
                    changed['state'][key][-1]['title'] = 'Invalid edit'
                else:
                    changed['state'][key][-1]['title'] = 'Invalid edit'

                assert req('/api/state', changed, 'PUT')[0] == 409

            for key in ('sessions', 'experiments'):
                assert (
                    archived['state'][key]
                    == published['state'][key]
                )

                changed = copy.deepcopy(archived)
                changed['state'][key][-1]['name'] = 'Invalid edit'
                assert req('/api/state', changed, 'PUT')[0] == 409

                changed = copy.deepcopy(archived)
                changed['state'][key][-1]['project'] = ''
                assert req('/api/state', changed, 'PUT')[0] == 409

                changed = copy.deepcopy(archived)
                changed['state'][key].pop()
                assert req('/api/state', changed, 'PUT')[0] == 409

            print('PASS archived filming session and experiment preservation')

            deleted = copy.deepcopy(archived)
            deleted['state']['projects'] = []
            assert req('/api/state', deleted, 'PUT')[0] == 409

            # Archived Assistant requests must not reach the provider.
            ask = {
                'question': 'Modify archived production',
                'mode': 'chat',
                'consent': True,
                'chatId': 'archive-chat',
                'chatNew': False,
                'projectId': 'p'
            }

            with patch.object(agent30, 'urlopen') as provider:
                code, result = req('/api/ai/ask', ask)
                assert code == 400, result
                assert 'read-only' in result['error']
                provider.assert_not_called()

            # Simulated requests obey identical protections.
            with patch.object(H.agent, 'simulate', True):
                code, result = req('/api/ai/ask', ask)
                assert code == 400, result
                assert 'read-only' in result['error']

            # Late responses cannot modify archived conversations.
            try:
                H.agent.save_chat(
                    ask, 'Late question', 'chat',
                    'Late response', False
                )
                raise AssertionError('Archived conversation was writable')
            except agent30.AgentError as e:
                assert 'read-only' in str(e)

            assert req('/api/state')[1] == archived

            # Unchanged archived records can accompany ordinary saves.
            assert req('/api/state', archived, 'PUT')[0] == 200
            _, archived = req('/api/state')

            # Older backups cannot silently restore an archived project.
            older = {
                'version': archived['version'],
                'state': copy.deepcopy(published['state'])
            }

            assert req('/api/state', older, 'PUT')[0] == 409
            assert req('/api/state')[1] == archived

            # Generate an actual local backup of the archived workspace.
            backup.lock.acquire()
            backup.run()

            snapshots = [
                json.loads(f.read_text())
                for f in (path.parent/'backups').glob('*.json')
            ]

            matching = [
                snapshot for snapshot in snapshots
                if snapshot.get('state') == archived['state']
            ]

            assert matching, 'Archived workspace missing from backups'
            snapshot = matching[0]

            # Recover into a separate temporary database.
            recovery_path = path.parent/'archive-recovery.sqlite3'
            assert not recovery_path.exists()

            server.init_db(recovery_path)
            modules.set_password(
                recovery_path, 'test-password-123'
            )

            original_path = H.db_path

            try:
                H.db_path = recovery_path

                assert req('/api/login', {
                    'password': 'test-password-123'
                })[0] == 200

                code, empty = req('/api/state')
                assert code == 200
                assert not empty['state']['projects']

                recovery = {
                    'version': empty['version'],
                    'state': copy.deepcopy(snapshot['state']),
                    'backupRestore': True
                }

                assert req('/api/state', recovery, 'PUT')[0] == 200

                code, recovered = req('/api/state')
                assert code == 200
                assert recovered['state'] == archived['state']

                assert recovered['state']['projects'][0]['archived']
                assert recovered['state']['projects'][0]['id'] == 'p'

                # Recovered archives retain their protection.
                changed = copy.deepcopy(recovered)
                changed['state']['projects'][0]['title'] = 'Invalid edit'

                assert req('/api/state', changed, 'PUT')[0] == 409

            finally:
                H.db_path = original_path

            assert req('/api/state')[1] == archived

            print('PASS archived backup recovery, original IDs, associated records and archive protection')

            restore = copy.deepcopy(archived)
            restore['state']['projects'][0].pop('archived')
            restore['state']['projects'][0].pop('archivedAt')

            assert req('/api/state', restore, 'PUT')[0] == 409

            restore['archiveAction'] = {
                'projectId': 'p',
                'action': 'restore'
            }

            assert req('/api/state', restore, 'PUT')[0] == 200

            _, restored = req('/api/state')
            # Individual project restoration advances modification
            # metadata while preserving all creative content and history.
            expected = copy.deepcopy(published['state'])

            restored_project = next(
                p for p in restored['state']['projects']
                if p['id'] == 'p'
            )

            archived_project = next(
                p for p in archived['state']['projects']
                if p['id'] == 'p'
            )

            restored_stamp = server.project_modified_datetime(
                restored_project.get('modifiedAt')
            )

            archived_stamp = server.project_modified_datetime(
                archived_project.get('modifiedAt')
            )

            assert restored_stamp is not None
            assert archived_stamp is not None
            assert restored_stamp > archived_stamp

            expected_project = next(
                p for p in expected['projects']
                if p['id'] == 'p'
            )

            expected_project['modifiedAt'] = (
                restored_project['modifiedAt']
            )

            # Only the restored project's modification timestamp
            # may differ from its original published workspace.
            assert restored['state'] == expected

            print('PASS restoration timestamp advancement and exact content preservation')

            print('PASS archive lifecycle, explicit intent, associated history, Assistant protection and restoration')

            assert req('/api/logout',{})[0]==200;assert req('/api/ai/status')[0]==401

        finally:
            srv.shutdown()
            worker.join(timeout=5)
            if worker.is_alive():
                raise RuntimeError('API test server failed to stop')

print('PASS authenticated AI, consent, mocked Responses API, notes exclusion, request cap, weekly report, workspace persistence, stale-write protection, backup and logout')
