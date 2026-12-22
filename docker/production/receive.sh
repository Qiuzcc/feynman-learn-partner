#!/usr/bin/env bash
# 由本机通过 SSH 发送给 ECS，在 /opt/feynman/releases 运行。
set -euo pipefail
action=$1 tag=$2
marker=../.current-release
exec 8>../.publish.lock
flock -n 8 || { echo '另一个版本正在发布' >&2; exit 1; }

# 未完成的切换可能已替换部分容器。只有命令成功后才能更新增量基准。
activate() {
  printf '%s\n' "$tag" > ../.pending-release
  bash "$tag/release.sh" "$@" </dev/null
  if [[ -f $tag/.incomplete ]]; then rm "$tag/.incomplete"; fi
  mv ../.pending-release "$marker"
}

if [[ $action == rollback ]]; then
  test -f "$tag/release.sh" && test ! -e "$tag/.incomplete" || { echo "没有可回退的成功发布 $tag" >&2; exit 1; }
  activate rollback
else
  stage=$3 expected=$4 scope=$5
  shift 5
  current=none
  if [[ -e ../.pending-release ]]; then
    current=pending
  elif [[ -f $marker ]]; then
    current=$(cat "$marker")
  fi
  if [[ $action == publish && $current != "$expected" ]]; then
    echo '服务器版本在构建期间已改变，请重新发布' >&2
    exit 1
  fi
  configs=(compose.production.yaml compose.https.yaml release.sh)
  # 只校验本次需要传输的包。旧版归档仍使用单个 images.tar.gz。
  verify=("${configs[@]}" manifest.json "$@")
  if [[ "$*" != images.tar.gz ]]; then configs+=(manifest.json); fi
  (
    cd "$stage"
    for file in "${verify[@]}"; do
      grep -F "  $file" SHA256SUMS
    done | sha256sum -c -
  )
  if [[ -e $tag ]]; then
    for file in "${configs[@]}"; do cmp "$stage/$file" "$tag/$file"; done
  fi
  migrate=no
  for file in "$@"; do
    (cd "$stage" && docker load -i "$file" </dev/null)
    if [[ $file == migrate.tar.gz || $file == images.tar.gz ]]; then migrate=yes; fi
  done
  if [[ ! -e $tag ]]; then
    mkdir -m 700 "$tag"
    touch "$tag/.incomplete"
    for file in "${configs[@]}"; do cp "$stage/$file" "$tag/"; done
  fi
  activate publish "$scope" "$migrate"
fi
