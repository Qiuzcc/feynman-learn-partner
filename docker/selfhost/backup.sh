#!/bin/sh
. ./docker/selfhost/database.sh
[ ! -e "$folder" ] || fail 'Backup path exists'
active=$(dc ps -q web agent migrate)
[ -z "$active" ] || fail 'First stop web, agent and migrations'
check_db
[ "$(query postgres "SELECT count(*) FROM pg_stat_activity WHERE datname IN ('feynman_app','feynman_observability') AND backend_type='client backend'")" = 0 ] || fail 'First stop database clients'
agent=$(dc ps -a -q agent)
[ -n "$agent" ] || fail 'Expected a stopped source agent'
image=$(docker inspect --format '{{.Image}}' "$agent")
[ "$image" = "$(docker image inspect --format '{{.Id}}' "${project}-agent")" ] || fail 'Source image changed'
stage=$(mktemp -d "$parent/.phase8-XXXXXXXX")
echo "Writing protected staging directory $stage"
for db in feynman_app feynman_observability; do
  pg pg_dump -Fc -U "$db" -d "$db" > "$stage/$db.dump"
  pg pg_restore --list < "$stage/$db.dump" >/dev/null
done
app=$(checksum "$stage/feynman_app.dump")
obs=$(checksum "$stage/feynman_observability.dump")
# Only the stopped container knows the settings of the deployment being backed up.
# Pipe its environment directly to the same image. Never print or persist it.
docker inspect --format '{{json .Config.Env}}' "$agent" |
  docker run --rm -i --network none "$image" node dist/verify-restore.mjs fingerprint "$project" "$app" "$obs" > "$stage/manifest.json"
verify check < "$stage/manifest.json"
mv "$stage" "$folder"
echo 'Offline backup complete'
