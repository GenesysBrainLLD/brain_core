// The copies' S3 client (s3.ts): its signature AWS's own, on the examples of AWS's documentation; and against a store on the loopback that
// makes every signature again (testing/s3Double.ts), an object put whole and in parts, got, listed page after page, deleted; a failure on
// the way or a 5xx sent again, any other refused by its status and code; an upload that fails aborted; an address of http refused.
//
// @lesson -- red where a request is signed otherwise than AWS signs it or sent otherwise than a store reads it -- its query, its TLS name,
// its bucket, an upload's end --, where an upload's failure leaves its parts behind, where a store's refusal is taken for success, where a
// list ends at another page than its last, where its connections are more than four, not kept or left open, or where a request is sent
// again at other waits than a second and two.

import assert from 'node:assert/strict';
import dns from 'node:dns';
import { Agent as HttpsAgent, createServer as createHttpsServer } from 'node:https';
import { createServer, type AddressInfo, type LookupFunction, type Socket } from 'node:net';
import { test } from 'node:test';
import type { TLSSocket } from 'node:tls';
import { keyPem, testIdentity } from '../../packages/masker-wire/src/testing/certificates.ts';
import { EMPTY_SHA256, Store, StoreQuiet, StoreRefused, signedHeaders, type Credentials } from './s3.ts';
import { s3Double } from './testing/s3Double.ts';

const collect = async <T>(source: AsyncIterable<T>): Promise<T[]> => { const all: T[] = []; for await (const item of source) all.push(item); return all; };

// AWS's example, "Signature Calculations for the Authorization Header: Transferring Payload in a Single Chunk".
const EXAMPLE: Credentials = { accessKeyId: 'AKIAIOSFODNN7EXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', sessionToken: null };
const AT = new Date('2013-05-24T00:00:00Z');
const signature = (headers: Record<string, string>): string => /Signature=([0-9a-f]{64})$/.exec(headers['authorization'] ?? '')?.[1] ?? '';

test('the signature is AWS\'s, on the four examples of its documentation', () => {
    const host = 'examplebucket.s3.amazonaws.com';
    assert.equal(signature(signedHeaders('GET', '/test.txt', [], { host, range: 'bytes=0-9' }, EMPTY_SHA256, EXAMPLE, 'us-east-1', AT)),
        'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
    assert.equal(signature(signedHeaders('PUT', '/test%24file.text', [], { host, date: 'Fri, 24 May 2013 00:00:00 GMT', 'x-amz-storage-class': 'REDUCED_REDUNDANCY' },
        '44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072', EXAMPLE, 'us-east-1', AT)), '98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd');
    assert.equal(signature(signedHeaders('GET', '/', [['lifecycle', '']], { host }, EMPTY_SHA256, EXAMPLE, 'us-east-1', AT)),
        'fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543');
    assert.equal(signature(signedHeaders('GET', '/', [['max-keys', '2'], ['prefix', 'J']], { host }, EMPTY_SHA256, EXAMPLE, 'us-east-1', AT)),
        '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7');
    const headers = signedHeaders('GET', '/test.txt', [], { host }, EMPTY_SHA256, { ...EXAMPLE, sessionToken: 'TOKEN' }, 'us-east-1', AT);
    assert.equal(headers['x-amz-security-token'], 'TOKEN');
    assert.match(headers['authorization'] ?? '', /SignedHeaders=host;x-amz-content-sha256;x-amz-date;x-amz-security-token,/);
});

const CREDENTIALS: Credentials = { accessKeyId: 'TESTKEY', secretAccessKey: 'TEST secret of the double', sessionToken: null };
const world = async (pageSize = 1000) => {
    const double = await s3Double({ bucket: 'copies', region: 'test-1', credentials: CREDENTIALS, pageSize });
    const store = new Store({ endpoint: double.endpoint, region: 'test-1', bucket: 'copies', pathStyle: true, credentials: CREDENTIALS, ca: double.ca, partBytes: 5 * 1024 * 1024 });
    return { double, store, end: async () => { store.close(); await double.close(); } };
};
const read = async (stream: AsyncIterable<Buffer> | null): Promise<Buffer | null> => {
    if (stream === null) return null;
    const chunks: Buffer[] = [];
    for await (const c of stream) chunks.push(c);
    return Buffer.concat(chunks);
};
async function* pieces(total: number, size: number): AsyncGenerator<Buffer> {
    for (let at = 0; at < total; at += size) yield Buffer.alloc(Math.min(size, total - at), at % 251);
}
/**
 * A store of the lesson's own on the loopback, under an authority of its own, that signs nothing again: each request answered 200 with what
 * `answer` gives for its line, and kept as it came, its line and its body; each name its connections' TLS asked for; each connection while open.
 */
async function scripted(answer: (line: string) => string = () => '') {
    const authority = testIdentity({ commonName: 'TEST scripted store authority' });
    const peer = testIdentity({ commonName: '127.0.0.1', issuer: authority, ipAddress: '127.0.0.1' });
    const seen: Array<{ line: string; body: string }> = [];
    const names: string[] = [];
    const open = new Set<TLSSocket>();
    let opened = 0;
    const server = createHttpsServer({ key: keyPem(peer), cert: peer.certificate, SNICallback: (name, done) => { names.push(name); done(null); } }, (req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
            const line = `${req.method} ${req.url}`;
            seen.push({ line, body: Buffer.concat(chunks).toString() });
            res.end(answer(line));
        });
    });
    server.on('secureConnection', (socket: TLSSocket) => {
        opened += 1;
        open.add(socket);
        socket.on('close', () => open.delete(socket));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const store = new Store({ endpoint: new URL(`https://127.0.0.1:${(server.address() as AddressInfo).port}/`), region: 'test-1', bucket: 'copies', pathStyle: true,
        credentials: CREDENTIALS, ca: authority.certificate, partBytes: 2 });
    const end = async (): Promise<void> => {
        store.close();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
    };
    return { store, seen, names, open, opened: () => opened, end };
}
const started = (line: string): string => (line.includes('?uploads') ? '<UploadId>u</UploadId>' : '');

test('an object put, got, held, listed page after page by its prefix, and deleted; none got where none is held', async () => {
    const { double, store, end } = await world(2);
    try {
        await store.put('series/wal/000000010000000000000001', Buffer.from('one'));
        for (const n of [2, 3, 4, 5]) await store.put(`series/wal/00000001000000000000000${n}`, Buffer.from(String(n)));
        await store.put('folder/20261218T120000Z', Buffer.from('folder'));
        await store.put('a key/with spaces & signs+=', Buffer.from('odd'));
        assert.deepEqual(await read(await store.get('series/wal/000000010000000000000001')), Buffer.from('one'));
        assert.deepEqual(await read(await store.get('a key/with spaces & signs+=')), Buffer.from('odd'));
        assert.equal(await store.get('series/wal/none'), null);
        assert.equal(await store.has('folder/20261218T120000Z'), true);
        assert.equal(await store.has('folder/none'), false);
        const listed = await store.list('series/');
        assert.deepEqual(listed.map((l) => l.key), [1, 2, 3, 4, 5].map((n) => `series/wal/00000001000000000000000${n}`));
        assert.equal(listed[0]?.size, 3);
        assert.ok(double.asked.filter((a) => a.query.includes('list-type=2')).length >= 3, 'three pages of two');
        await store.remove('folder/20261218T120000Z');
        await store.remove('folder/none');
        assert.equal(double.objects.has('folder/20261218T120000Z'), false);
    } finally {
        await end();
    }
});

test('a stream put whole where it fits a part, else in parts, every part but the last of its size, its bytes counted', async () => {
    const { double, store, end } = await world();
    try {
        assert.equal(await store.putStream('small', pieces(1000, 100)), 1000);
        assert.equal(double.asked.some((a) => a.query.includes('uploads')), false);
        const total = 12 * 1024 * 1024 + 5;
        assert.equal(await store.putStream('large', pieces(total, 700_000)), total);
        const held = double.objects.get('large')?.body;
        assert.equal(held?.length, total);
        assert.deepEqual(held, Buffer.concat(await collect(pieces(total, 700_000))));
        assert.equal(double.asked.filter((a) => a.query.includes('partNumber')).length, 3);
        assert.equal(double.uploads.size, 0);
    } finally {
        await end();
    }
});

test('a 5xx or a failure on the way is sent again, a refusal is final and says its status and code, an upload that fails is aborted', async () => {
    const { double, store, end } = await world();
    try {
        double.failNext(2, 503, 'SlowDown');
        await store.put('again', Buffer.from('x'));
        assert.deepEqual(double.objects.get('again')?.body, Buffer.from('x'));
        double.failNext(3, 500);
        await assert.rejects(store.put('never', Buffer.from('x')), (e: unknown) => e instanceof StoreRefused && e.status === 500);
        double.failNext(1, 403, 'AccessDenied');
        await assert.rejects(store.get('again'), (e: unknown) => e instanceof StoreRefused && e.status === 403 && e.code === 'AccessDenied');
        await assert.rejects(new Store({ endpoint: double.endpoint, region: 'test-1', bucket: 'copies', pathStyle: true, ca: double.ca,
            credentials: { ...CREDENTIALS, secretAccessKey: 'another' } }).put('x', Buffer.from('x')), (e: unknown) => e instanceof StoreRefused && e.code === 'SignatureDoesNotMatch');
        double.failNextCompletion();
        await assert.rejects(store.putStream('broken', pieces(11 * 1024 * 1024, 1024 * 1024)), (e: unknown) => e instanceof StoreRefused && e.code === 'InternalError');
        assert.equal(double.objects.has('broken'), false);
        assert.equal(double.uploads.size, 0, 'the upload aborted');
        let read = 0;
        async function* failing(): AsyncGenerator<Buffer> { yield Buffer.alloc(6 * 1024 * 1024); read += 1; throw new Error('the source failed'); }
        await assert.rejects(store.putStream('cut', failing()), /the source failed/);
        assert.equal(read, 1);
        assert.equal(double.uploads.size, 0, 'the upload aborted');
        assert.throws(() => new Store({ endpoint: new URL('http://127.0.0.1:9/'), region: 'test-1', bucket: 'copies', pathStyle: true, credentials: CREDENTIALS, ca: null }));
    } finally {
        await end();
    }
});

test('a store\'s own authority is the only one taken for it: under Node\'s roots alone, the double is refused', async () => {
    const { double, end } = await world();
    const stranger = new Store({ endpoint: double.endpoint, region: 'test-1', bucket: 'copies', pathStyle: true, credentials: CREDENTIALS, ca: null });
    try {
        await assert.rejects(stranger.put('x', Buffer.from('x')), /certificate|self.signed|unable to verify/i);
        assert.equal(double.objects.size, 0);
    } finally {
        stranger.close();
        await end();
    }
});

/** The test names under the loopback, for one lesson alone: `.test` is no name of the world's (RFC 6761), and no resolver is asked for it. */
async function underLoopback<T>(run: () => Promise<T>): Promise<T> {
    const original = dns.lookup;
    const patched = (host: string, options: unknown, callback?: unknown): void => {
        const done = (typeof options === 'function' ? options : callback) as (...args: unknown[]) => void;
        if (!host.endsWith('.test')) return void (original as (...args: unknown[]) => void)(host, options, callback);
        if (typeof options === 'object' && options !== null && (options as { all?: boolean }).all === true) done(null, [{ address: '127.0.0.1', family: 4 }]);
        else done(null, '127.0.0.1', 4);
    };
    (dns as { lookup: unknown }).lookup = patched;
    try {
        return await run();
    } finally {
        (dns as { lookup: unknown }).lookup = original;
    }
}
/**
 * underLoopback's names through the tests' guard, which refuses a name not the machine's unless its connection asks a lookup of its own,
 * held then to the machine's addresses: each store's connection handed the lookup underLoopback patched as its own.
 */
async function underLoopbackLookup<T>(run: () => Promise<T>): Promise<T> {
    const original = HttpsAgent.prototype.createConnection;
    const lookup = ((...args: unknown[]) => Reflect.apply(dns.lookup, dns, args)) as LookupFunction;
    HttpsAgent.prototype.createConnection = function (this: HttpsAgent, ...args: Parameters<HttpsAgent['createConnection']>) {
        const [options, ...rest] = args;
        return Reflect.apply(original, this, [{ ...options, lookup }, ...rest]) as ReturnType<HttpsAgent['createConnection']>;
    };
    try {
        return await underLoopback(run);
    } finally {
        HttpsAgent.prototype.createConnection = original;
    }
}

test('@lesson the bucket by its own name under the endpoint\'s, AWS\'s default style: reached on that name, its keys whole, listed with their size and time', async () => {
    await underLoopbackLookup(async () => {
        const double = await s3Double({ bucket: 'copies', region: 'test-1', credentials: CREDENTIALS, hostName: 's3.test' });
        const store = new Store({ endpoint: double.endpoint, region: 'test-1', bucket: 'copies', pathStyle: false, credentials: CREDENTIALS, ca: double.ca });
        try {
            const odd = 'folder/it\'s (a) key!*';
            await store.put(odd, Buffer.from('odd'));
            assert.deepEqual([...double.objects.keys()], [odd], 'the key as given, each of RFC 3986\'s reserved signs');
            assert.deepEqual(await read(await store.get(odd)), Buffer.from('odd'));
            assert.deepEqual(await store.list('folder/'), [{ key: odd, size: 3, modifiedAt: double.objects.get(odd)?.modifiedAt }]);
            // Its port where the endpoint names none: HTTPS's own.
            const portless = new Store({ endpoint: new URL('https://s3.test/'), region: 'test-1', bucket: 'copies', pathStyle: true, credentials: CREDENTIALS, ca: double.ca });
            await assert.rejects(portless.put('x', Buffer.from('x')), /127\.0\.0\.1:443/);
            portless.close();
        } finally {
            store.close();
            await double.close();
        }
    });
});

test('@lesson a closed connection or a 429 sent again, three tries in all; a 3xx, a 404 to a write, an upload with no id, refused; a silent store left', { timeout: 60_000 }, async () => {
    const { double, store, end } = await world();
    try {
        double.dropNext(2);
        await store.put('dropped twice', Buffer.from('x'));
        double.dropNext(3);
        await assert.rejects(store.put('dropped thrice', Buffer.from('x')));
        assert.equal(double.objects.has('dropped thrice'), false);
        double.failNext(1, 429, 'SlowDown');
        await store.put('slowed', Buffer.from('x'));
        assert.equal(double.objects.has('slowed'), true);
        for (const [status, code] of [[300, 'MultipleChoices'], [404, 'NoSuchBucket']] as const) {
            double.failNext(1, status, code);
            await assert.rejects(store.put('refused', Buffer.from('x')), (e: unknown) => e instanceof StoreRefused && e.status === status && e.code === code);
        }
        double.failNext(1, 403, 'AccessDenied');
        await assert.rejects(store.has('slowed'), (e: unknown) => e instanceof StoreRefused && e.status === 403 && e.code === 'NoCode', 'a HEAD\'s answer has no body');
        const part = 5 * 1024 * 1024;
        double.failNext(1, 200, '');
        await assert.rejects(store.putStream('no id', pieces(part + 1, part)), (e: unknown) => e instanceof StoreRefused && e.status === 200 && e.code === 'NoUploadId');
        const before = double.asked.length;
        double.failNext(3, 500);
        await assert.rejects(store.putStream('small failed', pieces(10, 10)));
        assert.equal(double.asked.slice(before).some((a) => a.method === 'DELETE'), false, 'no upload to abort');
        assert.deepEqual(double.objects.get('small') ?? null, null);
        assert.equal(await store.putStream('small', pieces(1000, 100)), 1000);
        assert.equal(double.objects.get('small')?.body.length, 1000);
        // Parts at their edges: a stream of one part exactly, one of a part and a byte, one whose first piece is a byte short of a part.
        for (const [key, source, size] of [['one part', pieces(part, part), part], ['and a byte', pieces(part + 1, part), part + 1],
            ['a byte short', (async function* () { yield Buffer.alloc(part - 1, 1); yield Buffer.alloc(1, 2); yield Buffer.alloc(1000, 3); })(), part + 1000]] as const) {
            const asked = double.asked.length;
            assert.equal(await store.putStream(key, source), size);
            assert.equal(double.objects.get(key)?.body.length, size, key);
            assert.ok(double.asked.slice(asked).some((a) => a.query.includes('uploads')), `${key}: in parts`);
        }
        // A store that answers nothing: the request left at its bound, three times, then refused.
        const held = new Set<Socket>();
        const silent = createServer((socket) => { held.add(socket); });
        await new Promise<void>((resolve) => silent.listen(0, '127.0.0.1', resolve));
        const quiet = new Store({ endpoint: new URL(`https://127.0.0.1:${(silent.address() as AddressInfo).port}/`), region: 'test-1', bucket: 'copies', pathStyle: true,
            credentials: CREDENTIALS, ca: double.ca, idleMs: 200 });
        await assert.rejects(quiet.put('x', Buffer.from('x')), (e: unknown) => e instanceof StoreQuiet && e.message === 'the store went quiet', 'its own kind');
        quiet.close();
        for (const socket of held) socket.destroy();
        await new Promise<void>((resolve) => silent.close(() => resolve()));
    } finally {
        await end();
    }
});

test('@lesson a stream put in parts of 32 MiB where the bucket names no size of its own', async () => {
    const double = await s3Double({ bucket: 'copies', region: 'test-1', credentials: CREDENTIALS });
    const store = new Store({ endpoint: double.endpoint, region: 'test-1', bucket: 'copies', pathStyle: true, credentials: CREDENTIALS, ca: double.ca });
    try {
        const total = 32 * 1024 * 1024 + 1;
        assert.equal(await store.putStream('whole', pieces(total, 4 * 1024 * 1024)), total);
        assert.equal(double.asked.filter((a) => a.query.includes('partNumber')).length, 2, 'a part of 32 MiB, then the byte');
        assert.equal(double.objects.get('whole')?.body.length, total);
    } finally {
        store.close();
        await double.close();
    }
});

test('@lesson a request as the store receives it: no \'?\' where it has no query, an empty value with its \'=\' but the upload\'s start bare, and no address as its TLS server\'s name', async () => {
    const { store, seen, names, end } = await scripted(started);
    try {
        assert.equal(await store.has('k'), true);
        assert.deepEqual(await store.list(''), []);
        assert.equal(await store.putStream('k', pieces(3, 3)), 3);
        assert.deepEqual(seen.map((s) => s.line), ['HEAD /copies/k', 'GET /copies/?list-type=2&prefix=', 'POST /copies/k?uploads', 'PUT /copies/k?partNumber=1&uploadId=u',
            'PUT /copies/k?partNumber=2&uploadId=u', 'POST /copies/k?uploadId=u']);
        assert.deepEqual(names, [], 'an address is never a TLS server\'s name (RFC 6066)');
    } finally {
        await end();
    }
});

test('@lesson an upload\'s end names each part, its ETag empty where the store gave none, and no empty part after whole ones; an error there with no code refused as NoCode', async () => {
    const { store, seen, end } = await scripted((line) => (line === 'POST /copies/refused?uploadId=u' ? '<Error><Message>no code</Message></Error>' : started(line)));
    try {
        assert.equal(await store.putStream('whole', pieces(4, 2)), 4);
        assert.deepEqual(seen.filter((s) => s.line.startsWith('PUT ')).map((s) => s.body.length), [2, 2], 'two parts of two, no empty third');
        assert.equal(seen.at(-1)?.body, '<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag></ETag></Part><Part><PartNumber>2</PartNumber><ETag></ETag></Part></CompleteMultipartUpload>');
        await assert.rejects(store.putStream('refused', pieces(3, 3)), (e: unknown) => e instanceof StoreRefused && e.status === 200 && e.code === 'NoCode');
    } finally {
        await end();
    }
});

test('@lesson a list ends at a page not truncated whatever token it names, and at a truncated one that names none; an entry\'s missing fields read empty, its size 0', async () => {
    const pages: Readonly<Record<string, string>> = {
        'GET /copies/?list-type=2&prefix=a%2F': '<ListBucketResult><Contents><Key>a/1</Key><LastModified>2026-12-18T00:00:00.000Z</LastModified><Size>1</Size></Contents>'
            + '<IsTruncated>false</IsTruncated><NextContinuationToken>t</NextContinuationToken></ListBucketResult>',
        'GET /copies/?list-type=2&prefix=b%2F': '<ListBucketResult><Contents></Contents><IsTruncated>true</IsTruncated></ListBucketResult>',
    };
    const { store, seen, end } = await scripted((line) => pages[line] ?? '<ListBucketResult><Contents><Key>a page too many</Key></Contents></ListBucketResult>');
    try {
        assert.deepEqual(await store.list('a/'), [{ key: 'a/1', size: 1, modifiedAt: '2026-12-18T00:00:00.000Z' }]);
        assert.deepEqual(await store.list('b/'), [{ key: '', size: 0, modifiedAt: '' }]);
        assert.equal(seen.length, 2, 'a page each');
    } finally {
        await end();
    }
});

test('@lesson a store\'s requests share its connections: four at most at once, each kept for the next request, all closed with the store', async () => {
    const { store, open, opened, end } = await scripted();
    try {
        await Promise.all([1, 2, 3, 4, 5].map((n) => store.put(`at once ${n}`, Buffer.from('x'))));
        assert.equal(opened(), 4, 'four connections at most');
        await store.put('after', Buffer.from('x'));
        assert.equal(opened(), 4, 'a connection kept for the next request');
        store.close();
        for (const until = Date.now() + 2000; open.size > 0 && Date.now() < until;) await new Promise((resolve) => setTimeout(resolve, 10));
        assert.equal(open.size, 0, 'closed with the store, none left to the server\'s own bound');
    } finally {
        await end();
    }
});

test('@lesson a request sent again a second after its first failure and two after its second, whether it failed on the way or the store answered 5xx', async (t) => {
    const { double, store, end } = await world();
    const actual = globalThis.setTimeout;
    const waits = t.mock.method(globalThis, 'setTimeout', ((done: () => void) => actual(done, 0)) as unknown as typeof setTimeout);
    try {
        double.dropNext(2);
        await store.put('dropped twice', Buffer.from('x'));
        double.failNext(2, 503, 'SlowDown');
        await store.put('slowed twice', Buffer.from('x'));
        assert.deepEqual(waits.mock.calls.map((c) => c.arguments[1]), [1000, 2000, 1000, 2000]);
    } finally {
        waits.mock.restore();
        await end();
    }
});

test('@lesson the bucket by its own name under the endpoint\'s: in the request\'s host alone, never again in its path', async () => {
    await underLoopbackLookup(async () => {
        const double = await s3Double({ bucket: 'copies', region: 'test-1', credentials: CREDENTIALS, hostName: 's3.test' });
        const store = new Store({ endpoint: double.endpoint, region: 'test-1', bucket: 'copies', pathStyle: false, credentials: CREDENTIALS, ca: double.ca });
        try {
            await store.put('k', Buffer.from('k'));
            assert.deepEqual(double.asked.map((a) => a.path), ['/k']);
        } finally {
            store.close();
            await double.close();
        }
    });
});
