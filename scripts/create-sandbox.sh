#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
[[ "$(hostname -s)" == twitchd-dev ]] || { echo 'Refusing: run only on twitchd-dev.'; exit 1; }
dest="$HOME/creator-hub-sandbox"
[[ ! -e "$dest" ]] || { echo 'Sandbox exists; refusing to overwrite.'; exit 1; }
mkdir -p "$dest/static"
for f in server.py modules.py hub21.py agent30.py nas_backup.py setup-ai.py config.example.json; do cp "$f" "$dest/"; done
for f in app.js v2.js v21.js v30.js index.html style.css theme.js favicon.svg favicon-light.svg worksheet34.html worksheet34.css worksheet34.js; do cp "static/$f" "$dest/static/"; done
python3 - "$dest" <<'PY2'
from pathlib import Path
import sys
p=Path(sys.argv[1])/'static/index.html'
s=p.read_text().replace('<title>Unbound</title>','<title>DEV — Unbound</title>').replace('<div class="nav-label">WORKSPACE</div>','<div class="nav-label dev-banner">DEVELOPMENT SANDBOX — TEST DATA</div>')
p.write_text(s)
with (p.parent/'style.css').open('a') as f: f.write('\n.dev-banner{background:#e4ac5b;color:#111116;padding:10px;border-radius:6px;font-weight:800}\n')
PY2
printf 'Created %s (no production data or API keys copied).\n' "$dest"
