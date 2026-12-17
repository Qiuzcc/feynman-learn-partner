#!/bin/sh
set -eu
case "$SITE_ADDRESS" in
  http://127.0.0.1:8080) ;;
  https://*)
    host=${SITE_ADDRESS#https://}
    case "$host" in *[!a-zA-Z0-9.-]*|'') exit 1;; esac
    [ "${#host}" -le 253 ] && echo "$host" | grep -Eq '^([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$' || exit 1 ;;
  *) exit 1 ;;
esac
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
