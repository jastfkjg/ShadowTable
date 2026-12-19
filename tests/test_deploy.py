"""Deployment failure boundaries with isolated command stubs, no cloud access."""
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
IMAGE = 'registry.cn-hangzhou.aliyuncs.com/example/shadowtable@sha256:' + 'a' * 64


class DeploymentTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base = Path(self.tmp.name).resolve()
        self.home = self.base / 'server'
        self.release = self.home / 'releases/new'
        self.old = self.home / 'releases/old'
        self.release.mkdir(parents=True)
        self.old.mkdir()
        (self.home / 'current').symlink_to(self.old)
        (self.old / 'compose.yaml').write_text('')
        for name in ['deploy.sh', 'compose.sh', 'validate_config.py', 'validate_image.py', 'prune_images.py']:
            (self.release / name).write_text((ROOT / 'deploy/cloud' / name).read_text().replace('/opt/shadowtable', str(self.home)))
        (self.old / 'compose.sh').write_text((self.release / 'compose.sh').read_text())
        (self.release / 'preflight.sh').write_text('exit 0\n')
        bin_dir = self.base / 'bin'
        bin_dir.mkdir()
        stubs = {
            'docker': '''#!/usr/bin/env python3
import json, os, sys
args = sys.argv[1:]
with open(os.environ['CALLS'], 'a') as f: f.write(json.dumps(args) + '\\n')
mode = os.environ.get('FAIL_MODE', '')
new = any('/new/' in x for x in args)
if args[:2] == ['network', 'inspect']:
    print(json.dumps([{'IPAM': {'Config': [{'Subnet': '172.28.0.0/16'}]}}]))
if 'config' in args and 'json' in args:
    print(json.dumps({'services': {'app': {'environment': {'WEB_ORIGIN': os.environ.get('TEST_ORIGIN', 'https://table.example.com')}}}}))
if 'pull' in args and mode == 'pull': sys.exit(1)
if 'run' in args and 'node' in args and mode == 'permissions': sys.exit(1)
if 'tar' in args:
    print('backup')
    if mode == 'backup': sys.exit(1)
if 'up' in args and new and mode == 'startup': sys.exit(1)
if args[:2] == ['image', 'ls'] and mode == 'cleanup': sys.exit(1)
if args[:2] == ['ps', '--all']: print('app')
''',
            'curl': '''#!/usr/bin/env python3
import os, sys
with open(os.environ['CALLS'] + '.curl', 'a') as f: f.write(' '.join(sys.argv[1:]) + '\\n')
if os.environ.get('FAIL_MODE') == 'public': sys.exit(7)
print('{"ok": true}')
''',
            # GNU readlink -f succeeds when only the final component is missing.
            # Model the Linux deployment host even when tests run on macOS.
            'readlink': '''#!/usr/bin/env python3
from pathlib import Path
import sys
print(Path(sys.argv[-1]).resolve())
''',
            'flock': '#!/bin/sh\nexit 0\n',
            'sleep': '#!/bin/sh\nexit 0\n',
        }
        if sys.platform.startswith("linux"):
            del stubs["readlink"]  # Exercise the real GNU utility in CI.
        for name, code in stubs.items():
            file = bin_dir / name
            file.write_text(code)
            file.chmod(0o755)
        self.env = dict(os.environ, PATH=str(bin_dir) + os.pathsep + os.environ['PATH'], CALLS=str(self.base / 'calls'))

    def run_deploy(self, mode='', image=IMAGE):
        result = subprocess.run(['bash', str(self.release / 'deploy.sh'), image], env=dict(self.env, FAIL_MODE=mode), capture_output=True, text=True)
        log = self.base / 'calls'
        calls = [json.loads(x) for x in log.read_text().splitlines()] if log.exists() else []
        return result, calls

    def test_success_backs_up_before_start_and_promotes(self):
        (self.old / 'image.env').write_text('SHADOWTABLE_IMAGE=' + IMAGE)
        result, calls = self.run_deploy()
        self.assertEqual(result.returncode, 0, result.stderr)
        stop = next(i for i, c in enumerate(calls) if 'stop' in c)
        backup = next(i for i, c in enumerate(calls) if 'tar' in c)
        up = next(i for i, c in enumerate(calls) if 'up' in c)
        self.assertLess(stop, backup)
        self.assertLess(backup, up)
        self.assertEqual((self.home / 'current').resolve(), self.release)
        self.assertEqual((self.home / 'previous').resolve(), self.old)
        self.assertEqual(len(list((self.home / 'backups').glob('*.tgz'))), 1)
        self.assertFalse(any('caddy' in c or 'proxy' in c for c in calls))
        self.assertGreater(next(i for i, c in enumerate(calls) if c[:2] == ['image', 'ls']), up)

    def test_cleanup_failure_never_rolls_back_healthy_release(self):
        (self.old / 'image.env').write_text('SHADOWTABLE_IMAGE=' + IMAGE)
        result, calls = self.run_deploy('cleanup')
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('cleanup incomplete', result.stderr)
        self.assertEqual((self.home / 'current').resolve(), self.release)
        self.assertEqual(sum('stop' in c for c in calls), 1)

    def test_prune_keeps_rollback_three_newest_stopped_tagged_and_foreign(self):
        sys.path.insert(0, str(ROOT / 'deploy/cloud'))
        self.addCleanup(sys.path.pop, 0)
        import prune_images
        ids = ['sha256:' + str(i) * 64 for i in range(10)]
        repo = IMAGE.split('@')[0]
        refs = [repo + '@' + ident for ident in ids]
        (self.old / 'image.env').write_text('SHADOWTABLE_IMAGE=' + refs[0])
        (self.home / 'previous').symlink_to(self.old)
        (self.home / 'current').unlink()
        (self.home / 'current').symlink_to(self.release)
        (self.release / 'image.env').write_text('SHADOWTABLE_IMAGE=' + refs[1])
        for i in range(2, 10):
            directory = self.home / 'releases' / str(i)
            directory.mkdir()
            (directory / 'image.env').write_text('SHADOWTABLE_IMAGE=' + refs[i])

        def stub(*args):
            if args[:2] == ('image', 'ls'):
                self.assertEqual(args[-1], repo)
                return ids
            if args[:2] == ('image', 'inspect'):
                return ['{} 2026-12-0{}T00:00:00Z {} {}'.format(
                    ids[i], i, json.dumps([refs[i]] if i != 5 else ['other@' + ids[i]]),
                    json.dumps(['keep'] if i == 4 else [])) for i in range(10)]
            if args[0] == 'ps':
                self.assertIn('--all', args)
                return ['running', 'stopped']
            if args[:2] == ('container', 'inspect'):
                return [ids[1], ids[3]]
            self.fail(args)

        with patch.object(prune_images, 'docker', stub):
            self.assertEqual(set(prune_images.candidates(self.home)), {ids[2], ids[6]})

    def assert_rollback(self, mode):
        result, calls = self.run_deploy(mode)
        self.assertFalse(any(c[:1] == ['image'] for c in calls))
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual((self.home / 'current').resolve(), self.old)
        self.assertTrue(any('up' in c and any('/old/' in a for a in c) for c in calls))
        self.assertFalse((self.home / 'previous').exists())
        return calls

    def test_backup_failure_restores_old_and_never_starts_candidate(self):
        calls = self.assert_rollback('backup')
        self.assertFalse(any('up' in c and any('/new/' in a for a in c) for c in calls))
        self.assertEqual(list((self.home / 'backups').iterdir()), [])

    def test_start_failure_restores_old(self):
        self.assert_rollback('startup')

    def test_public_failure_restores_old_with_bounded_retries(self):
        self.assert_rollback('public')
        self.assertEqual(len((self.base / 'calls.curl').read_text().splitlines()), 12)

    def test_pull_failure_preserves_running_app(self):
        result, calls = self.run_deploy('pull')
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(any('stop' in c for c in calls))

    def test_unwritable_data_preserves_running_app(self):
        result, calls = self.run_deploy('permissions')
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(any('stop' in c for c in calls))

    def test_bad_origin_preserves_running_app(self):
        self.env['TEST_ORIGIN'] = 'http://table.example.com'
        result, calls = self.run_deploy()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(any('stop' in c for c in calls))

    def test_mutable_image_rejected_before_docker(self):
        result, calls = self.run_deploy(image='example:latest')
        self.assertNotEqual(result.returncode, 0)
        self.assertEqual(calls, [])

    def test_ecr_and_nested_registry_images_are_supported(self):
        result, _ = self.run_deploy(image='123456789012.dkr.ecr.ap-southeast-1.amazonaws.com/apps/shadowtable@sha256:' + 'b' * 64)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_health_check_always_targets_local_gateway(self):
        result, _ = self.run_deploy()
        self.assertEqual(result.returncode, 0, result.stderr)
        curl = (self.base / 'calls.curl').read_text()
        self.assertIn('--resolve table.example.com:443:127.0.0.1', curl)
        self.assertIn('--noproxy *', curl)
        self.assertNotIn('--insecure', curl)

    def test_first_deployment_failure_stops_candidate(self):
        (self.home / 'current').unlink()
        result, calls = self.run_deploy('startup')
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.home / 'current').exists())
        self.assertIn('No previous container release', result.stderr)
        self.assertEqual(sum('stop' in c for c in calls), 2, result.stderr)
        self.assertFalse(any('up' in c and any('/old/' in a for a in c) for c in calls))

    def test_first_deployment_success_promotes_without_previous(self):
        (self.home / 'current').unlink()
        result, calls = self.run_deploy()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual((self.home / 'current').resolve(), self.release)
        self.assertFalse((self.home / 'previous').exists())
        self.assertTrue(any('up' in c for c in calls))

    def test_dangling_current_rejected_before_downtime(self):
        (self.home / 'current').unlink()
        (self.home / 'current').symlink_to(self.home / 'releases/missing')
        result, calls = self.run_deploy()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('Legacy release detected', result.stderr)
        self.assertFalse(any('stop' in c for c in calls))

    def test_legacy_release_rejected_before_downtime(self):
        (self.old / 'compose.yaml').unlink()
        result, calls = self.run_deploy()
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(any('stop' in c for c in calls))


class ConfigTest(unittest.TestCase):
    def test_admin_settings(self):
        spec = importlib.util.spec_from_file_location('deployment_config', ROOT / 'deploy/cloud/validate_config.py')
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        env = {'WEB_ORIGIN': 'https://table.example.com', 'ADMIN_ORIGIN': 'https://table.example.com', 'ADMIN_KEY': 'a' * 64}
        config = {'services': {'app': {'environment': env}}}
        self.assertEqual(module.validate(config), env['WEB_ORIGIN'])
        for key, bad in [('ADMIN_KEY', ''), ('ADMIN_KEY', 'short'), ('ADMIN_ORIGIN', 'https://other.example.com')]:
            saved = env[key]
            env[key] = bad
            with self.assertRaises(ValueError): module.validate(config)
            env[key] = saved


class PromotionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        sys.path.insert(0, str(ROOT / 'deploy/cloud'))
        from image_metadata import resolve
        cls.resolve = staticmethod(resolve)

    def test_existing_acr_variables_support_build_and_promotion(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            env = dict(os.environ, ACR_REGISTRY='registry.cn-hangzhou.aliyuncs.com',
                       ACR_NAMESPACE='example', ACR_REPOSITORY='shadowtable',
                       GITHUB_OUTPUT=str(root / 'output'), GITHUB_STEP_SUMMARY=str(root / 'summary'),
                       IMAGE_DIGEST='sha256:' + 'a' * 64, GITHUB_SHA='c' * 40,
                       GITHUB_RUN_ID='123', EXPECTED_REVISION='c' * 40, EXPECTED_RUN_ID='123')
            env.pop('IMAGE_REPOSITORY', None)
            metadata = str(root / 'image.json')
            for args in [('repository',), ('create', metadata), ('resolve', metadata)]:
                result = subprocess.run([sys.executable, str(ROOT / 'deploy/cloud/image_metadata.py'), *args],
                                        env=env, capture_output=True, text=True)
                self.assertEqual(result.returncode, 0, result.stderr)
            self.assertEqual(json.loads(Path(metadata).read_text())['image'], IMAGE)
            self.assertEqual((root / 'output').read_text().splitlines(), [
                'registry=registry.cn-hangzhou.aliyuncs.com',
                'repository=' + IMAGE.split('@')[0], 'image=' + IMAGE])
            for key in ('ACR_REGISTRY', 'ACR_NAMESPACE', 'ACR_REPOSITORY'):
                with self.subTest(missing=key):
                    result = subprocess.run([sys.executable, str(ROOT / 'deploy/cloud/image_metadata.py'), 'repository'],
                                            env=dict(env, **{key: ''}), capture_output=True, text=True)
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn('Missing repository variable: ' + key, result.stderr)

    def test_only_matching_build_metadata_can_be_promoted(self):
        sha = 'c' * 40
        metadata = {'image': IMAGE, 'revision': sha, 'run_id': '123'}
        repository = IMAGE.split('@')[0]
        self.assertEqual(self.resolve(metadata, sha, '123', repository), IMAGE)
        for revision, run_id, name in [('d' * 40, '123', repository), (sha, '124', repository), (sha, '123', 'ghcr.io/example/other')]:
            with self.assertRaises(ValueError):
                self.resolve(metadata, revision, run_id, name)
        with self.assertRaises(ValueError):
            self.resolve(dict(metadata, image=repository + ':latest'), sha, '123', repository)

    def test_missing_or_wrong_environment_marker_prevents_ssh(self):
        for marker in ['', 'aws-prod']:
            result = subprocess.run(['bash', str(ROOT / 'deploy/cloud/publish.sh')], env=dict(os.environ, TARGET_ENVIRONMENT='aliyun-prod', DEPLOY_TARGET=marker), capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('DEPLOY_TARGET', result.stderr)

    def test_remote_preflight_rejects_a_different_host(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'deployment-target').write_text('aws-prod\n')
            script = root / 'preflight.sh'
            script.write_text((ROOT / 'deploy/cloud/preflight.sh').read_text().replace('/opt/shadowtable', str(root)))
            result = subprocess.run(['bash', str(script), 'aliyun-prod'], capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn('does not match', result.stderr)


if __name__ == '__main__':
    unittest.main()
