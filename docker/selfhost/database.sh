# Shared by backup.sh and restore.sh. Never inherit an unrelated Compose file.
set -eu
umask 077
fail() { echo "$1" >&2; exit 1; }
[ "$#" = 2 ] || fail 'Expected PROJECT and absolute backup directory'
project=$1
folder=$2
case "$project" in ''|[-_]*|*[!a-z0-9_-]*|feynman-learn-partner|feynman-learn-partner-test) fail 'Invalid self-host project';; esac
case "$folder" in /*) ;; *) fail 'Expected absolute path';; esac
[ -f docker/selfhost/database.sh ] || fail 'Run from deployment root'
parent=$(cd "$(dirname "$folder")" && pwd -P)
case "$parent/" in "$(pwd -P)/"*) fail 'Keep backups outside the repository';; esac
[ ! -L "$folder" ] || fail 'Unexpected symbolic link'
. ./docker/selfhost/environment.sh
env_file=${SELFHOST_ENV_FILE:-.env.selfhost}
prepare_selfhost_env "$env_file"
dc_file() {
  compose_file=$1
  shift
  docker compose -p "$project" --env-file "$env_file" -f "$compose_file" "$@"
}
dc() { dc_file compose.yaml "$@"; }
pg() { dc exec -T postgres "$@"; }
query() { pg psql -XAtq -v ON_ERROR_STOP=1 -U postgres -d "$1" -c "$2"; }
verify() { dc run --no-deps --rm -T agent node dist/verify-restore.mjs "$@"; }
checksum() {
  if command -v sha256sum >/dev/null; then sum=$(sha256sum < "$1"); else sum=$(shasum -a 256 < "$1"); fi
  printf '%s\n' "${sum%% *}"
}
check_db() {
  id=$(dc ps -q postgres)
  [ -n "$id" ] || fail 'Postgres must be running'
  mount=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' "$id")
  [ "$mount" = "${project}_pgdata" ] || fail 'Unexpected data volume'
  [ "$(docker volume inspect --format '{{index .Labels "com.docker.compose.project"}}' "$mount")" = "$project" ] || fail 'Unexpected data project'
  [ "$(query postgres "SELECT current_setting('server_version_num')::int / 10000")" = 17 ] || fail 'Expected PostgreSQL 17'
  for db in feynman_app feynman_observability; do
    [ "$(query postgres "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname='$db'")" = "$db" ] || fail 'Incorrect owner'
  done
  [ "$(query postgres "SELECT has_database_privilege('feynman_app','feynman_observability','CONNECT') OR has_database_privilege('feynman_observability','feynman_app','CONNECT')")" = f ] || fail 'Unexpected cross-database access'
}
