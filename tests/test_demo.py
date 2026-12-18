from contextlib import closing as _sqlite_closing
import datetime as dt
import importlib.util
import json
from pathlib import Path
import sqlite3
import tempfile
from server import init_db

spec=importlib.util.spec_from_file_location('demo',Path(__file__).resolve().parents[1]/'scripts/seed-demo.py')
demo=importlib.util.module_from_spec(spec); spec.loader.exec_module(demo)
with tempfile.TemporaryDirectory() as d:
    db=Path(d)/'test.sqlite3'; init_db(db)
    with _sqlite_closing(sqlite3.connect(db)) as c, c:
        state=json.loads(c.execute('SELECT data FROM workspace').fetchone()[0]); state['projects'].append(dict(id='existing',title='Existing project',type='Other',status='Planning',date='',description='',shots=[],checklist=[])); c.execute('UPDATE workspace SET data=?',(json.dumps(state),))
    added=demo.seed(db,dt.date(2026,12,15)); assert added['presets']==2 and added['projects']==2
    assert sum(demo.seed(db,dt.date(2026,12,16)).values())==0
    with _sqlite_closing(sqlite3.connect(db)) as c, c:
        version,raw=c.execute('SELECT version,data FROM workspace').fetchone(); state=json.loads(raw); assert version==1 and len(state['projects'])==3 and state['projects'][0]['id']=='existing'
        assert demo.valid_state(state) and state['projects'][1]['shots'][0]['camera']['fps']=='23.98 fps'
print('PASS synthetic demo fixtures, valid camera presets, existing data preserved, duplicate prevention')
