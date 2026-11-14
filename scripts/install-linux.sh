#!/usr/bin/env bash
# Installs the bot as a systemd service on a Debian/Ubuntu server.
# Run it from the project folder as your normal user (not root):
#   bash scripts/install-linux.sh
# It is safe to run again after pulling updates.
set -euo pipefail

SERVICE=discord-music-bot
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
RUN_USER="$(id -un)"

if [ "$RUN_USER" = "root" ]; then
  echo "Run this as your normal user, not root. It uses sudo where needed." >&2
  exit 1
fi

cd "$ROOT"

node_major() {
  command -v node >/dev/null 2>&1 || { echo 0; return; }
  node -p 'process.versions.node.split(".")[0]'
}

if [ "$(node_major)" -lt 20 ]; then
  echo "Installing Node.js 22..."
  sudo apt-get update
  sudo apt-get install -y ca-certificates curl
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
echo "Node.js $(node --version)"

echo "Installing dependencies..."
npm ci --omit=dev

echo "Downloading yt-dlp and ffmpeg..."
npm run setup

if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
  echo "Created .env from .env.example."
fi

NODE_BIN="$(command -v node)"

sudo tee "/etc/systemd/system/$SERVICE.service" >/dev/null <<EOF
[Unit]
Description=Discord Music Bot
Wants=network-online.target
After=network-online.target

[Service]
Type=simple
User=$RUN_USER
WorkingDirectory=$ROOT
# Update yt-dlp on every start. A failed download keeps the current binary.
ExecStartPre=-$NODE_BIN scripts/setup.js --force
ExecStart=$NODE_BIN src/index.js
Restart=always
RestartSec=10
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable "$SERVICE" >/dev/null

if grep -Eq '^DISCORD_TOKEN=(your-bot-token-here)?[[:space:]]*$' .env; then
  echo
  echo "Almost done. Add your bot token to $ROOT/.env, then run:"
  echo "  sudo systemctl start $SERVICE"
else
  sudo systemctl restart "$SERVICE"
  echo
  echo "The bot is running and will start automatically on boot."
fi

echo
echo "Useful commands:"
echo "  sudo systemctl status $SERVICE     # is it running?"
echo "  journalctl -u $SERVICE -f          # live logs"
echo "  sudo systemctl restart $SERVICE    # restart (also updates yt-dlp)"
