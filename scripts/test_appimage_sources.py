"""Exercise Alpine's actual mirror/alias/checksum handling on loopback only."""
from contextlib import contextmanager
from hashlib import sha512
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import runpy
import shutil
import tempfile
import threading
import unittest
from unittest.mock import patch

runtime = runpy.run_path(str(Path(__file__).parent / 'appimage/runtime-sources.py'))
payload = b'original distfile'


@contextmanager
def serve(routes):
    requests = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            requests.append(self.path)
            responses = routes[self.path]
            body = responses.pop(0) if len(responses) > 1 else responses[0]
            if body is None:
                # Leave the socket open without sending any response headers.
                threading.Event().wait(4)
            elif body == 'truncated':
                self.send_response(200)
                self.send_header('Content-Length', str(len(payload)))
                self.end_headers()
                self.wfile.write(payload[:3])
            elif isinstance(body, int):
                self.send_error(body)
            else:
                self.send_response(200)
                self.send_header('Content-Length', str(len(body)))
                self.end_headers()
                self.wfile.write(body)

        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(('127.0.0.1', 0), Handler) as server:
        thread = threading.Thread(target=server.serve_forever, args=(0.05,))
        thread.start()
        try:
            yield f'http://127.0.0.1:{server.server_port}', requests
        finally:
            server.shutdown()
            thread.join()


class MirrorTests(unittest.TestCase):
    def test_release_tracks_builder(self):
        for release in ['3.21.10\n', '3.21', '3.22.1']:
            self.assertEqual(runtime['alpine_mirror'](release),
                             'https://distfiles.alpinelinux.org/distfiles/v' + release[:4])
        for invalid in ['edge', '3', '3.21/../other']:
            with self.assertRaises(ValueError):
                runtime['alpine_mirror'](invalid)


@unittest.skipUnless(shutil.which('abuild'), 'Also run in the Alpine runtime image')
class FetchTests(unittest.TestCase):
    def setUp(self):
        config = Path(__file__).parent / 'appimage/runtime.curlrc'
        home = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.curlrc = home / '.curlrc'
        shutil.copyfile(config, self.curlrc)
        self.enterContext(patch.dict(os.environ, CURL_HOME=str(home), NO_PROXY='127.0.0.1',
                                     no_proxy='127.0.0.1'))

    def fetch(self, mirror, upstream, *, fail=False):
        with tempfile.TemporaryDirectory() as temp, serve({
            '/mirror/sample.tar.gz': mirror, '/origin/v1.tar.gz': upstream,
        }) as (url, requests):
            recipe = Path(temp) / 'sample'
            recipe.mkdir()
            cache = Path(temp) / 'downloads'
            (recipe / 'fix.patch').write_bytes(b'patch')
            (recipe / 'APKBUILD').write_text(f'''pkgname=sample
pkgver=1
pkgrel=0
arch="noarch"
license="MIT"
source="sample.tar.gz::{url}/origin/v1.tar.gz fix.patch"
sha512sums="
{sha512(payload).hexdigest()}  sample.tar.gz
{sha512(b'patch').hexdigest()}  fix.patch
"
''')
            if fail:
                with self.assertRaisesRegex(RuntimeError, 'sample: source fetch or verification failed'):
                    runtime['fetch_sources'](recipe, cache, url + '/mirror')
                self.assertFalse((recipe / 'sample.tar.gz').exists())
            else:
                runtime['fetch_sources'](recipe, cache, url + '/mirror')
                self.assertEqual((recipe / 'sample.tar.gz').read_bytes(), payload)
                self.assertFalse(any(p.is_symlink() for p in recipe.rglob('*')))
            return requests

    def test_no_upstream_request_when_mirror_works(self):
        self.assertEqual(self.fetch([payload], [404]), ['/mirror/sample.tar.gz'])

    def test_transient_error_retries_mirror(self):
        self.assertEqual(self.fetch([503, payload], [404]), ['/mirror/sample.tar.gz'] * 2)

    def test_missing_mirror_uses_original_uri(self):
        self.assertEqual(self.fetch([404], [payload]), ['/mirror/sample.tar.gz', '/origin/v1.tar.gz'])

    def test_truncated_mirror_and_no_range_support(self):
        requests = self.fetch(['truncated'], [payload])
        self.assertIn('/origin/v1.tar.gz', requests)

    def test_stalled_mirror_falls_back_after_retry_budget(self):
        with self.curlrc.open('a') as config:
            config.write('\nmax-time = 1\nretry = 0\n')
        self.assertEqual(self.fetch([None], [payload]), ['/mirror/sample.tar.gz', '/origin/v1.tar.gz'])

    def test_corruption_never_reaches_output(self):
        self.assertEqual(self.fetch([b'corrupt'], [payload], fail=True), ['/mirror/sample.tar.gz'])
        self.fetch([404], [b'corrupt'], fail=True)

    def test_both_sources_down(self):
        self.fetch([404], [404], fail=True)


if __name__ == '__main__':
    unittest.main()
