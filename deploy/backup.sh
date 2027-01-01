#!/bin/sh
# One database backup a day in /backups. Files older than 14 days are deleted,
# but only after a new backup has worked.
set -eu
umask 077
backup() {
  file="/backups/cardtracker-$(date -u +%Y%m%d-%H%M%S).dump"
  if pg_dump -Fc -f "$file.part"; then
    mv "$file.part" "$file"
    find /backups -name 'cardtracker-*.dump' -mtime +14 -delete
    echo "Saved $file"
  else
    rm -f "$file.part"
    echo "BACKUP FAILED" >&2
    return 1
  fi
}
if [ "${1:-}" = "now" ]; then
  backup
  exit
fi
while true; do
  if backup; then sleep 86400; else sleep 900; fi
done
