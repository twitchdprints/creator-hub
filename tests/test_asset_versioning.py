"""Test automatic asset versioning without modifying live files."""

import hashlib
import pathlib
import re
import shutil
import tempfile
import threading
import urllib.request
import urllib.error

from http.server import ThreadingHTTPServer
from unittest.mock import patch

import server

with tempfile.TemporaryDirectory() as td:
    root = pathlib.Path(td)
    shutil.copytree(server.ROOT / 'static', root / 'static')

    with patch.object(server, 'ROOT', root):
        srv = ThreadingHTTPServer(
            ('127.0.0.1', 0), server.Handler
        )
        worker = threading.Thread(
            target=srv.serve_forever, daemon=True
        )
        worker.start()
        base = f'http://127.0.0.1:{srv.server_port}'

        def request(path, method='GET'):
            req = urllib.request.Request(
                base + path, method=method
            )
            with urllib.request.urlopen(req, timeout=10) as r:
                assert r.status == 200
                assert r.headers['Cache-Control'] == 'no-store'
                assert r.headers['X-Content-Type-Options'] == 'nosniff'
                assert r.headers['Content-Security-Policy']
                return r.headers, r.read()

        def versions(html):
            return dict(re.findall(
                r'(/[\w.]+\.(?:js|css))\?v=([a-f0-9]{16})',
                html.decode('utf-8')
            ))

        try:
            headers, page = request('/')
            original = versions(page)

            expected = {
                '/app.js', '/v2.js', '/v21.js',
                '/v30.js', '/theme.js', '/style.css'
            }

            assert set(original) == expected
            assert versions(request('/index.html')[1]) == original
            assert versions(request('/')[1]) == original

            for asset, version in original.items():
                data = (root / 'static' / asset[1:]).read_bytes()
                assert version == hashlib.sha256(data).hexdigest()[:16]
                _, delivered = request(asset + '?v=' + version)
                assert delivered == data

            head, body = request('/', 'HEAD')
            assert body == b''
            assert int(head['Content-Length']) == len(page)

            worksheet = versions(request('/worksheet34.html')[1])
            assert set(worksheet) == {
                '/worksheet34.js', '/worksheet34.css'
            }

            for asset, version in worksheet.items():
                data = (root / 'static' / asset[1:]).read_bytes()
                assert version == hashlib.sha256(data).hexdigest()[:16]
                assert request(asset + '?v=' + version)[1] == data

            # Simulate an upgrade in the temporary copy only.
            asset = root / 'static' / 'app.js'
            asset.write_bytes(
                asset.read_bytes() + b'\n// Test upgrade\n'
            )

            updated = versions(request('/')[1])

            assert updated['/app.js'] != original['/app.js']

            for name in expected - {'/app.js'}:
                assert updated[name] == original[name]

            assert request(
                '/app.js?v=' + updated['/app.js']
            )[1] == asset.read_bytes()

            for private in (
                '/server.py?v=test',
                '/config.json?v=test',
                '/data/ai-key.txt?v=test'
            ):
                try:
                    request(private)
                    raise AssertionError('Private path exposed')
                except urllib.error.HTTPError as e:
                    assert e.code == 404

            print('PASS asset fingerprints, upgrade invalidation, worksheet delivery, HEAD and security headers')

        finally:
            srv.shutdown()
            srv.server_close()
            worker.join(timeout=5)
