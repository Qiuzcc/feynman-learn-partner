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
# Never reuse a previous container start's public endpoint.
RUM_CONFIG_DIR=/nonexistent
if dir=$(mktemp -d); then
  RUM_CONFIG_DIR=$dir
  if ! jq -n --arg release "$(cat /web-release 2>/dev/null || true)" '
    def percent: if test("^[0-9]+([.][0-9]+)?$") then tonumber else -1 end;
    (env.RUM_SESSION_PERCENT // "100" | percent) as $s |
    (env.RUM_TRACE_PERCENT // "10" | percent) as $t |
    if env.TELEMETRY_ENABLED=="true" and env.RUM_WEB_ENABLED=="true" and
       (env.DEPLOYMENT_MODE=="cloud" or env.DEPLOYMENT_MODE=="selfhost") and
       env.DECLARED_DEPLOYMENT_MODE==env.DEPLOYMENT_MODE and
       ($release|test("^web-[a-f0-9]+$")) and $s>0 and $s<=100 and $t>=0 and $t<=100 and
       ((env.RUM_WEB_ENDPOINT // "")|test("^https://[a-z0-9.-]+[.]log[.]aliyuncs[.]com/rum/web/v2[?]workspace=[A-Za-z0-9._-]+&service_id=[A-Za-z0-9@._-]+$"))
    then {enabled:true,deploymentMode:env.DEPLOYMENT_MODE,endpoint:env.RUM_WEB_ENDPOINT,release:$release,sessionPercent:$s,tracePercent:$t}
    else {enabled:false} end' > "$dir/config.tmp" 2>/dev/null; then
    echo '{"enabled":false}' > "$dir/config.tmp" || true
  fi
  mv "$dir/config.tmp" "$dir/rum-config.json" || true
fi
export RUM_CONFIG_DIR
exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
