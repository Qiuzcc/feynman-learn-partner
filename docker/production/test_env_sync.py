import fcntl
import os
from pathlib import Path
import stat
import subprocess
import tempfile
import unittest
from unittest.mock import patch


class EnvSyncTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.target = self.root / '.env.production'
        self.original = (b'RDS_APP_URL=db\r\nRDS_OBS_URL=obs\r\nBACKEND_SECRET=private-token\r\n'
                         b'BACKEND_ENCRYPTION_KEY=abc==\r\n# custom\r\nEXTRA="a=b # $x"\r\n'
                         b'export RUM_WEB_ENABLED = true\r\nARMS_WORKSPACE=')
        self.target.write_bytes(self.original)
        self.target.chmod(0o600)
        ssh = self.root / 'ssh'
        ssh.write_text("""#!/bin/sh
set -eu
test "$1" = mock-ecs
cd "$FAKE_ROOT"
command=${2#cd /opt/feynman && }
test "$command" != "$2"
exec sh -c "$command"
""")
        ssh.chmod(0o700)

    def run_cli(self, mode, code):
        env = dict(os.environ, DEPLOY_HOST='mock-ecs', FAKE_ROOT=str(self.root),
                   PATH=str(self.root) + os.pathsep + os.environ['PATH'])
        result = subprocess.run(['pnpm', '--silent', 'production:' + mode],
                                cwd=str(Path(__file__).resolve().parents[2]), env=env,
                                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                universal_newlines=True, timeout=20)
        self.assertNotIn('private-token', result.stdout)
        self.assertEqual(result.returncode, code, result.stdout)
        return result.stdout

    def test_roundtrip(self):
        before = list(self.root.iterdir())
        report = self.run_cli('check', 1)
        self.assertIn('RUM_WEB_ENDPOINT', report)
        self.assertNotIn('ARMS_WORKSPACE', report)
        self.assertNotIn('RUM_WEB_ENABLED', report)
        self.assertEqual(list(self.root.iterdir()), before)
        self.assertEqual(self.target.read_bytes(), self.original)
        report = self.run_cli('sync', 0)
        backup, = self.root.glob('.env.production.bak.*')
        self.assertIn(backup.name, report)
        self.assertEqual(backup.read_bytes(), self.original)
        for path in (backup, self.target):
            self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
        data = self.target.read_bytes()
        self.assertTrue(data.startswith(self.original + b'\n'))
        self.assertIn(b'\nTELEMETRY_ENABLED=false\n', data)
        self.assertIn(b'\nRUM_WEB_ENDPOINT=\n', data)
        self.assertRegex(data, rb'\n# [^\n]+\nRUM_SESSION_PERCENT=100\n')
        self.assertEqual(data.count(b'ARMS_WORKSPACE='), 1)
        inode = self.target.stat().st_ino
        self.run_cli('check', 0)
        self.run_cli('sync', 0)
        self.assertEqual(inode, self.target.stat().st_ino)
        self.assertEqual(list(self.root.glob('.env.production.bak.*')), [backup])

    def test_refuse_invalid(self):
        for data in (self.original.replace(b'BACKEND_SECRET=', b'OTHER='),
                     self.original + b'\nEXTRA=double', self.original + b"\nBAD='unterminated",
                     self.original + b'\nprivate-token'):
            self.target.write_bytes(data)
            self.run_cli('sync', 2)
            self.assertEqual(self.target.read_bytes(), data)
        self.assertFalse(list(self.root.glob('.env.production.bak.*')))

    def test_file_and_lock(self):
        with (self.root / '.release.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.run_cli('sync', 2)
        self.target.chmod(0o644)
        self.run_cli('sync', 2)
        self.target.chmod(0o600)
        other = self.root / 'other'
        self.target.rename(other)
        self.run_cli('check', 2)
        self.target.symlink_to(other)
        self.run_cli('sync', 2)
        self.assertEqual(other.read_bytes(), self.original)
        self.assertTrue(self.target.is_symlink())

    def test_transport_errors(self):
        ssh = self.root / 'ssh'
        # 模拟模板只收到第一个完整字段。
        ssh.write_text(ssh.read_text().replace('exec sh -c', 'head -n 7 | sh -c'))
        self.run_cli('sync', 2)
        self.assertEqual(self.target.read_bytes(), self.original)
        ssh.write_text('#!/bin/sh\nexit 1\n')
        self.run_cli('check', 2)

    def test_backup_failure(self):
        import env_sync
        with patch.object(env_sync, 'backup', side_effect=OSError), self.assertRaises(OSError):
            env_sync.run(self.root, 'sync', (Path(__file__).with_name('.env.example')).read_text())
        self.assertEqual(self.target.read_bytes(), self.original)
