"""通过 SSH 检查或增量补齐生产配置。只向 ECS 发送代码和公开模板。"""
import os
from pathlib import Path
import re
import shlex
import stat
import subprocess
import sys
import tempfile
import time


CORE = {'RDS_APP_URL', 'RDS_OBS_URL', 'BACKEND_SECRET', 'BACKEND_ENCRYPTION_KEY'}


def fields(text, template=False):
    """只识别单行赋值，不展开变量、不执行 shell。注释归入紧随其后的字段。"""
    seen = set()
    comments = []
    for number, line in enumerate(text.split('\n'), 1):
        line = line.rstrip('\r')
        if not line.strip() or line.lstrip().startswith('#'):
            comments.append(line)
            continue
        match = re.fullmatch(r'\s*(?:export\s+)?([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.*)', line)
        if not match or match[1] in seen or '\x00' in line or '\r' in line:
            raise ValueError('第 {} 行格式无效或变量重复'.format(number))
        key, value = match.groups()
        if value.startswith(("'", '"')):
            quote = value[0]
            if not re.fullmatch(quote + r'(?:[^\\' + quote + r']|\\.)*' + quote + r'\s*(?:#.*)?', value):
                raise ValueError('第 {} 行不是完整的单行赋值'.format(number))
        if template and (key in CORE or key.endswith(('_API_KEY', '_LICENSE_KEY'))) and value:
            raise ValueError('生产模板中的凭据必须留空')
        seen.add(key)
        yield key, value, '\n'.join(comments + [line])
        comments = []


def save(root, prefix, data):
    with tempfile.NamedTemporaryFile(dir=str(root), prefix=prefix, delete=False) as out:
        try:
            os.fchmod(out.fileno(), 0o600)
            out.write(data)
            out.flush()
            os.fsync(out.fileno())
        except BaseException:
            os.unlink(out.name)
            raise
    return Path(out.name)


def backup(root, data):
    return save(root, time.strftime('.env.production.bak.%Y%m%d%H%M%S.'), data)


def process(root, mode, template):
    target = root / '.env.production'
    fd = os.open(str(target), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, 'rb') as source:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or stat.S_IMODE(info.st_mode) != 0o600:
            raise ValueError('生产配置须为权限 0600 的普通文件')
        original = source.read()
    existing = {key for key, _, _ in fields(original.decode('utf-8'))}
    missing = [entry for entry in fields(template, True) if entry[0] not in existing]
    if not missing:
        print('配置项齐全')
        return 0
    if mode == 'sync':
        if CORE - existing:
            raise ValueError('请先从备份恢复核心配置 ' + ', '.join(sorted(CORE - existing)))
        addition = '\n'.join(block for _, _, block in missing)
        updated = original + (b'' if original.endswith(b'\n') else b'\n') + (addition + '\n').encode('utf-8')
        saved = backup(root, original)
        print('原文件备份', saved.absolute())
        temp = save(root, '.env.production.tmp.', updated)
        try:
            if target.lstat() != info or target.read_bytes() != original:
                raise ValueError('配置已被其他进程修改，请重新检查')
            os.replace(str(temp), str(target))
        finally:
            if temp.exists():
                temp.unlink()
    for key, value, _ in missing:
        hint = '（须从备份恢复）' if key in CORE else '（按需填写）' if not value else ''
        print('缺少' if mode == 'check' else '已添加', key + hint)
    return 1 if mode == 'check' else 0


def run(root, mode, template):
    if mode == 'check':
        return process(root, mode, template)
    import fcntl
    with (root / '.release.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        return process(root, mode, template)


def launch():
    host = os.environ.get('DEPLOY_HOST', 'aliyun')
    if not re.fullmatch('[A-Za-z0-9][A-Za-z0-9._-]*', host):
        raise ValueError('SSH 别名无效')
    script = Path(__file__).resolve()
    template = script.with_name('.env.example').read_text(encoding='utf-8')
    keys = {key for key, _, _ in fields(template, True)}
    if not CORE <= keys:
        raise ValueError('生产模板缺少核心配置项')
    payload = template.encode('utf-8')
    command = 'cd /opt/feynman && python3 -B -c {} {} {}'.format(
        shlex.quote(script.read_text(encoding='utf-8')), sys.argv[1], len(payload))
    result = subprocess.run(['ssh', host, command], input=payload)
    # SSH 或远端 shell 本身也可能返回 1，仅把远端明确的缺项状态映射为 1。
    if result.returncode == 10 and sys.argv[1] == 'check':
        return 1
    return 2 if result.returncode else 0


if __name__ == '__main__':
    try:
        if sys.argv[0] == '-c':
            payload = sys.stdin.buffer.read()
            if len(payload) != int(sys.argv[2]):
                raise ValueError('模板传输不完整，请重新执行')
            status = run(Path.cwd(), sys.argv[1], payload.decode('utf-8'))
            sys.exit(10 if status == 1 else status)
        if len(sys.argv) != 2 or sys.argv[1] not in ('check', 'sync'):
            raise ValueError('请运行 pnpm production:check 或 pnpm production:sync')
        sys.exit(launch())
    except BlockingIOError:
        print('发布或同步正在进行，请稍后重试', file=sys.stderr)
    except (OSError, UnicodeError):
        print('请检查 SSH、部署目录及生产配置文件的权限和编码', file=sys.stderr)
    except ValueError as error:
        print(error, file=sys.stderr)
    sys.exit(2)
