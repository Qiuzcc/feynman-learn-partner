#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
action=${1:-build}
host=${DEPLOY_HOST:-aliyun}
base=/opt/feynman/releases
[[ $host =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]] || exit 2
case $action in
  build) tag=local-verify ;;
  publish) tag="$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short HEAD)-$$" ;;
  rollback)
    [[ ${2:-} =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}$ ]] || exit 2
    exec ssh "$host" "bash $base/$2/release.sh rollback"
    ;;
  *) echo '用法：pnpm run deploy [build|publish|rollback 版本]' >&2; exit 2 ;;
esac

build() {
  docker buildx build --load --platform linux/amd64 -t "feynman-$1:$tag" \
    -f "docker/selfhost/$2.Dockerfile" "${@:3}" .
}
build agent agent --target runtime
build migrate agent --target migrate
build web web
[[ $action == publish ]] || exit 0

dir="$base/$tag"
echo "上传版本 $tag 至 $host"
ssh "$host" "test -s /opt/feynman/.env.production && mkdir -m 700 $dir"
scp compose.production.yaml compose.https.yaml docker/production/release.sh "$host:$dir/"
docker save "feynman-agent:$tag" "feynman-migrate:$tag" "feynman-web:$tag" |
  gzip -1 | ssh "$host" 'docker load'
ssh "$host" "bash $dir/release.sh publish"
