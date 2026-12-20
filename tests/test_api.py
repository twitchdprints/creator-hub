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
                assert req('/api/ai/ask',body)==(200,{'answer':'1. Hero shot','model':'gpt-4.1-mini','inputTokens':22,'outputTokens':10,'incomplete':False,'chatSaved':True})
                H.agent.weekly_once()
                assert req('/api/ai/ask',body)[0]==400
            code,x=req('/api/state'); assert code==200 and x['state']['projects'][0]['title']=='Existing project' and len(x['state']['ai_reports'])==1
            assert len(x['state']['ai_chats'])==1 and json.loads(x['state']['ai_chats'][0]['turns'])[0]['answer']=='1. Hero shot'
            assert server.valid_state(x['state']); assert req('/api/state',x,'PUT')[0]==200
            assert req('/api/state',x,'PUT')[0]==409
            assert H.agent.status()['dailyUsed']==2
            backup.lock.acquire();backup.run();f=next((path.parent/'backups').glob('*.json'));saved=json.loads(f.read_text());assert saved['state']['ai_reports'];assert 'test-key' not in f.read_text()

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
                assert result['chatSaved'] is True

            _, after = req('/api/state')
            assert before['state']['projects'] == after['state']['projects']
            assert before['state']['events'] == after['state']['events']

            turns = json.loads(after['state']['ai_chats'][0]['turns'])
            assert len(turns) == 3
            assert turns[-1]['answer'].endswith('[Response reached output limit.]')
            assert server.valid_state(after['state'])
            print('PASS backend truncation, saved drafts and project preservation')

            assert req('/api/logout',{})[0]==200;assert req('/api/ai/status')[0]==401

        finally:
            srv.shutdown()
            worker.join(timeout=5)
            if worker.is_alive():
                raise RuntimeError('API test server failed to stop')

print('PASS authenticated AI, consent, mocked Responses API, notes exclusion, request cap, weekly report, workspace persistence, stale-write protection, backup and logout')
