#!/usr/bin/env bash
set -euo pipefail
if [ "$(id -u)" -eq 0 ]; then echo 'Run as your normal Pi user, not with sudo.'; exit 1; fi
app_dir="$(cd "$(dirname "$0")" && pwd)"
user="$(id -un)"
# Require a simple path so systemd unit directives are not ambiguous.
if [[ ! "$app_dir" =~ ^/[A-Za-z0-9_./-]+$ ]]; then echo 'Move the app to a folder without spaces or special characters, then retry.'; exit 1; fi
command -v python3 >/dev/null
mkdir -p "$app_dir/data"
sudo tee /etc/systemd/system/twitchdprints-hub.service >/dev/null <<EOF
[Unit]
Description=TwitchdPrints Creator Hub
After=network.target

[Service]
Type=simple
User=$user
WorkingDirectory=$app_dir
ExecStart=/usr/bin/python3 $app_dir/server.py --host 0.0.0.0 --port 8787
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
sudo systemctl daemon-reload
sudo systemctl enable --now twitchdprints-hub.service
sudo systemctl status twitchdprints-hub.service --no-pager
