"""通过 SSH 在目标机交互创建生产配置。仅依赖 Python 3.6+ 标准库。"""
import base64
import getpass
import json
import os
from pathlib import Path
import re
import secrets
import shlex
import subprocess
import sys
import tempfile
from urllib.parse import quote
import warnings


def prompt(label, default):
    return input('{} [{}]: '.format(label, default)).strip() or default


def database_url(host, port, name):
    password = getpass.getpass(name + ' 密码: ')
    if not password:
        sys.exit('密码不能为空')
    # 不继承其他 libpq 连接设置，不将密码放入参数或打印数据库错误详情。
    result = subprocess.run(
        ['psql', '-X', '-w', '-Atq', '-h', host, '-p', port, '-U', name,
         '-d', name, '-c', "SELECT has_database_privilege(current_database(), 'CREATE')"],
        env={'PATH': os.environ['PATH'], 'PGPASSWORD': password, 'PGCONNECT_TIMEOUT': '8'},
        stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, universal_newlines=True,
        timeout=15)
    if result.returncode or result.stdout.strip() != 't':
        sys.exit(name + ' 登录或 CREATE 权限验证失败，未写入文件')
    print(name + ' 连接与建 Schema 权限验证通过')
    return 'postgresql://{}:{}@{}:{}/{}'.format(name, quote(password, safe=''), host, port, name)


def initialize(root, template, defaults):
    os.umask(0o077)
    target = root / '.env.production'
    if os.path.lexists(target):
        sys.exit('生产配置已存在，保留原文件和密钥。请在服务器上检查配置。')
    domain = prompt('应用域名', defaults.get('SELFHOST_DOMAIN', ''))
    host = prompt('RDS 内网地址', defaults.get('RDS_HOST', ''))
    port = prompt('RDS 端口', defaults.get('RDS_PORT', '5432'))
    for value in (host, domain):
        if len(value) > 253 or '.' not in value or not all(
                re.fullmatch(r'[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?', part)
                for part in value.split('.')):
            sys.exit('请填写有效主机名，不含协议、路径或端口')
    if not re.fullmatch('[0-9]{1,5}', port) or not 1 <= int(port) <= 65535:
        sys.exit('RDS 端口无效')
    warnings.simplefilter('error', getpass.GetPassWarning)
    values = {
        'SELFHOST_DOMAIN': domain,
        'RDS_APP_URL': database_url(host, port, 'feynman_app'),
        'RDS_OBS_URL': database_url(host, port, 'feynman_observability'),
        'BACKEND_SECRET': secrets.token_hex(32),
        'BACKEND_ENCRYPTION_KEY': base64.b64encode(secrets.token_bytes(32)).decode('ascii'),
    }
    for key, value in values.items():
        template, count = re.subn('^' + key + '=$', key + '=' + value, template, flags=re.M)
        if count != 1:
            sys.exit('生产模板字段缺失或重复: ' + key)
    (root / 'releases').mkdir(parents=True, exist_ok=True)
    # 同目录硬链接原子发布，若其他进程已创建目标则失败，不替换已有文件。
    with tempfile.NamedTemporaryFile(mode='w', dir=str(root), encoding='utf-8') as temp:
        temp.write(template)
        temp.flush()
        os.fsync(temp.fileno())
        os.link(temp.name, target)
    print('已创建 {} (0600)，请加密备份。尚未发布。'.format(target))


def launch():
    if len(sys.argv) != 1 or not sys.stdin.isatty():
        sys.exit('请在交互式终端运行 pnpm production:init，无需传递密码参数')
    host = os.environ.get('DEPLOY_HOST', 'aliyun')
    if not re.fullmatch('[A-Za-z0-9][A-Za-z0-9._-]*', host):
        sys.exit('SSH 别名无效')
    script = Path(__file__).resolve()
    defaults = {}
    local = script.parents[2] / '.env.production.local'
    if local.is_file():
        for line in local.read_text().splitlines():
            key, _, value = line.partition('=')
            if key in ('RDS_HOST', 'RDS_PORT', 'SELFHOST_DOMAIN'):
                defaults[key] = value.strip()
    template = script.with_name('.env.example').read_text()
    for key in ('RDS_APP_URL', 'RDS_OBS_URL', 'BACKEND_SECRET', 'BACKEND_ENCRYPTION_KEY',
                'BACKEND_PUBLIC_MODEL_API_KEY', 'BACKEND_PUBLIC_SEARCH_API_KEY',
                'BACKEND_PUBLIC_SPEECH_API_KEY'):
        if re.findall(r'^\s*' + key + r'[ \t]*=(.*)$', template, re.M) != ['']:
            sys.exit('请保持生产模板中的凭据字段为空')
    print('连接 {}，请核对目标地址后输入两个普通账号密码。'.format(host), flush=True)
    # SSH 分配终端；脚本和空模板通过命令传递，标准输入专用于交互。
    command = 'python3 -c {} {} {}'.format(
        shlex.quote(script.read_text()), shlex.quote(template), shlex.quote(json.dumps(defaults)))
    os.execlp('ssh', 'ssh', '-t', host, command)


if __name__ == '__main__':
    try:
        if sys.argv[0] == '-c':
            initialize(Path('/opt/feynman'), sys.argv[1], json.loads(sys.argv[2]))
        else:
            launch()
    except (KeyboardInterrupt, EOFError, getpass.GetPassWarning):
        sys.exit('交互取消或无法隐藏输入，初始化已停止')
    except subprocess.TimeoutExpired:
        sys.exit('数据库验证超时，未写入配置')
    except OSError as error:
        sys.exit('请检查 SSH、psql 和部署目录权限: ' + str(error))
