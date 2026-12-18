"""V2.1 public YouTube collection; no new credentials or dependencies."""
from contextlib import closing as _sqlite_closing
import datetime as dt, json, sqlite3, threading, time, uuid
from urllib.parse import urlencode
from urllib.request import urlopen
from modules import extend, youtube_snapshot

def request(config, endpoint, **params):
    key=config.get('youtube_api_key')
    if not key: raise ValueError('YouTube API key is not configured.')
    try:
        with urlopen('https://www.googleapis.com/youtube/v3/'+endpoint+'?'+urlencode({**params,'key':key}),timeout=20) as r:
            return json.load(r)
    except Exception: raise ValueError('YouTube request failed. Check API key, quota and connection.') from None

def collect(config):
    channel=config.get('youtube_channel_id')
    if not channel: raise ValueError('YouTube channel ID is not configured.')
    items=request(config,'channels',part='snippet,statistics,contentDetails',id=channel).get('items',[])
    if not items: raise ValueError('YouTube channel not found.')
    item=items[0]; stat=item['statistics']; playlist=item['contentDetails']['relatedPlaylists']['uploads']
    stamp=dt.datetime.now(dt.timezone.utc).isoformat(); date=dt.date.fromisoformat(stamp[:10]).isoformat()
    daily=dict(id=uuid.uuid4().hex,date=date,recordedAt=stamp,views=str(stat.get('viewCount','')),subscribers='' if stat.get('hiddenSubscriberCount') else str(stat.get('subscriberCount','')),videos=str(stat.get('videoCount','')),title=item['snippet']['title'])
    ids=[]; page=None
    # Up to 100 recent uploads; no expensive search calls.
    for _ in range(2):
        params=dict(part='contentDetails',playlistId=playlist,maxResults=50)
        if page: params['pageToken']=page
        result=request(config,'playlistItems',**params)
        ids.extend(x['contentDetails']['videoId'] for x in result.get('items',[]) if x.get('contentDetails',{}).get('videoId'))
        page=result.get('nextPageToken')
        if not page: break
    videos=[]
    for i in range(0,len(ids),50):
        for v in request(config,'videos',part='snippet,statistics',id=','.join(ids[i:i+50])).get('items',[]):
            s=v['statistics']; sn=v['snippet']
            if v['id'] not in ids: continue
            videos.append(dict(id='yt-'+v['id'],videoId=v['id'],title=sn.get('title',''),published=sn.get('publishedAt',''),views=str(s.get('viewCount','')),likes=str(s.get('likeCount','')),comments=str(s.get('commentCount','')),recordedAt=stamp))
    return daily,videos

class YoutubeWorker:
    def __init__(self,path,config):
        self.path=path; self.config=config; self.lock=threading.Lock(); self.info={'running':False,'message':'No collection attempted since startup.'}
    def status(self): return dict(self.info)
    def start(self):
        if not self.lock.acquire(False): return False
        self.info={'running':True,'message':'Fetching channel and video statistics…'}
        threading.Thread(target=self.run,daemon=True).start(); return True
    def run(self):
        try:
            daily,videos=collect(self.config)
            with _sqlite_closing(sqlite3.connect(self.path,timeout=15)) as db, db:
                db.execute('BEGIN IMMEDIATE')
                raw=db.execute('SELECT data FROM workspace WHERE id=1').fetchone()[0]; state=extend(json.loads(raw))
                # One latest public sample per UTC date; preserve all manual V2 snapshots.
                state['yt_daily']=[x for x in state['yt_daily'] if x['date']!=daily['date']]+[daily]
                state['yt_videos']=videos
                db.execute('UPDATE workspace SET version=version+1,data=? WHERE id=1',(json.dumps(state,ensure_ascii=False),))
            self.info={'running':False,'message':'Saved public statistics for '+daily['date']+' (UTC).','lastRun':daily['recordedAt']}
        except Exception:
            self.info={'running':False,'message':'Collection failed. Existing statistics retained; check API key, channel ID, quota and connection.'}
        finally: self.lock.release()
    def schedule(self):
        def loop():
            while True:
                try:
                    with _sqlite_closing(sqlite3.connect(self.path)) as db, db:
                        s=extend(json.loads(db.execute('SELECT data FROM workspace WHERE id=1').fetchone()[0]))
                    latest=max((x.get('recordedAt','') for x in s['yt_daily']),default='')
                    due=not latest or (dt.datetime.now(dt.timezone.utc)-dt.datetime.fromisoformat(latest)).total_seconds()>=86400
                    if due and self.config.get('youtube_api_key') and self.config.get('youtube_channel_id'): self.start()
                except Exception: pass
                time.sleep(300)
        threading.Thread(target=loop,daemon=True).start()
