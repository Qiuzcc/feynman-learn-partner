#!/bin/sh
. ./docker/selfhost/database.sh
[ ! -e "$folder" ] || fail 'Backup path exists'
active=$(dc ps -q web agent migrate)
[ -z "$active" ] || fail 'First stop web, agent and migrations'
check_db
[ "$(query postgres "SELECT count(*) FROM pg_stat_activity WHERE datname IN ('feynman_app','feynman_observability') AND backend_type='client backend'")" = 0 ] || fail 'First stop database clients'
agent=$(dc ps -a -q agent)
[ -n "$agent" ] || fail 'Expected a stopped source agent'
[ "$(docker inspect --format '{{.Image}}' "$agent")" = "$(docker image inspect --format '{{.Id}}' "${project}-agent")" ] || fail 'Source image changed'
stage=$(mktemp -d "$parent/.phase8-XXXXXXXX")
echo "Writing protected staging directory $stage"
for db in feynman_app feynman_observability; do
  pg pg_dump -Fc -U "$db" -d "$db" > "$stage/$db.dump"
  pg pg_restore --list < "$stage/$db.dump" >/dev/null
done
app=$(checksum "$stage/feynman_app.dump")
obs=$(checksum "$stage/feynman_observability.dump")
verify fingerprint "$project" "$app" "$obs" > "$stage/manifest.json"
verify check < "$stage/manifest.json"
mv "$stage" "$folder"
echo 'Offline backup complete'
