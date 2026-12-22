"""本地和 ECS 共用的发布镜像清理规则。仅删除明确的版本标签。"""
import fcntl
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


def clean(current, keep, releases=None):
    images = set(docker('image', 'ls', '--format', '{{.Repository}}:{{.Tag}}').splitlines())
    used = set(docker('ps', '-a', '--format', '{{.Image}}').splitlines())
    tags = set()
    for ref in images:
        repo, _, tag = ref.rpartition(':')
        if repo in ROLES and TAG.fullmatch(tag):
            tags.add(tag)

    # 本次可能是恢复旧版，或本地没有该版本镜像。先为实际存在的当前版本留位。
    remaining = sorted(tags - {current}, reverse=True)
    for tag in remaining[keep - int(current in tags):]:
        refs = [repo + ':' + tag for repo in ROLES]
        if any(ref in used for ref in refs) or not images.issuperset(refs):
            continue
        if releases is not None:
            folder = releases / tag
            if folder.is_symlink() or not folder.is_dir():
                continue
            if {p.name for p in folder.iterdir()} != set(FILES) or any(
                    p.is_symlink() or not p.is_file() for p in folder.iterdir()):
                continue
        docker('image', 'rm', *refs)
        if releases is not None:
            for name in FILES:
                (folder / name).unlink()
            folder.rmdir()
        print('已清理旧发布版本 ' + tag)


if __name__ == '__main__':
    if sys.argv[1:] == ['settings']:
        print(*settings(Path('.env.production.local')))
    else:
        mode, current, count = sys.argv[1:]
        if not TAG.fullmatch(current) or not re.fullmatch('[1-9][0-9]{0,5}', count):
            sys.exit('无效的版本或保留数量')
        if mode == 'remote':
            with open('../.release.lock', 'a') as lock:
                fcntl.flock(lock, fcntl.LOCK_EX)
                clean(current, int(count), Path.cwd())
        elif mode == 'local':
            clean(current, int(count))
        else:
            sys.exit('未知清理位置')
