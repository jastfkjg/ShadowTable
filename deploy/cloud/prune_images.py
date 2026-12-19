"""Reclaim old ShadowTable images after promotion, under the deployment lock."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys

from validate_image import image_reference


def docker(*args):
    return subprocess.check_output(
        ['docker', *args], universal_newlines=True, timeout=90
    ).splitlines()


def release_image(directory):
    value = (directory / 'image.env').read_text().strip()
    key, _, ref = value.partition('=')
    if key != 'SHADOWTABLE_IMAGE':
        raise ValueError('Unexpected release metadata')
    return image_reference(ref)


def candidates(root):
    current = release_image(root / 'current')
    repo = current.split('@')[0]
    pinned = {current}
    previous = root / 'previous'
    if previous.is_symlink() or previous.exists():
        pinned.add(release_image(previous))

    # Only consider images recorded by this project's deployments. Do not
    # prune other repositories, local builds, or images with additional tags.
    deployed = set()
    for file in (root / 'releases').glob('*/image.env'):
        try:
            ref = release_image(file.parent)
        except (ValueError, OSError):
            continue
        if ref.split('@')[0] == repo:
            deployed.add(ref)
    ids = sorted(set(docker('image', 'ls', '--no-trunc', '--quiet', repo)))
    rows = []
    for offset in range(0, len(ids), 50):
        fmt = '{{.Id}} {{.Created}} {{json .RepoDigests}} {{json .RepoTags}}'
        for row in docker('image', 'inspect', '--format', fmt, *ids[offset:offset+50]):
            ident, created, digests, tags = row.split(' ', 3)
            refs = json.loads(digests) or []
            if (re.fullmatch(r'sha256:[a-f0-9]{64}', ident) and not json.loads(tags)
                    and len(refs) == 1 and refs[0] in deployed):
                rows.append((created, ident, refs[0]))
    # Include stopped containers. Docker also enforces this at removal time.
    containers = docker('ps', '--all', '--quiet', '--no-trunc')
    if not containers:
        raise ValueError('Cannot verify the deployed container')
    used = set(docker('container', 'inspect', '--format', '{{.Image}}', *containers))
    return [ident for _, ident, ref in sorted(rows, reverse=True)[3:]
            if ref not in pinned and ident not in used]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true', help='Remove the listed images')
    args = parser.parse_args()
    root = Path('/opt/shadowtable')
    old = candidates(root)
    print('Old ShadowTable images eligible for cleanup:', len(old))
    for ident in old:
        if args.apply:
            docker('image', 'rm', '--no-prune', ident)
        else:
            print(ident)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        sys.exit('Image cleanup stopped: ' + str(exc))
