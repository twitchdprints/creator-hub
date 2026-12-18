#!/usr/bin/env python3
"""Add synthetic, repeatable fixtures to the dedicated stopped DEV workspace."""
from contextlib import closing as _sqlite_closing
import datetime as dt
import json
import os
from pathlib import Path
import socket
import sqlite3
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from modules import extend
from server import valid_state


def fixtures(today):
    def date(offset): return (today + dt.timedelta(days=offset)).isoformat()
    def gear(id, name, category):
        return dict(id='fixture-gear-'+id,name=name,category=category,condition='Ready',notes='Synthetic sandbox equipment; not actual inventory.')
    def preset(id, name, fps, shutter, aperture, iso, focal):
        return dict(id='fixture-preset-'+id,name=name,camera='Demo camera',lens='Demo zoom 18–50mm',resolution='4K',fps=fps,shutter=shutter,aperture=aperture,iso=iso,wb='5600K',profile='Standard',focus='Manual',focal=focal,stabilization='Tripod',orientation='Landscape',notes='Synthetic settings for UI testing only.')
    def shot(id,text,p,duration):
        keys={'camera':'body','lens':'lens','resolution':'resolution','fps':'fps','shutter':'shutter','aperture':'aperture','iso':'iso','wb':'wb','profile':'profile','focus':'focus','focal':'focal','stabilization':'stabilization','orientation':'orientation','name':'preset'}
        c={v:p[k] for k,v in keys.items()}; c.update(lighting='Soft LED',movement='Static tripod',duration=duration)
        return dict(id='fixture-shot-'+id,text=text,done=False,camera=c)
    p1=preset('standard','Demo cinematic 24p','23.98 fps','1/50','f/4','400','35mm')
    p2=preset('slow','Demo slow motion 60p','59.94 fps','1/125','f/4','800','50mm')
    return {'equipment':[gear('body','Demo camera','Camera'),gear('lens','Demo zoom 18–50mm','Lens'),gear('tripod','Demo tripod','Support'),gear('light','Demo LED panel','Lighting')],
            'presets':[p1,p2],
            'projects':[dict(id='fixture-project-product',title='[DEMO] Cinematic tabletop showcase',type='YouTube Short',status='Planning',date=date(6),description='Synthetic example for testing filming, editing and exports.',shots=[shot('hero','Opening hero shot',p1,'5 sec'),shot('detail','Slow-motion detail shot',p2,'6 sec')],checklist=[dict(id='fixture-task-light',text='Prepare lighting',done=False),dict(id='fixture-task-backup',text='Back up sample footage',done=False)]),dict(id='fixture-project-studio',title='[DEMO] Studio tour',type='YouTube video',status='Editing',date='',description='Synthetic example for testing post-production.',shots=[],checklist=[])],
            'events':[dict(id='fixture-event-plan',title='[DEMO] Plan tabletop showcase',date=date(1),type='Planning',notes='Synthetic calendar event.'),dict(id='fixture-event-film',title='[DEMO] Film tabletop showcase',date=date(2),type='Filming',notes='Synthetic calendar event.'),dict(id='fixture-event-rest',title='[DEMO] Rest day',date=date(3),type='Rest / Recovery',notes='No production scheduled.')],
            'yt_daily':[dict(id='fixture-snapshot-'+str(i),date=date(i),recordedAt=date(i)+'T12:00:00+00:00',views=str(1000+50*(i+2)),subscribers=str(100+i+2),videos='12',title='DEMO — synthetic channel') for i in (-2,-1,0)]}


def seed(db_path,today):
    with _sqlite_closing(sqlite3.connect(db_path,timeout=10)) as db, db:
        db.execute('BEGIN IMMEDIATE')
        version,raw=db.execute('SELECT version,data FROM workspace WHERE id=1').fetchone()
        state=extend(json.loads(raw))
        if not valid_state(state): raise ValueError('Existing workspace is invalid; no changes made.')
        added={}
        for key,rows in fixtures(today).items():
            # Existing fixture IDs remain untouched, including user edits.
            ids={x['id'] for x in state[key]}
            new=[x for x in rows if x['id'] not in ids]
            state[key].extend(new); added[key]=len(new)
        if not valid_state(state): raise ValueError('Fixture validation failed; no changes made.')
        if sum(added.values()):
            db.execute('UPDATE workspace SET version=?,data=? WHERE id=1',(version+1,json.dumps(state,ensure_ascii=False)))
        return added


def main():
    if socket.gethostname().split('.')[0]!='twitchd-dev' or os.getuid()==0 or Path.home().name!='devadmin':
        raise SystemExit('Refusing: use the devadmin account on twitchd-dev only.')
    root=Path.home()/'creator-hub-sandbox'; db=root/'data'/'creator-hub.sqlite3'
    if not db.is_file() or db.resolve()!=db or 'DEVELOPMENT SANDBOX' not in (root/'static/index.html').read_text():
        raise SystemExit('Refusing: expected independent sandbox database and banner.')
    service=subprocess.run(['systemctl','--user','show','creator-hub-dev','-p','ActiveState','--value'],capture_output=True,text=True)
    if service.returncode or service.stdout.strip()!='inactive': raise SystemExit('Stop creator-hub-dev before loading fixtures.')
    backup=db.with_name('before-demo-'+dt.datetime.now().strftime('%Y%m%d-%H%M%S-%f')+'.sqlite3')
    os.umask(0o077)
    with _sqlite_closing(sqlite3.connect(db)) as src, src, _sqlite_closing(sqlite3.connect(backup)) as dest, dest: src.backup(dest)
    print('Private sandbox database backup:',backup)
    print('Added:',seed(db,dt.date.today()))
    print('Existing records preserved; no external requests made.')

if __name__=='__main__': main()
