#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../.."
action=${1-auto}
host=${DEPLOY_HOST:-aliyun}
base=/opt/feynman/releases
[[ $host =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*$ ]] || exit 2
usage() {
  echo '用法：pnpm run deploy [auto|web|agent|all|archive 版本|verify 版本|restore 版本|rollback 版本]' >&2
  echo '默认增量发布到 ECS。仅构建本地镜像请使用 pnpm build:docker。' >&2
  exit 2
}
case $action in
  auto|web|agent|all)
    [[ $# -le 1 ]] || usage
    mode=$action
    action=publish
    tag="$(date -u +%Y%m%dT%H%M%SZ)-$(git rev-parse --short HEAD)-$$" ;;
  archive|verify|restore|rollback)
    [[ $# == 2 && $2 =~ ^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{7,64}-[0-9]+$ ]] || usage
    tag=$2
    if [[ $action == rollback ]]; then
      exec ssh "$host" "cd $base && bash -s -- rollback $tag" < docker/production/receive.sh
    fi
    if [[ $action == verify ]]; then exec node docker/production/archive.mjs verify "$tag"; fi ;;
  *) usage ;;
esac

limits=$(python3 -B docker/production/retention.py settings)
read -r archives local_images remote_images <<< "$limits"
baseline=none
case $action in
  archive)
    node docker/production/archive.mjs create "$tag"
    exec node docker/production/archive.mjs prune "$tag" "$archives" ;;
  publish)
    current=$(ssh "$host" "cd $base && if test -e ../.pending-release; then echo pending; elif test -f ../.current-release; then cat ../.current-release; fi")
    if [[ $current == pending ]]; then
      echo '检测到未完成的发布，请检查 ECS 上的 .pending-release、容器状态和迁移日志。' >&2
      [[ $mode == all ]] || exit 1
      baseline=pending
    elif [[ -n $current ]]; then
      [[ $current =~ ^[0-9]{8}T[0-9]{6}Z-[0-9a-f]{7,64}-[0-9]+$ ]] || {
        echo '服务器版本号无效，请检查 ECS 上的 .current-release。' >&2
        exit 1
      }
      baseline=$current
    fi
    transfer=$(node docker/production/archive.mjs publish "$tag" "$mode" "$current")
    if [[ -z $transfer ]]; then echo '构建输入未变化，跳过发布'; exit 0; fi ;;
  restore)
    transfer=$(node docker/production/archive.mjs restore "$tag") ;;
esac

read -ra parts <<< "$transfer"
upload=("${parts[@]:1}" compose.production.yaml compose.https.yaml release.sh manifest.json SHA256SUMS)
stage="$base/.upload-$tag-$$-$RANDOM"
echo "上传版本 $tag 至 $host ($transfer)"
ssh "$host" "test -s /opt/feynman/.env.production && mkdir -m 700 $stage"
trap 'ssh "$host" "rm -f $stage/{images.tar.gz,agent.tar.gz,migrate.tar.gz,web.tar.gz,compose.production.yaml,compose.https.yaml,release.sh,manifest.json,SHA256SUMS}; rmdir $stage" || true' EXIT
(
  cd "artifacts/releases/$tag"
  scp "${upload[@]}" "$host:$stage/"
)
ssh "$host" "cd $base && bash -s -- $action $tag $stage $baseline $transfer" < docker/production/receive.sh

warn() { echo "应用已发布，$1清理未完成，请检查上方错误" >&2; }
ssh "$host" "cd $base && python3 - remote $tag $remote_images" < docker/production/retention.py || warn 服务器
python3 -B docker/production/retention.py local "$tag" "$local_images" || warn 本地镜像
node docker/production/archive.mjs prune "$tag" "$archives" || warn 本地归档
