"""V2 workspace validation, password storage and backup worker."""
from contextlib import closing as _sqlite_closing
import datetime as dt
import hashlib, hmac, json, os, secrets, sqlite3, subprocess, threading, time, re
from pathlib import Path
from urllib.request import urlopen
from urllib.parse import urlencode

FIELDS = {
 'presets': ['name','camera','lens','resolution','fps','shutter','aperture','iso','wb','profile','focus','notes'],
 'experiments': ['name','project','variantA','variantB','impressionsA','clicksA','impressionsB','clicksB','winner','notes'],
 'analytics': ['date','period','views','subscribers','watchHours','impressions','ctr','notes'],
 'prints': ['name','printer','material','status','grams','hours','cost','file','notes'],
 'ai_reports': ['date','week','title','text'],
 'ai_profile': ['text'],
 'ai_chats': ['title','updated','turns'],
 'ai_rates': ['model','input','output'],
 'categories': ['name'],
 'branding': ['logo'],
 'monetization': ['watchHours','shortsViews','uploads','subGoal','hourGoal','shortGoal','uploadGoal','notes'],
 'yt_daily': ['date','recordedAt','views','subscribers','videos','title'],
 'yt_videos': ['videoId','title','published','views','likes','comments','recordedAt'],
 'sessions': ['name','project','date','start','minutes','work','rest','notes'],
}
OPTIONAL = {'ai_chats':['projectId'], 'monetization':['studioDate'], 'presets':['stabilization','nd','mist','lut','focal','audio','orientation','cpl'], 'experiments':['imageA','imageB']}
def extend(s):
    out={**s, **{k:s.get(k,[]) for k in FIELDS}}
    for k,fields in OPTIONAL.items():
        out[k]=[{**{f:'' for f in fields},**x} for x in out[k]]
    return out
# Match the browser textarea and JavaScript length counter.
def ai_request_length(text):
    return len(text.encode('utf-16-le', errors='surrogatepass')) // 2

def valid_extra(k,x):
    if not all(isinstance(x.get(f),str) for f in FIELDS[k]): return False
    for f in OPTIONAL.get(k,[]):
        if not isinstance(x.get(f,''),str): return False
    for f in (['logo'] if k=='branding' else ['imageA','imageB'] if k=='experiments' else []):
        v=x.get(f,'')
        if v and (len(v)>550000 or not re.fullmatch(r'data:image/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+',v)): return False
    if k=='ai_chats':
        if len(x.get('projectId',''))>200: return False
        if not 0<len(x['title'].strip())<=160 or len(x['updated'])>50 or len(x['turns'].encode('utf8'))>2_000_000: return False
        try: turns=json.loads(x['turns']); dt.datetime.fromisoformat(x['updated'])
        except (ValueError,TypeError): return False
        return isinstance(turns,list) and len(turns)<=40 and all(isinstance(t,dict) and all(isinstance(t.get(f),str) for f in ('question','answer','mode','date')) and 0<ai_request_length(t['question'])<=4000 and 0<len(t['answer'])<=24100 and len(t['mode'])<=30 and len(t['date'])<=50 for t in turns)
    if k=='ai_rates':
        try: return 0<len(x['model'])<=100 and all(0<=float(x[f])<=100000 for f in ('input','output'))
        except (ValueError,OverflowError): return False
    if k=='ai_profile': return 0<len(x['text'].strip())<=3000
    if k=='ai_reports': return len(x['text'])<=24000 and len(x['title'])<=200 and len(x['date'])<=50 and len(x['week'])<=10
    if k=='categories': return 0<len(x['name'].strip())<=100
    if k=='yt_daily':
        try: dt.date.fromisoformat(x['date']); dt.datetime.fromisoformat(x['recordedAt'])
        except ValueError: return False
    if k=='yt_videos' and not re.fullmatch(r'[A-Za-z0-9_-]{11}',x['videoId']): return False
    def num(f,lo,hi,integer=False,optional=True):
        v=x[f]
        if not v: return optional
        try:
            n=float(v); return lo<=n<=hi and (not integer or n.is_integer())
        except ValueError: return False
    if k=='monetization': return all(num(f,0,1e15) for f in ['watchHours','shortsViews','uploads','subGoal','hourGoal','shortGoal','uploadGoal'])
    if k=='yt_daily': return all(num(f,0,1e15,True) for f in ['views','subscribers','videos'])
    if k=='yt_videos': return all(num(f,0,1e15,True) for f in ['views','likes','comments'])
    if k=='sessions':
        try: dt.date.fromisoformat(x['date']); dt.time.fromisoformat(x['start'])
        except ValueError: return False
        return bool(re.fullmatch(r'\d{2}:\d{2}',x['start'])) and all(num(f,1,1440,True,False) for f in ['minutes','work','rest']) and int(float(x['minutes']))+int(x['start'][:2])*60+int(x['start'][3:])<=1440
    if k=='experiments':
        return all(num(f,0,1e12,True) for f in ['impressionsA','clicksA','impressionsB','clicksB']) and all(not x['clicks'+v] or (x['impressions'+v] and float(x['clicks'+v])<=float(x['impressions'+v])) for v in 'AB')
    if k=='analytics':
        try: dt.date.fromisoformat(x['date'])
        except ValueError: return False
        return all(num(f,0,1e15) for f in ['views','subscribers','watchHours','impressions']) and num('ctr',0,100)
    if k=='prints': return all(num(f,0,1e12) for f in ['grams','hours','cost'])
    return True

def set_password(path,password):
    if len(password)<12: raise ValueError('Use at least 12 characters.')
    salt=secrets.token_hex(16); digest=hashlib.pbkdf2_hmac('sha256',password.encode(),bytes.fromhex(salt),600000).hex()
    with _sqlite_closing(sqlite3.connect(path)) as db, db:
        db.execute('CREATE TABLE IF NOT EXISTS auth (id INTEGER PRIMARY KEY CHECK(id=1), salt TEXT NOT NULL, digest TEXT NOT NULL)')
        db.execute('INSERT OR REPLACE INTO auth VALUES(1,?,?)',(salt,digest))
def password_exists(path):
    with _sqlite_closing(sqlite3.connect(path)) as db, db:
        db.execute('CREATE TABLE IF NOT EXISTS auth (id INTEGER PRIMARY KEY CHECK(id=1), salt TEXT NOT NULL, digest TEXT NOT NULL)')
        return db.execute('SELECT 1 FROM auth').fetchone() is not None
def verify_password(path,password):
    with _sqlite_closing(sqlite3.connect(path)) as db, db: row=db.execute('SELECT salt,digest FROM auth WHERE id=1').fetchone()
    if not row: return False
    d=hashlib.pbkdf2_hmac('sha256',password.encode(),bytes.fromhex(row[0]),600000).hex()
    return hmac.compare_digest(d,row[1])

def read_config(path):
    f=path.parent/'config.json'
    return json.loads(f.read_text(encoding='utf8')) if f.exists() else {}

class BackupWorker:
    def __init__(self,path,config):
        self.path=path; self.config=config; self.lock=threading.Lock(); self.info={'lastRun':None,'results':{},'running':False}; self.interval=float(config.get('backup_interval_hours',24))
        if self.interval<0.1: raise ValueError('backup_interval_hours must be at least 0.1')
    def status(self):
        return {**self.info,'intervalHours':self.interval,'nasConfigured':bool(self.config.get('nas_backup_dir')),'driveConfigured':bool(self.config.get('rclone_remote'))}
    def start(self):
        if not self.lock.acquire(False): return False
        self.info={**self.info,'running':True}
        threading.Thread(target=self.run,daemon=True).start(); return True
    def run(self):
        results={}; stamp=dt.datetime.now(dt.timezone.utc); name='creator-hub-'+stamp.strftime('%Y%m%dT%H%M%S%fZ')+'.json'
        try:
            with _sqlite_closing(sqlite3.connect(self.path)) as db, db: data=json.loads(db.execute('SELECT data FROM workspace WHERE id=1').fetchone()[0])
            payload=json.dumps({'format':'twitchdprints-creator-hub','version':3,'exportedAt':stamp.isoformat(),'state':extend(data)},ensure_ascii=False,indent=2)
            local=self.path.parent/'backups'; local.mkdir(exist_ok=True); f=local/name
            f.write_text(payload,encoding='utf8'); results['Local']='OK'
            nas=self.config.get('nas_backup_dir')
            if nas:
                try:
                    dest=Path(nas); assert dest.is_dir(), 'NAS directory must exist and be mounted'; tmp=dest/(name+'.tmp'); tmp.write_text(payload,encoding='utf8'); tmp.replace(dest/name); results['NAS']='OK'
                except Exception as e: results['NAS']='Failed: '+str(e)
            remote=self.config.get('rclone_remote')
            if remote:
                try:
                    cmd=[self.config.get('rclone_executable','rclone'),'copyto',str(f),remote.rstrip('/')+'/'+name,'--retries','2']
                    if self.config.get('rclone_config'): cmd+=['--config',self.config['rclone_config']]
                    subprocess.run(cmd,check=True,timeout=600,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); results['Google Drive']='OK'
                except Exception: results['Google Drive']='Failed: check rclone installation, remote and permissions.'
            keep=max(1,int(self.config.get('local_backup_keep',30)))
            for old in sorted(local.glob('creator-hub-*.json'),reverse=True)[keep:]: old.unlink()
        except Exception as e: results['Local']='Failed: '+str(e)
        finally:
            self.info={'lastRun':stamp.isoformat(),'results':results,'running':False}; self.lock.release()
    def schedule(self):
        def loop():
            while True:
                self.start(); time.sleep(self.interval*3600)
        threading.Thread(target=loop,daemon=True).start()

def youtube_snapshot(config):
    key=config.get('youtube_api_key') or os.environ.get('YOUTUBE_API_KEY'); channel=config.get('youtube_channel_id')
    if not key or not channel: raise ValueError('Configure youtube_api_key and youtube_channel_id in data/config.json.')
    url='https://www.googleapis.com/youtube/v3/channels?'+urlencode({'part':'snippet,statistics','id':channel,'key':key})
    try:
        with urlopen(url,timeout=15) as r: items=json.load(r)['items']
        if not items: raise ValueError('Channel not found.')
        item=items[0]; s=item['statistics']
        return {'title':item['snippet']['title'],'views':s.get('viewCount',''),'subscribers': '' if s.get('hiddenSubscriberCount') else s.get('subscriberCount',''),'videos':s.get('videoCount','')}
    except Exception: raise ValueError('YouTube request failed. Check channel ID, API key, quota and network.') from None
