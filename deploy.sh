#!/usr/bin/env bash
# Deploy / update Call of Jemoeder on the VPS.
#   git clone https://github.com/roypolinder/play.git && cd play && ./deploy.sh
#   (later)  git pull && ./deploy.sh
#
# What it does: builds the game, installs it root-owned in /opt/callofjemoeder,
# runs it as an unprivileged, sandboxed systemd service bound to 127.0.0.1,
# and tells you what to add to Caddy.
#
# Options (env vars): DOMAIN=play.polinderit.nl PORT=3000 BIND_HOST=127.0.0.1
set -euo pipefail

DOMAIN="${DOMAIN:-play.polinderit.nl}"
PORT="${PORT:-3000}"
BIND_HOST="${BIND_HOST:-127.0.0.1}"
APP_DIR="/opt/callofjemoeder"
SVC_USER="callofjemoeder"
SERVICE="callofjemoeder"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31mERROR: %s\033[0m\n' "$*" >&2; exit 1; }

SUDO=""
if [ "$(id -u)" -ne 0 ]; then
  command -v sudo >/dev/null || die "Run as root or install sudo."
  SUDO="sudo"
fi

# --- Node.js >= 22.13
# node:sqlite (the account database) is built in and unflagged from Node 22.13
node_ok() { command -v node >/dev/null && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'; }
if ! node_ok; then
  say "Node.js >= 22.13 not found."
  if command -v apt-get >/dev/null; then
    read -r -p "Install Node 22 from NodeSource (needs internet + sudo)? [y/N] " a
    if [[ "$a" =~ ^[Yy]$ ]]; then
      curl -fsSL https://deb.nodesource.com/setup_22.x | $SUDO -E bash -
      $SUDO apt-get install -y nodejs
    fi
  fi
  node_ok || die "Please install Node.js 22.13+ and re-run."
fi
command -v systemctl >/dev/null || die "systemd is required."

# --- port check (the learning-platform uses 8080; ours defaults to 3000)
if ! $SUDO systemctl is-active --quiet "$SERVICE" && ss -ltn 2>/dev/null | grep -q ":$PORT "; then
  die "Port $PORT is already in use. Re-run with another one: PORT=3100 ./deploy.sh"
fi

# --- build + test
say "Installing dependencies and building"
cd "$SRC"
npm ci --no-audit --no-fund
npm run build            # typecheck + client bundle + single-file server bundle
if [ -z "${SKIP_TESTS:-}" ]; then
  say "Running tests (set SKIP_TESTS=1 to skip)"
  npm test || die "Tests failed, not deploying."
fi

# --- install as a new release (root-owned, read-only for the service user). The server is one bundled file: no node_modules needed.
# Layout: $APP_DIR/releases/<timestamp>/dist, and $APP_DIR/current -> the live release. Old releases are kept for rollback.
RELEASE="$APP_DIR/releases/$(date +%Y%m%d-%H%M%S)"
say "Installing release $(basename "$RELEASE")"
$SUDO mkdir -p "$RELEASE"
$SUDO cp -r "$SRC/dist" "$RELEASE/dist"
$SUDO chown -R root:root "$APP_DIR"
$SUDO chmod -R go-w,a+rX "$APP_DIR"
PREVIOUS="$($SUDO readlink -f "$APP_DIR/current" 2>/dev/null || true)"
$SUDO rm -rf "$APP_DIR/dist" "$APP_DIR/server" "$APP_DIR/shared" "$APP_DIR/node_modules" "$APP_DIR/package.json" "$APP_DIR/package-lock.json"  # legacy layout

# --- service user
if ! id "$SVC_USER" >/dev/null 2>&1; then
  say "Creating system user $SVC_USER"
  $SUDO useradd --system --no-create-home --shell /usr/sbin/nologin "$SVC_USER"
fi

# --- config (kept across deploys)
ENV_FILE="/etc/callofjemoeder.env"
if [ ! -f "$ENV_FILE" ]; then
  say "Writing $ENV_FILE"
  $SUDO tee "$ENV_FILE" >/dev/null <<ENV
PORT=$PORT
HOST=$BIND_HOST
ALLOWED_ORIGINS=https://$DOMAIN
MAX_PER_ROOM=8
MAX_ROOMS=20
MAX_PER_IP=4
KILL_LIMIT=30
ENV
  $SUDO chmod 644 "$ENV_FILE"
fi

if ! $SUDO grep -q '^SMTP_URL=' "$ENV_FILE"; then
  printf '\n\033[1;33m!! Email confirmation is OFF: SMTP_URL is not set in %s.\033[0m\n   Add these lines and run: sudo systemctl restart %s\n     SMTP_URL=smtps://USER:PASSWORD@smtp.yourprovider.com:465\n     MAIL_FROM="Call of Jemoeder <no-reply@%s>"\n   Until then anyone can register without confirming an email address.\n' "$ENV_FILE" "$SERVICE" "$DOMAIN"
fi

# --- systemd unit
say "Installing systemd service"
NODE_BIN="$(command -v node)"
$SUDO tee "/etc/systemd/system/$SERVICE.service" >/dev/null <<UNIT
[Unit]
Description=Call of Jemoeder game server
After=network.target

[Service]
Type=simple
User=$SVC_USER
WorkingDirectory=$APP_DIR/current
EnvironmentFile=$ENV_FILE
# accounts.db (SQLite) and its daily backups live here: writable for the service user, kept across deploys and releases
StateDirectory=callofjemoeder
StateDirectoryMode=0700
Environment=DATA_DIR=/var/lib/callofjemoeder
ExecStart=$NODE_BIN dist/server/index.js
Restart=always
RestartSec=2
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
PrivateDevices=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX
RestrictNamespaces=true
LockPersonality=true
MemoryMax=512M
TasksMax=64

[Install]
WantedBy=multi-user.target
UNIT
$SUDO ln -sfn "$RELEASE" "$APP_DIR/current"   # atomic switch to the new release
$SUDO systemctl daemon-reload
$SUDO systemctl enable "$SERVICE" >/dev/null
$SUDO systemctl restart "$SERVICE"

# --- health check
PORT_ACTUAL="$($SUDO sh -c ". $ENV_FILE; echo \$PORT")"
HOST_ACTUAL="$($SUDO sh -c ". $ENV_FILE; echo \$HOST")"
say "Health check"
ok=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
  if curl -fsS "http://$HOST_ACTUAL:$PORT_ACTUAL/healthz" >/dev/null 2>&1; then ok=1; break; fi
  sleep 1
done
if [ -z "$ok" ]; then
  $SUDO journalctl -u "$SERVICE" -n 30 --no-pager || true
  if [ -n "$PREVIOUS" ] && [ -d "$PREVIOUS" ]; then
    say "New release is unhealthy: rolling back to $(basename "$PREVIOUS")"
    $SUDO ln -sfn "$PREVIOUS" "$APP_DIR/current"
    $SUDO systemctl restart "$SERVICE"
    $SUDO rm -rf "$RELEASE"
    die "Deploy failed; the previous version is running again."
  fi
  die "Service did not come up."
fi
# keep the 3 newest releases
$SUDO sh -c "ls -1dt '$APP_DIR'/releases/*/ 2>/dev/null | tail -n +4 | xargs -r rm -rf"
echo "Game server is running on http://$HOST_ACTUAL:$PORT_ACTUAL"

# --- Caddy (same layout as the learning-platform: one site file per app, imported by the main Caddyfile)
CADDY_SITE="/etc/caddy/$SERVICE.caddy"
CADDYFILE="/etc/caddy/Caddyfile"
command -v caddy >/dev/null || die "Caddy not found. Install it first (or add Caddyfile.snippet to your proxy by hand)."
say "Configuring Caddy for $DOMAIN"
sed "s/play.polinderit.nl/$DOMAIN/; s/127.0.0.1:3000/$HOST_ACTUAL:$PORT_ACTUAL/" "$SRC/Caddyfile.snippet" | $SUDO tee "$CADDY_SITE" >/dev/null
if [ ! -f "$CADDYFILE" ]; then
  printf '# Sites are kept in separate files.\nimport %s\n' "$CADDY_SITE" | $SUDO tee "$CADDYFILE" >/dev/null
elif ! $SUDO grep -qF "import $CADDY_SITE" "$CADDYFILE"; then
  printf '\nimport %s\n' "$CADDY_SITE" | $SUDO tee -a "$CADDYFILE" >/dev/null
  echo "Added the site to your existing $CADDYFILE"
fi
$SUDO caddy validate --config "$CADDYFILE" --adapter caddyfile >/dev/null 2>&1 \
  || die "Caddy rejected the configuration; run: caddy validate --config $CADDYFILE"
$SUDO systemctl reload-or-restart caddy
echo "Caddy serves https://$DOMAIN"

# --- backups: the server writes a consistent copy of accounts.db every 24 h to /var/lib/callofjemoeder/backups (newest 14 kept).
# Remove the cron job of the old JSON-file setup, if present.
$SUDO rm -f /etc/cron.d/callofjemoeder-backup /usr/local/bin/callofjemoeder-backup

say "Done. Make sure DNS has an A record: $DOMAIN -> this server's IP"
echo "Play at: https://$DOMAIN     Logs: sudo journalctl -u $SERVICE -f"
