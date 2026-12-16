#!/bin/sh
# Runs inside the "backup" container: one database copy per day, kept 30 days.
# Each copy is checked (it must read back) before it replaces the day's file, and every
# result goes in backup-log.jsonl so the app's Backups tab can warn when copies stop or fail.
log() { # kind ok file size message
  msg=$(printf '%s' "$5" | tr -d '"\\' | tr '\n\r' '  ' | cut -c1-300)
  printf '{"at":"%s","kind":"%s","ok":%s,"file":"%s","size":%s,"message":"%s"}\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$2" "$3" "${4:-0}" "$msg" >> /backups/backup-log.jsonl
}
while true; do
  f="erp-$(date +%F).dump"
  if err=$(pg_dump -h db -U erp -Fc -f "/backups/$f.part" erp 2>&1) && err=$(pg_restore --list "/backups/$f.part" 2>&1 >/dev/null); then
    mv "/backups/$f.part" "/backups/$f"
    log nightly true "$f" "$(wc -c < "/backups/$f" | tr -d ' ')" ""
  else
    rm -f "/backups/$f.part"
    log nightly false "" 0 "$err"
  fi
  find /backups -maxdepth 1 -name 'erp-*.dump' -mtime +30 -delete
  sleep 86400
done
