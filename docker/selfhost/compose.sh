#!/bin/sh
set -eu
. ./docker/selfhost/environment.sh
case ${1:-} in
  ''|-*) echo '用法：sh docker/selfhost/compose.sh <子命令> [参数...]' >&2; exit 1 ;;
esac
prepare_selfhost_env .env.selfhost
exec docker compose --env-file .env.selfhost "$@"
