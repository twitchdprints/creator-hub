#!/usr/bin/env python3
"""Enter API key privately and update only AI settings."""
import json, getpass, os, sys
from pathlib import Path
os.umask(0o077)
root=Path(os.environ.get('HUB_DATA_DIR', Path(__file__).resolve().parent/'data')).resolve()
if not (root/'creator-hub.sqlite3').is_file(): sys.exit('Existing database not found.')
config=root/'config.json'; c=json.loads(config.read_text()) if config.exists() else {}
keypath=root/'ai-key.txt'
print('OpenAI API billing is separate from ChatGPT. Never share this key or configuration.')
key=getpass.getpass('OpenAI API key (hidden; blank keeps existing): ').strip()
if key and (len(key)<15 or any(ch.isspace() for ch in key)): sys.exit('Key format looks invalid; no changes made.')
if not key and not keypath.exists(): sys.exit('No key provided; no changes made.')
model=input('Model ['+str(c.get('ai_model','gpt-4.1-mini'))+']: ').strip() or c.get('ai_model','gpt-4.1-mini')
if not model or len(model)>100: sys.exit('Invalid model.')
def number(label,k,default,lo,hi):
    old=c.get(k,default); val=input(f'{label} [{old}]: ').strip()
    n=int(val or old)
    if not lo<=n<=hi: raise ValueError('Outside permitted range')
    return n
try:
    daily=number('Daily request cap','ai_daily_requests',5,1,100)
    monthly=number('Monthly request cap','ai_monthly_requests',40,1,1000)
    out=number('Maximum output tokens per request','ai_max_output_tokens',1400,256,4000)
except ValueError: sys.exit('Invalid limit; no changes made.')
print('Weekly report is optional and sends a limited workspace summary to OpenAI automatically, once per UTC ISO week. It uses your API quota. No notes or images are sent by scheduled reports.')
weekly=input('Enable automatic weekly reports? Type YES to opt in [no]: ').strip()=='YES'
c.update(ai_model=model,ai_daily_requests=daily,ai_monthly_requests=monthly,ai_max_output_tokens=out,ai_weekly_report=weekly)
def write(path,data):
    tmp=path.with_suffix(path.suffix+'.new'); tmp.write_text(data,encoding='utf8'); tmp.chmod(0o600); os.replace(tmp,path)
if key: write(keypath,key+'\n')
write(config,json.dumps(c,indent=2)+'\n')
print('AI settings saved. Restart your own Creator Hub instance.')
