import os
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import retention


class RetentionTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name)
        self.tags = ['20261222T02243{}Z-abcdef0-321'.format(i) for i in range(6)]
        self.images = [role + ':' + tag for tag in self.tags for role in retention.ROLES]
        self.images += ['unrelated:' + self.tags[0], 'feynman-agent:local-verify']
        for tag in self.tags:
            folder = self.base / tag
            folder.mkdir()
            for name in retention.FILES:
                (folder / name).touch()

    def test_settings(self):
        with patch.dict(os.environ, {}, clear=True):
            self.assertEqual(retention.settings(), [5, 3, 3])
            os.environ.update(DEPLOY_LOCAL_KEEP='2', DEPLOY_LOCAL_IMAGE_KEEP='4')
            os.environ['DEPLOY_REMOTE_KEEP'] = '1'
            self.assertEqual(retention.settings(), [2, 4, 1])
            for bad in ['0', '-1', '1.5', '3;echo', '']:
                os.environ['DEPLOY_REMOTE_KEEP'] = bad
                with self.assertRaises(SystemExit):
                    retention.settings()

    @patch('retention.docker')
    def test_remote(self, docker):
        # 恢复较旧版本时仍要保留当前版本。另一个旧版被其他容器占用。
        active = self.tags[1]
        docker.side_effect = ['\n'.join(self.images), 'feynman-agent:' + self.tags[0], '', '']
        retention.clean(active, 3, self.base)
        self.assertEqual(sorted(p.name for p in self.base.iterdir()), self.tags[:2] + self.tags[4:])
        self.assertEqual({tuple(c[0]) for c in docker.call_args_list[2:]}, {
            ('image','rm', *[r + ':' + tag for r in retention.ROLES])
            for tag in self.tags[2:4]})

    @patch('retention.docker')
    def test_incremental(self, docker):
        old, active = self.tags[0], self.tags[-1]
        shared = ['feynman-agent:' + old, 'feynman-migrate:' + old]
        refs = shared + ['feynman-web:' + active]
        (self.base / active / 'manifest.json').write_text(json.dumps({
            'version': active, 'format': 'feynman-release-v2', 'images': refs}))
        docker.side_effect = ['\n'.join(self.images), 'feynman-agent:' + old] + [''] * 8
        retention.clean(active, 1, self.base)
        self.assertEqual([p.name for p in self.base.iterdir()], [active])
        removed = [arg for call in docker.call_args_list[2:] for arg in call[0][2:]]
        self.assertIn('feynman-web:' + old, removed)
        self.assertTrue(set(removed).isdisjoint(refs))

    @patch('retention.docker')
    def test_local(self, docker):
        docker.side_effect = ['\n'.join(self.images), '', '', '', '']
        # Local image retention must not pick up the developer's release archives.
        with patch('retention.Path', return_value=self.base / 'no-archives'):
            retention.clean(self.tags[-1], 3)
        self.assertEqual(docker.call_count, 5)
        self.assertEqual(len(list(self.base.iterdir())), 6)

    @patch('retention.docker')
    def test_unknown_file_and_failed_removal(self, docker):
        (self.base / self.tags[0] / 'notes').touch()
        docker.side_effect = ['\n'.join(self.images), '', RuntimeError()]
        with self.assertRaises(RuntimeError):
            retention.clean(self.tags[-1], 1, self.base)
        self.assertEqual(len(list(self.base.iterdir())), 6)
        self.assertNotIn('feynman-agent:' + self.tags[0], docker.call_args[0])


if __name__ == '__main__':
    unittest.main()
