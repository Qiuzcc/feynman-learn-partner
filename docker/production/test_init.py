import base64
import os
import shlex
from pathlib import Path
import stat
import tempfile
import unittest
from unittest.mock import patch
from urllib.parse import unquote, urlsplit

import init


class InitTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.target = self.root / '.env.production'
        self.template = Path(__file__).with_name('.env.example').read_text()
        self.host = 'postgres.internal'

    def generate(self, results=('t', 't')):
        with patch('builtins.input', side_effect=['learn.example.org', self.host, '']) as inputs, \
                patch('getpass.getpass', side_effect=['p@ss#%$?', 'a:b/c+']), \
                patch('subprocess.run') as run:
            run.side_effect = [init.subprocess.CompletedProcess([], 0, stdout=v) for v in results]
            init.initialize(self.root, self.template)
            self.assertEqual([c[0][0] for c in inputs.call_args_list],
                             ['应用域名 []: ', 'RDS 内网地址 []: ', 'RDS 端口 [5432]: '])
            return run.call_args_list

    def test_create(self):
        calls = self.generate()
        self.assertEqual(len(calls), 2)
        self.assertEqual(stat.S_IMODE(self.target.stat().st_mode), 0o600)
        values = dict(line.split('=', 1) for line in self.target.read_text().splitlines()
                      if line and not line.startswith('#'))
        for i, (key, user, password) in enumerate([
                ('RDS_APP_URL', 'feynman_app', 'p@ss#%$?'),
                ('RDS_OBS_URL', 'feynman_observability', 'a:b/c+')]):
            url = urlsplit(values[key])
            self.assertEqual((url.hostname, url.port), ('postgres.internal', 5432))
            self.assertEqual((url.username, url.path, unquote(url.password)), (user, '/' + user, password))
            args, kwargs = calls[i]
            self.assertNotIn(password, str(args))
            self.assertEqual(kwargs['env']['PGPASSWORD'], password)
        self.assertEqual(len(bytes.fromhex(values['BACKEND_SECRET'])), 32)
        self.assertEqual(len(base64.b64decode(values['BACKEND_ENCRYPTION_KEY'], validate=True)), 32)
        self.assertEqual(values['BACKEND_REGISTRATION_OPEN'], 'true')
        self.assertEqual(values['BACKEND_PUBLIC_MODEL_API_KEY'], '')
        self.assertEqual(values['BACKEND_PUBLIC_SEARCH_API_KEY'], '')
        self.assertEqual(values['BACKEND_PUBLIC_SPEECH_API_KEY'], '')
        self.assertEqual(values['PRODUCTION_HTTPS'], 'false')
        self.assertEqual(values['SELFHOST_DOMAIN'], 'learn.example.org')

    def test_fail_closed(self):
        with self.assertRaises(SystemExit):
            self.generate(('t', 'f'))
        self.assertFalse(self.target.exists())
        self.host = 'bad@host'
        with self.assertRaises(SystemExit):
            self.generate()
        self.assertFalse(self.target.exists())

    def test_launcher(self):
        script = self.root / 'docker/production/init.py'
        script.parent.mkdir(parents=True)
        script.write_text(Path(init.__file__).read_text())
        template = script.with_name('.env.example')
        template.write_text(self.template)
        (self.root / '.env.production.local').write_text('RDS_HOST=db.example.org\nPASSWORD=local-secret\n')
        with patch.object(init, '__file__', str(script)), patch('sys.argv', ['init.py']), \
                patch('sys.stdin.isatty', return_value=True), patch('os.execlp') as ssh, \
                patch.dict(os.environ, {'DEPLOY_HOST': 'test-host'}):
            init.launch()
            args = ssh.call_args[0]
            self.assertEqual(args[:4], ('ssh', 'ssh', '-t', 'test-host'))
            self.assertNotIn('local-secret', args[4])
            self.assertNotIn('db.example.org', args[4])
            self.assertEqual(len(shlex.split(args[4])), 4)
            self.assertEqual(shlex.split(args[4])[3], self.template)
            template.write_text(self.template.replace('RDS_APP_URL=', 'RDS_APP_URL=private'))
            with self.assertRaises(SystemExit):
                init.launch()
            ssh.assert_called_once()

    def test_preserve(self):
        self.generate()
        before = self.target.read_bytes()
        with self.assertRaises(SystemExit):
            self.generate()
        self.assertEqual(self.target.read_bytes(), before)
        self.target.unlink()
        self.target.symlink_to(self.root / 'other')
        with self.assertRaises(SystemExit):
            self.generate()
        self.assertFalse((self.root / 'other').exists())


if __name__ == '__main__':
    unittest.main()
