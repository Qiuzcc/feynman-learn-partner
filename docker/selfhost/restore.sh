#!/bin/sh
. ./docker/selfhost/database.sh
containers=$(docker ps -aq --filter "label=com.docker.compose.project=$project")
volumes=$(docker volume ls -q --filter "label=com.docker.compose.project=$project")
[ -z "$containers$volumes" ] || fail 'Refusing existing project'
if docker volume inspect "${project}_pgdata" >/dev/null 2>&1; then fail 'Refusing existing data volume'; fi
for file in manifest.json feynman_app.dump feynman_observability.dump; do
  [ -f "$folder/$file" ] && [ ! -L "$folder/$file" ] || fail 'Backup file missing'
done
app=$(checksum "$folder/feynman_app.dump")
obs=$(checksum "$folder/feynman_observability.dump")
dc build agent >&2
docker compose -p "$project" --env-file "${SELFHOST_ENV_FILE:-.env}" -f docker/selfhost/preflight.yaml run --rm -T --no-deps preflight node dist/verify-restore.mjs preflight "$project" "$app" "$obs" < "$folder/manifest.json"
dc up -d --wait postgres
check_db
for db in feynman_app feynman_observability; do
  [ "$(query "$db" "SELECT count(*) FROM pg_namespace WHERE nspname NOT LIKE 'pg_%' AND nspname NOT IN ('public','information_schema')")" = 0 ] || fail 'Refusing nonempty database'
  [ "$(query "$db" "SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace")" = 0 ] || fail 'Refusing nonempty public schema'
done
for db in feynman_app feynman_observability; do
  pg pg_restore --exit-on-error --single-transaction --no-owner --no-acl -U "$db" -d "$db" < "$folder/$db.dump"
done
check_db
verify check < "$folder/manifest.json"
pg psql -X -v ON_ERROR_STOP=1 -U feynman_app -d feynman_app -c 'BEGIN; DELETE FROM auth.session; DELETE FROM auth.verification; COMMIT;'
echo 'Restore verified. Only PostgreSQL is running. Start the restored project explicitly.'
