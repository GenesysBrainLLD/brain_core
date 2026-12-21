#!/usr/bin/env python3
# TEST MATERIAL ONLY. A second implementation of gbwrap/1, written from docs/architecture/formats/custody.md alone, as the
# oracle of services/masker/src/custody/vectors.json: for every positive vector it rebuilds the associated data, seals the
# secret with the vector's nonce and compares the blob byte for byte, then opens it; for every negative vector it opens the
# row and compares the code; and it recomputes every kid. The standard library has no AES, so AES-256-GCM is written here in
# plain Python, held first to FIPS-197 appendix C.3 and the GCM specification's test cases 13, 14 and 16 (McGrew and Viega):
# an oracle that shares no code and no library with node:crypto. It is slow and not constant-time, which a few vectors afford.
#
# Usage: python3 -I gbwrap_oracle.py <vectors.json>
# Exit 0 when every vector agrees; 1 when one does not, each named; 2 when a primitive fails its standard's vector.
import base64
import hashlib
import hmac
import json
import re
import sys

# ---------------------------------------------------------------- AES-256, the forward cipher alone (FIPS-197)


def _xtime(a):
    a <<= 1
    return a ^ 0x11B if a & 0x100 else a


def _gmul(a, b):
    r = 0
    while b:
        if b & 1:
            r ^= a
        a = _xtime(a)
        b >>= 1
    return r


def _sbox():
    def inverse(a):
        r, p, e = 1, a, 254
        while e:
            if e & 1:
                r = _gmul(r, p)
            p = _gmul(p, p)
            e >>= 1
        return r if a else 0
    box = []
    for a in range(256):
        x = inverse(a)
        s = x
        for i in range(1, 5):
            s ^= ((x << i) | (x >> (8 - i))) & 0xFF
        box.append(s ^ 0x63)
    return box


SBOX = _sbox()


def _expand(key):
    words = [list(key[i:i + 4]) for i in range(0, 32, 4)]
    rcon = 1
    for i in range(8, 60):
        t = list(words[i - 1])
        if i % 8 == 0:
            t = [SBOX[b] for b in t[1:] + t[:1]]
            t[0] ^= rcon
            rcon = _xtime(rcon)
        elif i % 8 == 4:
            t = [SBOX[b] for b in t]
        words.append([a ^ b for a, b in zip(words[i - 8], t)])
    return [sum(words[r * 4:r * 4 + 4], []) for r in range(15)]


def _encrypt_block(round_keys, block):
    s = [b ^ k for b, k in zip(block, round_keys[0])]
    for r in range(1, 15):
        s = [SBOX[b] for b in s]
        s = [s[(i + 4 * (i % 4)) % 16] for i in range(16)]
        if r != 14:
            mixed = []
            for c in range(4):
                a = s[4 * c:4 * c + 4]
                mixed += [
                    _gmul(a[0], 2) ^ _gmul(a[1], 3) ^ a[2] ^ a[3],
                    a[0] ^ _gmul(a[1], 2) ^ _gmul(a[2], 3) ^ a[3],
                    a[0] ^ a[1] ^ _gmul(a[2], 2) ^ _gmul(a[3], 3),
                    _gmul(a[0], 3) ^ a[1] ^ a[2] ^ _gmul(a[3], 2),
                ]
            s = mixed
        s = [b ^ k for b, k in zip(s, round_keys[r])]
    return bytes(s)

# ---------------------------------------------------------------- GCM (NIST SP 800-38D), 96-bit nonces, 128-bit tags


def _gf_mult(x, y):
    z, v = 0, y
    for i in range(127, -1, -1):
        if (x >> i) & 1:
            z ^= v
        v = ((v >> 1) ^ (0xE1 << 120)) if v & 1 else v >> 1
    return z


def _ghash(h, aad, ct):
    def blocks(data):
        return [data[i:i + 16].ljust(16, b'\x00') for i in range(0, len(data), 16)]
    hi = int.from_bytes(h, 'big')
    y = 0
    for b in blocks(aad) + blocks(ct):
        y = _gf_mult(y ^ int.from_bytes(b, 'big'), hi)
    lengths = (len(aad) * 8).to_bytes(8, 'big') + (len(ct) * 8).to_bytes(8, 'big')
    return _gf_mult(y ^ int.from_bytes(lengths, 'big'), hi).to_bytes(16, 'big')


def _gctr(round_keys, block, data):
    out = bytearray()
    for i in range(0, len(data), 16):
        stream = _encrypt_block(round_keys, block)
        out += bytes(a ^ b for a, b in zip(data[i:i + 16], stream))
        block = block[:12] + ((int.from_bytes(block[12:], 'big') + 1) % 2 ** 32).to_bytes(4, 'big')
    return bytes(out)


def _tag(round_keys, nonce, aad, ct):
    h = _encrypt_block(round_keys, bytes(16))
    return bytes(a ^ b for a, b in zip(_encrypt_block(round_keys, nonce + b'\x00\x00\x00\x01'), _ghash(h, aad, ct)))


def gcm_seal(key, nonce, plaintext, aad):
    round_keys = _expand(key)
    ct = _gctr(round_keys, nonce + b'\x00\x00\x00\x02', plaintext)
    return ct, _tag(round_keys, nonce, aad, ct)


def gcm_open(key, nonce, ct, tag, aad):
    round_keys = _expand(key)
    if not hmac.compare_digest(_tag(round_keys, nonce, aad, ct), tag):
        return None
    return _gctr(round_keys, nonce + b'\x00\x00\x00\x02', ct)

def self_test():
    """Each primitive against its standard's published vectors; the oracle judges nothing if one fails."""
    h = bytes.fromhex
    checks = []
    rk = _expand(h('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f'))
    checks.append(('FIPS-197 C.3', _encrypt_block(rk, h('00112233445566778899aabbccddeeff')).hex() == '8ea2b7ca516745bfeafc49904b496089'))
    gcm = [
        ('GCM test case 13', '00' * 32, '00' * 12, '', '', '', '530f8afbc74536b9a963b4f1c4cb738b'),
        ('GCM test case 14', '00' * 32, '00' * 12, '00' * 16, '', 'cea7403d4d606b6e074ec5d3baf39d18', 'd0d1c8a799996bf0265b98b5d48ab919'),
        ('GCM test case 16', 'feffe9928665731c6d6a8f9467308308feffe9928665731c6d6a8f9467308308', 'cafebabefacedbaddecaf888',
         'd9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a721c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39',
         'feedfacedeadbeeffeedfacedeadbeefabaddad2',
         '522dc1f099567d07f47f37a32a84427d643a8cdcbfe5c0c97598a2bd2555d1aa8cb08e48590dbb3da7b08b1056828838c5f61e6393ba7a0abcc9f662',
         '76fc6ece0f4e1768cddf8853bb2d551b'),
    ]
    for name, k, n, p, a, c, t in gcm:
        ct, tag = gcm_seal(h(k), h(n), h(p), h(a))
        checks.append((name, ct.hex() == c and tag.hex() == t and gcm_open(h(k), h(n), ct, tag, h(a)) == h(p)))
    return checks

# ---------------------------------------------------------------- gbwrap/1, from its format's text


SCOPE = re.compile(r'[A-Za-z0-9_-]{1,128}')
KID = re.compile(r'[A-Za-z0-9_-]{43}')
MAX_COUNTER = 2 ** 31 - 1


def b64u(data):
    return base64.urlsafe_b64encode(data).rstrip(b'=').decode('ascii')


def kid_bytes(text):
    """The 32 bytes of a kid: 43 characters of the URL alphabet, unpadded, in its one spelling; else None."""
    if not isinstance(text, str) or not KID.fullmatch(text):
        return None
    raw = base64.urlsafe_b64decode(text + '=')
    return raw if len(raw) == 32 and b64u(raw) == text else None


def symmetric_kid(key, label):
    return b64u(hmac.new(key, label.encode('ascii'), hashlib.sha256).digest())


def field(data):
    return len(data).to_bytes(2, 'big') + data


def associated_data(purpose, workspace, space, recipient, counter):
    return (field(b'gbwrap/1') + field(bytes([purpose])) + field(workspace.encode('utf-8'))
            + field((space or '').encode('utf-8')) + field(recipient) + field(counter.to_bytes(4, 'big')))


def checked(row):
    """Step 1 of the opening: the row and its blob in their grammar, or None (wrap_malformed)."""
    purpose = row.get('purpose')
    if type(purpose) is not int or purpose not in (1, 2, 4):
        return None
    workspace = row.get('workspace')
    if not isinstance(workspace, str) or not SCOPE.fullmatch(workspace):
        return None
    space = row.get('space')
    if space is None:
        if purpose == 2:
            return None
    elif purpose == 1 or not isinstance(space, str) or not SCOPE.fullmatch(space):
        return None
    recipient = kid_bytes(row.get('recipient'))
    if recipient is None:
        return None
    counter = row.get('counter')
    # The format reads a counter by its value, as JSON.parse reads a number: 1.0 is the counter 1.
    if isinstance(counter, float) and counter.is_integer():
        counter = int(counter)
    if type(counter) is not int or counter < 0 or counter > MAX_COUNTER:
        return None
    blob = bytes.fromhex(row['blob'])
    if len(blob) != 60:
        return None
    return purpose, workspace, space, recipient, counter, blob


def open_row(row, ring):
    """docs/architecture/formats/custody.md's opening, in order: (code, secret), the code None when it opens."""
    c = checked(row)
    if c is None:
        return 'wrap_malformed', None
    purpose, workspace, space, recipient, counter, blob = c
    aad = associated_data(purpose, workspace, space, recipient, counter)
    key = ring.get(row['recipient'])
    if key is None:
        return 'wrap_key_unknown', None
    secret = gcm_open(key, blob[:12], blob[12:44], blob[44:60], aad)
    if secret is None:
        return 'wrap_unopenable', None
    if purpose == 4 and row.get('use') == 'encrypt':
        return 'epoch_retired', None
    return None, secret


def main(path):
    primitives = self_test()
    failed = [name for name, ok in primitives if not ok]
    if failed:
        print('gbwrap/1 oracle: a primitive fails its standard\'s vector: ' + ', '.join(failed))
        return 2
    with open(path, encoding='utf-8') as f:
        v = json.load(f)
    disagree = []
    stages = 0

    def same(name, what, ours, theirs):
        nonlocal stages
        stages += 1
        if ours != theirs:
            disagree.append('%s: %s is %s, the vectors say %s' % (name, what, ours, theirs))

    keys = {}
    for name, entry in v['wrapKeys'].items():
        keys[name] = bytes.fromhex(entry['key'])
        same(name, 'the kid', symmetric_kid(keys[name], 'gbwrap/1 kid'), entry['kid'])
    ck = v['continuationKid']
    same('continuationKid', 'the kid', symmetric_kid(keys[ck['key']], ck['label']), ck['kid'])
    ring = {v['wrapKeys'][name]['kid']: keys[name] for name in v['ring']}

    for row in v['positive']:
        name = row['name']
        purpose = row['purpose']
        secret = bytes.fromhex(row['secret'])
        nonce = bytes.fromhex(row['nonce'])
        aad = associated_data(purpose, row['workspace'], row['space'], kid_bytes(row['recipient']), row['counter'])
        same(name, 'the associated data', aad.hex(), row['aad'])
        key = keys[row['key']]
        same(name, 'the recipient', symmetric_kid(key, 'gbwrap/1 kid'), row['recipient'])
        ct, tag = gcm_seal(key, nonce, secret, aad)
        blob = nonce + ct + tag
        same(name, 'the blob', blob.hex(), row['blob'])
        code, opened = open_row(row, ring)
        same(name, 'the opening', (code, opened.hex() if opened else None), (None, row['secret']))

    for row in v['negative']:
        code, _ = open_row(row, ring)
        same(row['name'], 'the code', code, row['code'])

    for line in disagree:
        print('DISAGREE ' + line)
    print('gbwrap/1 oracle: %d primitives held to their standards, %d positive and %d negative vectors, %d stages compared, %d disagree'
          % (len(primitives), len(v['positive']), len(v['negative']), stages, len(disagree)))
    return 1 if disagree else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1]))
