#!/bin/sh
# Runs inside the "backup" container: one database copy per day, kept 30 days.
while true; do
  pg_dump -h db -U erp -Fc erp > "/backups/erp-$(date +%F).dump"
  find /backups -name 'erp-*.dump' -mtime +30 -delete
  sleep 86400
done
