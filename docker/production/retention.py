"""本地和 ECS 共用的发布镜像清理规则。仅删除明确的版本标签。"""
import fcntl
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROLES = ('feynman-agent', 'feynman-migrate', 'feynman-web')
FILES = ('compose.production.yaml', 'compose.https.yaml', 'release.sh')
TAG = re.compile(r'[0-9]{8}T[0-9]{6}Z-[0-9a-f]{7,64}-[0-9]+')
DEFAULTS = (('DEPLOY_LOCAL_KEEP', '5'), ('DEPLOY_LOCAL_IMAGE_KEEP', '3'),
            ('DEPLOY_REMOTE_KEEP', '3'))


def settings(path):
    values = dict(DEFAULTS)
    if path.is_file():
        for line in path.read_text().splitlines():
            name, _, value = line.partition('=')
            if name.strip() in values:
                values[name.strip()] = value.strip()
    result = []
    for name, _ in DEFAULTS:
        value = os.getenv(name, values[name])
        if not re.fullmatch('[1-9][0-9]{0,5}', value):
            sys.exit(name + ' 必须是 1 到 999999 之间的整数')
        result.append(int(value))
    return result


def docker(*args):
    return subprocess.check_output(['docker', *args], universal_newlines=True)


def references(folder):
    """旧版每个目录自带三个同名标签，新版以清单中固定的引用为准。"""
    manifest = folder / 'manifest.json'
    if not manifest.exists():
        return [repo + ':' + folder.name for repo in ROLES]
    if manifest.is_symlink() or not manifest.is_file():
        sys.exit('清单路径无效，停止清理')
    data = json.loads(manifest.read_text())
    refs = data['images']
    if (data['version'] != folder.name or data['format'] not in
            ('feynman-release-v1', 'feynman-release-v2') or len(refs) != len(ROLES)
            or any(not ref.startswith(repo + ':') or not TAG.fullmatch(ref[len(repo)+1:])
                   for repo, ref in zip(ROLES, refs))):
        sys.exit('清单格式无效，停止清理')
    return refs


def clean(current, keep, releases=None):
    images = set(docker('image', 'ls', '--format', '{{.Repository}}:{{.Tag}}').splitlines())
    used = set(docker('ps', '-a', '--format', '{{.Image}}').splitlines())
    root = releases if releases is not None else Path('artifacts/releases')
    groups, protected, incomplete = {}, set(), set()
    if root.is_dir():
        for folder in root.iterdir():
            if not TAG.fullmatch(folder.name) or folder.is_symlink() or not folder.is_dir():
                continue
            groups[folder.name] = references(folder)
            if releases is not None:
                names = {p.name for p in folder.iterdir()}
                if '.incomplete' in names:
                    incomplete.add(folder.name)
                    names.remove('.incomplete')
                if (names not in (set(FILES), set(FILES) | {'manifest.json'}) or
                        any(p.is_symlink() or not p.is_file() for p in folder.iterdir())):
                    protected.add(folder.name)

    if releases is None:
        # 本地镜像可比本地归档保留更久，也可只构建了单个服务。
        for repo in ROLES:
            for ref in images:
                tag = ref.partition(':')[2]
                if ref.startswith(repo + ':') and TAG.fullmatch(tag) and not (root / tag).exists():
                    groups.setdefault(tag, []).append(ref)

    retained = {current} | set(sorted(groups.keys() - {current} - incomplete, reverse=True)[:keep-1])
    retained.update(protected)
    # 先求所有保留版本引用的并集。清掉旧目录也不能删除仍被新版复用的镜像。
    pinned = {ref for tag in retained for ref in groups.get(tag, [])}
    for tag, refs in groups.items():
        if (used - pinned).intersection(refs):
            retained.add(tag)
    pinned.update(ref for tag in retained for ref in groups.get(tag, []))
    for tag in sorted(groups.keys() - retained):
        stale = [ref for ref in groups[tag] if ref in images and ref not in pinned and ref not in used]
        if stale:
            docker('image', 'rm', *stale)
            images.difference_update(stale)
        if releases is not None:
            folder = releases / tag
            for name in (*FILES, 'manifest.json', '.incomplete'):
                if (folder / name).exists():
                    (folder / name).unlink()
            folder.rmdir()
        if stale or releases is not None:
            print('已清理旧发布版本 ' + tag)


if __name__ == '__main__':
    if sys.argv[1:] == ['settings']:
        print(*settings(Path('.env.production.local')))
    else:
        mode, current, count = sys.argv[1:]
        if not TAG.fullmatch(current) or not re.fullmatch('[1-9][0-9]{0,5}', count):
            sys.exit('无效的版本或保留数量')
        if mode == 'remote':
            with open('../.publish.lock', 'a') as publishing, open('../.release.lock', 'a') as lock:
                fcntl.flock(publishing, fcntl.LOCK_EX)
                if Path('../.current-release').read_text().strip() != current:
                    sys.exit('当前版本已更新，跳过本次清理')
                fcntl.flock(lock, fcntl.LOCK_EX)
                clean(current, int(count), Path.cwd())
        elif mode == 'local':
            clean(current, int(count))
        else:
            sys.exit('未知清理位置')
