"""A model's runtime's health on its Unix socket, as Kubernetes probes it at its start and while it runs (deploy/kubernetes/masker.yaml):
exit 0 where the status line of its answer to GET /health is 200, 1 otherwise. The status line is read whole, however many reads it
comes in, up to its first CRLF, within the 5 s of its socket, under the probe's own 10. usage: runtime-health.py <socket>"""

import socket
import sys

# The most of an answer read for its status line: an HTTP/1.0 status line is a few dozen bytes.
LINE_MOST = 1024


def status_of(path: str) -> int:
    with socket.socket(socket.AF_UNIX) as s:
        s.settimeout(5)
        s.connect(path)
        s.sendall(b'GET /health HTTP/1.0\r\n\r\n')
        head = b''
        while b'\r\n' not in head and len(head) < LINE_MOST:
            chunk = s.recv(LINE_MOST)
            if not chunk:
                break
            head += chunk
    parts = head.split(b'\r\n', 1)[0].split(b' ')
    return 0 if len(parts) >= 2 and parts[0].startswith(b'HTTP/') and parts[1] == b'200' else 1


if __name__ == '__main__':
    try:
        sys.exit(status_of(sys.argv[1]))
    except OSError:
        sys.exit(1)
