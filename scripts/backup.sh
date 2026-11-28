#!/usr/bin/env bash
# Daily backup of player accounts. Install with:  sudo ./scripts/backup.sh --install
# Keeps the last 14 copies in /var/backups/callofjemoeder.
set -euo pipefail
SRC=/var/lib/callofjemoeder/accounts.json
DEST=/var/backups/callofjemoeder

if [ "${1:-}" = "--install" ]; then
  install -m 755 "$0" /usr/local/bin/callofjemoeder-backup
  echo '17 4 * * * root /usr/local/bin/callofjemoeder-backup' > /etc/cron.d/callofjemoeder-backup
  echo "Installed: daily at 04:17, copies in $DEST"
  exit 0
fi

[ -f "$SRC" ] || { echo "no accounts file yet"; exit 0; }
mkdir -p "$DEST"
chmod 700 "$DEST"
cp "$SRC" "$DEST/accounts-$(date +%Y%m%d-%H%M%S).json"
ls -1t "$DEST"/accounts-*.json | tail -n +15 | xargs -r rm -f
