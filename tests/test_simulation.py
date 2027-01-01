"""Verify offline AI fixtures without a key or provider access."""
from contextlib import closing as _sqlite_closing
import tempfile, pathlib, sqlite3, json
from unittest.mock import patch
import server, agent30, modules
with tempfile.TemporaryDirectory() as td:
    path=pathlib.Path(td)/'creator-hub.sqlite3'; server.init_db(path)
    a=agent30.Agent(path,{'ai_weekly_report':True},modules.BackupWorker(path,{}),simulate=True)
    assert a.status()['simulation'] and not a.weekly and not a.key()
    body={'question':'Demo plan','mode':'shots','consent':True,'chatId':'fixture','chatNew':True}
    with patch.object(agent30,'urlopen',side_effect=AssertionError('network forbidden')), patch.object(a,'reserve',side_effect=AssertionError('usage forbidden')):
        try: a.ask(dict(body,consent=False)); raise AssertionError('consent missing')
        except agent30.AgentError: pass
        r=a.ask(body); assert r['simulation'] and r['chatSaved'] and r['inputTokens']==r['outputTokens']==0
        lines=r['answer'].split('[[SHOTCARDS]]\n')[1].split('\n[[END]]')[0].splitlines()
        assert len(lines)==4 and all(len(line.split('|'))==24 for line in lines)
        first = [value.strip() for value in lines[0].split('|')]
        assert first[20:] == [
            'Demo mist filter',
            'Demo LUT',
            'Demo external microphone',
            'Demo CPL filter'
        ]
        assert 'Rest / Recovery' in r['answer']

        partial = a.ask(dict(
            body,
            question='[TEST] Truncated production plan',
            chatNew=False
        ))
        assert partial['incomplete'] is True
        assert partial['simulation'] is True
        assert partial['chatSaved'] is True
        assert partial['outputTokens'] == 0
        assert partial['answer'].endswith('| Filming')
        assert a.status()['dailyUsed']==0 and a.status()['monthlyUsed']==0
    with _sqlite_closing(sqlite3.connect(path)) as db, db:
        state=json.loads(db.execute('SELECT data FROM workspace WHERE id=1').fetchone()[0]); assert state['ai_chats'][0]['id']=='fixture'; assert db.execute('SELECT count(*) FROM ai_usage').fetchone()[0]==0
    assert not agent30.Agent(path,{},modules.BackupWorker(path,{})).status().get('simulation',False)
print('PASS offline fixtures, no key, consent, structured shots, saved chat, no API calls or usage, simulation disabled by default')
