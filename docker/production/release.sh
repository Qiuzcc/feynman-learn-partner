#!/usr/bin/env bash
# 在 ECS 的 releases/<版本> 目录执行。所有版本共享一份配置和 Caddy 卷。
set -euo pipefail
cd "$(dirname "$0")"
root=$(cd ../.. && pwd)
tag=${PWD##*/}
config="$root/.env.production"
[[ $tag =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]{0,100}$ ]]
[[ -f $config && ! -L $config && -n $(find "$config" -prune -type f -perm 0600 -print) ]] || {
  echo '请先在服务器准备权限为 0600 的 .env.production' >&2
  exit 1
}
exec 9>"$root/.release.lock"
flock -n 9 || { echo '另一个发布正在运行' >&2; exit 1; }
files=(-f compose.production.yaml)
case "$(grep '^PRODUCTION_HTTPS=' "$config")" in
  PRODUCTION_HTTPS=true) files+=(-f compose.https.yaml) ;;
  PRODUCTION_HTTPS=false) ;;
  *) echo '请明确设置 PRODUCTION_HTTPS=true 或 false' >&2; exit 1 ;;
esac
compose() {
  env -i HOME="$HOME" PATH="$PATH" RELEASE_TAG="$tag" docker compose \
    --env-file "$config" -p feynman-production "${files[@]}" "$@"
}
compose config -q
case ${1:-} in
  publish) compose run --rm --no-deps migrate ;;
  rollback|apply) ;; # 回退应用前由操作者确认数据库结构仍兼容
  *) exit 2 ;;
esac
compose up -d --no-build --wait --wait-timeout 120 agent web
printf '当前应用版本 %s\n' "$tag"
