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
  archive|verify|restore)
    tag=${2:-}
    [[ $# == 2 ]] || exit 2
    ;;
  rollback)
    [[ ${2:-} =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}$ ]] || exit 2
    exec ssh "$host" "bash $base/$2/release.sh rollback"
    ;;
  *) echo '用法：pnpm run deploy [build|publish|archive 版本|verify 版本|restore 版本|rollback 版本]' >&2; exit 2 ;;
esac

if [[ $action != build && $action != verify ]]; then
  limits=$(python3 -B docker/production/retention.py settings)
  read -r archives local_images remote_images <<< "$limits"
fi

build() {
  docker buildx build --load --platform linux/amd64 -t "feynman-$1:$tag" \
    -f "docker/selfhost/$2.Dockerfile" "${@:3}" .
}
if [[ $action == build || $action == publish ]]; then
  build agent agent --target runtime
  build migrate agent --target migrate
  build web web
  [[ $action == publish ]] || exit 0
fi

if [[ $action == publish || $action == archive ]]; then
  node docker/production/archive.mjs create "$tag"
else
  node docker/production/archive.mjs verify "$tag"
fi
if [[ $action == archive ]]; then
  exec node docker/production/archive.mjs prune "$tag" "$archives"
fi
[[ $action == publish || $action == restore ]] || exit 0

# 仅发送固定清单。每次使用独立临时目录，校验成功后才加载。
repo=$PWD
cd "artifacts/releases/$tag"
stage="$base/.upload-$tag-$$-$RANDOM"
echo "上传版本 $tag 至 $host"
ssh "$host" "test -s /opt/feynman/.env.production && mkdir -m 700 $stage"
trap 'ssh "$host" "rm -f $stage/{images.tar.gz,compose.production.yaml,compose.https.yaml,release.sh,manifest.json,SHA256SUMS}; rmdir $stage" || true' EXIT
scp images.tar.gz compose.production.yaml compose.https.yaml release.sh manifest.json SHA256SUMS "$host:$stage/"
ssh "$host" "set -eu
cd $stage
sha256sum -c SHA256SUMS
dir=$base/$tag
if test -e \$dir; then
  for file in compose.production.yaml compose.https.yaml release.sh; do
    cmp \$file \$dir/\$file
  done
fi
docker load -i images.tar.gz
if ! test -e \$dir; then
  mkdir -m 700 \$dir
  cp compose.production.yaml compose.https.yaml release.sh \$dir/
fi
bash \$dir/release.sh publish"

# 只有 release.sh 中的 compose up --wait 成功后才轮换各端资源。
cd "$repo"
warn() { echo "应用已发布，$1清理未完成，请检查上方错误" >&2; }
ssh "$host" "cd $base && python3 - remote $tag $remote_images" < docker/production/retention.py || warn 服务器
python3 -B docker/production/retention.py local "$tag" "$local_images" || warn 本地镜像
node docker/production/archive.mjs prune "$tag" "$archives" || warn 本地归档
