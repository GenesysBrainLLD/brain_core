// The watch's probes on doubles of the suite's own (probes.ts): a part's path answered 200 or not, over HTTP and over TLS as a client
// verifies it, its certificate's end read in the same handshake and one a client refuses said by why, a Postgres server's first byte asked
// before any user is named, the certificates of a file and the masker's key certificates' ends, the host's memory, a GPU driver's answer, a
// runtime's health on its socket.
//
// @lesson -- red where a probe calls a part up that does not answer 200 or whose certificate a client refuses, refuses one a client takes,
// reads a later end of a chain, names a user to the pooler, or takes a driver's answer of another form; where its bound is not five seconds
// or outlives its answer, a URL that names no port is asked at another than its scheme's, an address is sent as a server's name, a runtime's
// answer is cut, a body past its bound is kept, or a failure is said by anything but its code: an error's words or an answer's bytes.

import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { Agent as HttpAgent, createServer as createHttpServer, type Server } from 'node:http';
import { Agent as HttpsAgent, createServer as createHttpsServer, get as httpsGet } from 'node:https';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { certify, mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { keyPem, testIdentity, type CertificateTerms, type TestIdentity } from '../../packages/masker-wire/src/testing/certificates.ts';
import { maintenanceUrl } from '../../services/core/src/repositories/testing/scratchDatabase.ts';
import {
    certificatesFileExpiry, failureOf, gpusOf, keyCertificatesExpiry, memoryOf, PROBE_FAILURES, probeHttp, probePostgres, probeRuntime, readGpus,
} from './probes.ts';
import { closedPort } from './testing/closedPort.ts';
import { trusting } from './testing/trusting.ts';

const listening = (server: Server | ReturnType<typeof createNetServer>, at: string | number = 0): Promise<number> =>
    new Promise((resolve) => { server.listen(at as number, ...(typeof at === 'number' ? ['127.0.0.1'] : []), () => resolve(typeof at === 'number' ? (server.address() as AddressInfo).port : 0)); });

/** A server over TLS that answers 200 under a certificate and what stands above it in its chain, closed after the lesson: its address, and each request it received. */
async function served(t: TestContext, own: TestIdentity, ...above: readonly TestIdentity[]): Promise<{ readonly url: string; readonly seen: unknown[] }> {
    const seen: unknown[] = [];
    const server = createHttpsServer({ key: keyPem(own), cert: [own, ...above].map((identity) => identity.certificate).join('') }, (request, response) => {
        seen.push((request.socket as import('node:tls').TLSSocket & { servername?: string }).servername);
        response.writeHead(200).end();
    });
    t.after(() => { server.close(); });
    return { url: `https://127.0.0.1:${await listening(server)}/ready`, seen };
}

test('@lesson a part is up where its path answers 200, over HTTP or TLS; over TLS, verified as a client verifies it, its certificate\'s end, the leaf\'s', async (t) => {
    const seen: string[] = [];
    const plain = createHttpServer((request, response) => {
        seen.push(`${request.headers.host} ${request.url}`);
        response.writeHead(request.url === '/ready' ? 200 : 503).end('{"certificates":[]}');
    });
    const port = await listening(plain);
    const authority = testIdentity({ commonName: 'TEST watch authority' });
    trusting(t, authority);
    const own = testIdentity({ commonName: 'TEST watch core', dnsName: 'core.test', issuer: authority, notAfter: '310506070809Z' });
    const secure = createHttpsServer({ key: keyPem(own), cert: `${own.certificate}${authority.certificate}` }, (request, response) => {
        seen.push(`${request.headers.host} ${request.url} ${(request.socket as import('node:tls').TLSSocket & { servername?: string }).servername}`);
        response.writeHead(200).end();
    });
    const securePort = await listening(secure);
    try {
        assert.deepEqual(await probeHttp({ url: `http://127.0.0.1:${port}/ready`, keep: 100 }), { ok: true, status: 200, body: '{"certificates":[]}' });
        assert.deepEqual(await probeHttp({ url: `http://127.0.0.1:${port}/other` }), { ok: false, status: 503, why: 'status' });
        const tls = await probeHttp({ url: `https://127.0.0.1:${securePort}/v1/masker/certificates`, name: 'core.test' });
        assert.deepEqual(tls, { ok: true, status: 200, expiresAt: '2031-05-06T07:08:09.000Z' }, 'the leaf\'s end, not its authority\'s');
        assert.ok(seen.includes(`core.test /v1/masker/certificates core.test`), 'the public name asked in the handshake and the request');
        assert.deepEqual(await probeHttp({ url: `http://127.0.0.1:${await closedPort(t)}/ready` }), { ok: false, why: 'refused' });
        const silent = createNetServer(() => {});
        const silentPort = await listening(silent);
        assert.deepEqual(await probeHttp({ url: `http://127.0.0.1:${silentPort}/ready`, ms: 300 }), { ok: false, why: 'timeout' });
        silent.close();
    } finally {
        plain.close();
        secure.close();
    }
});

test('@lesson the pooler and the database are asked their first byte alone, before any user is named; any other answer is no answer', async () => {
    const asked: Buffer[] = [];
    const server = createNetServer((socket) => socket.on('data', (chunk) => { asked.push(chunk); socket.write('N'); }));
    const port = await listening(server);
    const http = createHttpServer((_q, r) => r.writeHead(400).end());
    const httpPort = await listening(http);
    try {
        assert.deepEqual(await probePostgres('127.0.0.1', port), { ok: true });
        assert.deepEqual(asked, [Buffer.from([0, 0, 0, 8, 4, 210, 22, 47])], 'an SSLRequest, eight bytes, no startup message');
        assert.deepEqual(await probePostgres('127.0.0.1', httpPort), { ok: false, why: 'malformed' });
        const url = new URL(maintenanceUrl());
        assert.deepEqual(await probePostgres(url.hostname, Number(url.port || 5432)), { ok: true }, 'the suites\' own cluster');
    } finally {
        server.close();
        http.close();
    }
});

test('@lesson a file\'s certificates end at the earliest of them; the masker\'s key certificates at the earliest `exp` their document says', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gb-watch-'));
    try {
        const ca = testIdentity({ commonName: 'TEST ca', notAfter: '300101000000Z' });
        const leaf = testIdentity({ commonName: 'masker', issuer: ca, notAfter: '280203040506Z' });
        writeFileSync(join(dir, 'chain.pem'), `${leaf.certificate}${ca.certificate}`);
        writeFileSync(join(dir, 'empty.pem'), 'nothing\n');
        assert.deepEqual(certificatesFileExpiry(join(dir, 'chain.pem')), { ok: true, expiresAt: '2028-02-03T04:05:06.000Z' });
        assert.deepEqual(certificatesFileExpiry(join(dir, 'empty.pem')), { ok: false, why: 'malformed' });
        assert.deepEqual(certificatesFileExpiry(join(dir, 'none.pem')), { ok: false, why: 'unresolved' });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
    const anchor = mintTestAnchor();
    const key = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey;
    const certificates = [2_000_000_000, 1_900_000_000].map((exp) => certify(anchor.principal, key(), { env: 'dev', use: 'reply-sign-p256', ver: 1, nbf: 1_800_000_000, exp }));
    assert.deepEqual(keyCertificatesExpiry(JSON.stringify({ certificates })), { ok: true, expiresAt: new Date(1_900_000_000_000).toISOString() });
    assert.deepEqual(keyCertificatesExpiry(JSON.stringify({ certificates: [] })), { ok: false, why: 'malformed' });
    assert.deepEqual(keyCertificatesExpiry('<html>'), { ok: false, why: 'malformed' });
});

test('the host\'s memory as its kernel counts it; the GPUs as the driver\'s query answers, any other form refused', async () => {
    assert.deepEqual(memoryOf('MemTotal:       65536000 kB\nMemFree:  100 kB\nMemAvailable:   32768000 kB\n'), { bytes: 65_536_000 * 1024, free: 32_768_000 * 1024 });
    assert.equal(memoryOf('MemTotal: 1 kB\n'), null);
    assert.deepEqual(gpusOf('0, NVIDIA RTX PRO 4000, 20480, 24467, 51, 7\n'), [{ index: 0, name: 'NVIDIA RTX PRO 4000', memoryUsed: 20_480, memoryTotal: 24_467, temperature: 51, utilization: 7 }]);
    assert.throws(() => gpusOf('0, X, [N/A], 24467, 51, 7\n'));
    const dir = mkdtempSync(join(tmpdir(), 'gb-watch-'));
    try {
        const driver = join(dir, 'nvidia-smi');
        writeFileSync(driver, `#!/bin/sh\n[ "$1" = "--query-gpu=index,name,memory.used,memory.total,temperature.gpu,utilization.gpu" ] && [ "$2" = "--format=csv,noheader,nounits" ] || exit 9\necho '0, TEST GPU, 100, 1000, 40, 0'\n`);
        chmodSync(driver, 0o755);
        assert.deepEqual(await readGpus(driver), { gpus: [{ index: 0, name: 'TEST GPU', memoryUsed: 100, memoryTotal: 1000, temperature: 40, utilization: 0 }] });
        assert.deepEqual(await readGpus(join(dir, 'missing')), { why: 'unresolved' });
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a runtime is up where its socket answers GET /health 200, as the masker\'s pod probes it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gbw-'));
    let status = 200;
    const runtime = createHttpServer((request, response) => response.writeHead(request.url === '/health' ? status : 404).end('{}'));
    const socket = join(dir, 'ner.sock');
    await listening(runtime, socket);
    try {
        assert.deepEqual(await probeRuntime(socket), { ok: true, status: 200 });
        status = 503;
        assert.deepEqual(await probeRuntime(socket), { ok: false, status: 503, why: 'status' });
        assert.deepEqual(await probeRuntime(join(dir, 'judge.sock')), { ok: false, why: 'unresolved' });
    } finally {
        runtime.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

const payloadOf = (claims: string): string => `${Buffer.from(claims).toString('base64url')}.c2ln`;

test('@lesson a probe\'s body kept whole to its bound over pieces, none past it; its bound of time its own; a body cut short a failure; a first byte S or N alone', async (t) => {
    const pieces = ['ABCD', 'EFGHIJKLMNOP', '0123456789'];
    const chunked = createHttpServer((_req, res) => {
        res.writeHead(200, { 'content-type': 'text/plain' });
        let i = 0;
        const next = (): void => { if (i < pieces.length) { res.write(pieces[i]); i += 1; setTimeout(next, 30); } else res.end(); };
        next();
    });
    const cut = createHttpServer((req, res) => { res.writeHead(200, { 'content-length': '100' }); res.write('ten bytes!'); setTimeout(() => req.socket.destroy(), 30); });
    const silent = createNetServer(() => undefined);
    const answers = (byte: number) => createNetServer((socket) => socket.once('data', () => socket.write(Buffer.from([byte]))));
    const [s, n, closing] = [answers(0x53), answers(0x4e), createNetServer((socket) => socket.end())];
    const ports = await Promise.all([chunked, cut, silent, s, n, closing].map((server) => listening(server)));
    const [chunkedPort, cutPort, silentPort, sPort, nPort, closingPort] = ports as [number, number, number, number, number, number];
    try {
        assert.deepEqual(await probeHttp({ url: `http://127.0.0.1:${chunkedPort}/`, keep: 26 }), { ok: true, status: 200, body: 'ABCDEFGHIJKLMNOP0123456789' });
        assert.deepEqual(await probeHttp({ url: `http://127.0.0.1:${chunkedPort}/`, keep: 25 }), { ok: true, status: 200, body: null }, 'a byte past its bound: none of it');
        const answer = await probeHttp({ url: `http://127.0.0.1:${cutPort}/` });
        assert.deepEqual([answer.ok, answer.why], [false, 'reset']);
        const started = Date.now();
        assert.deepEqual(await probeHttp({ url: `http://127.0.0.1:${silentPort}/`, ms: 200 }), { ok: false, why: 'timeout' });
        assert.ok(Date.now() - started < 2_000, 'its own bound, not the default\'s');
        assert.deepEqual(await probePostgres('127.0.0.1', sPort), { ok: true });
        assert.deepEqual(await probePostgres('127.0.0.1', nPort), { ok: true });
        assert.deepEqual(await probePostgres('127.0.0.1', silentPort, 200), { ok: false, why: 'timeout' });
        const quick = Date.now();
        assert.deepEqual(await probePostgres('127.0.0.1', closingPort, 5_000), { ok: false, why: 'closed' });
        assert.ok(Date.now() - quick < 2_000, 'a server that closes is said at once');
        assert.deepEqual(await probePostgres('127.0.0.1', await closedPort(t)), { ok: false, why: 'refused' });
    } finally {
        for (const server of [chunked, cut, silent, s, n, closing]) server.close();
        chunked.closeAllConnections();
        cut.closeAllConnections();
    }
});

test('@lesson the key certificates\' document of every form a client meets: objects or compact, other forms passed over, an exp not finite none', () => {
    const exp = (seconds: number | string): string => payloadOf(JSON.stringify({ exp: seconds }));
    assert.deepEqual(keyCertificatesExpiry(JSON.stringify({ certificates: [{ certificate: exp(1_800_000_000) }, exp(1_900_000_000)] })),
        { ok: true, expiresAt: new Date(1_800_000_000_000).toISOString() });
    for (const certificates of [[42], ['one'], ['a.b.c'], [exp('1800000000')], [payloadOf('{"exp": 1e400}')]]) {
        assert.deepEqual(keyCertificatesExpiry(JSON.stringify({ certificates })), { ok: false, why: 'malformed' }, JSON.stringify(certificates));
    }
    for (const document of ['{}', 'null', 'TEST remote words', JSON.stringify({ certificates: [payloadOf('TEST remote words')] })]) {
        assert.deepEqual(keyCertificatesExpiry(document), { ok: false, why: 'malformed' }, document);
    }
    assert.equal(memoryOf('MemAvailable:    1024 kB\n'), null, 'no total, no reading');
    for (const csv of ['0, RTX, , 24000, 40, 5', '0, RTX, 1e3, 24000, 40, 5']) assert.throws(() => gpusOf(csv), /not the query's/, csv);
});

test('@lesson the GPUs read where the driver answers none or another form, and a runtime that stays silent, each its own reason at its bound', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-probes-'));
    const runtime = createNetServer(() => undefined);
    try {
        const command = (output: string): string => {
            const path = join(root, `driver-${output.length}`);
            writeFileSync(path, `#!/bin/sh\nprintf '%s' '${output}'\n`);
            chmodSync(path, 0o700);
            return path;
        };
        assert.deepEqual(await readGpus(command('')), { why: 'malformed' });
        assert.deepEqual(await readGpus(command('junk')), { why: 'malformed' });
        const socket = join(root, 'r.sock');
        await listening(runtime, socket);
        const started = Date.now();
        assert.deepEqual(await probeRuntime(socket, 200), { ok: false, why: 'timeout' });
        assert.ok(Date.now() - started < 2_000);
    } finally {
        runtime.close();
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a probe given no bound of its own waits five seconds for its answer, no less and no more', async (t) => {
    const silent = createNetServer(() => undefined);
    const port = await listening(silent);
    t.mock.timers.enable({ apis: ['setTimeout'] });
    try {
        const answer = probePostgres('127.0.0.1', port);
        const now = (): Promise<unknown> => Promise.race([answer, new Promise((resolve) => setImmediate(() => resolve('waiting')))]);
        t.mock.timers.tick(4_999);
        assert.equal(await now(), 'waiting');
        t.mock.timers.tick(1);
        assert.deepEqual(await now(), { ok: false, why: 'timeout' }, 'at five seconds');
    } finally {
        t.mock.timers.runAll();
        silent.close();
    }
});

test('@lesson a driver that fails is said by its exit status alone, none of its words; one that outlives its bound by its timeout', async () => {
    const root = mkdtempSync(join(tmpdir(), 'gb-probes-'));
    try {
        const driver = join(root, 'nvidia-smi');
        writeFileSync(driver, '#!/bin/sh\necho "TEST remote words on its output"\necho "TEST remote words: NVIDIA-SMI has failed" >&2\nexit 9\n');
        chmodSync(driver, 0o700);
        assert.deepEqual(await readGpus(driver), { why: 'status', status: 9 });
        const slow = join(root, 'slow');
        writeFileSync(slow, '#!/bin/sh\nexec sleep 5\n');
        chmodSync(slow, 0o700);
        assert.deepEqual(await readGpus(slow, 200), { why: 'timeout' });
    } finally {
        rmSync(root, { recursive: true, force: true });
    }
});

test('@lesson a probe that has its answer leaves no timer of its bound behind, over HTTP or to the pooler', async () => {
    const timers = (): number => process.getActiveResourcesInfo().filter((resource) => resource === 'Timeout').length;
    const plain = createHttpServer((_request, response) => response.writeHead(200).end());
    const pooler = createNetServer((socket) => socket.once('data', () => socket.write('S')));
    const [port, poolerPort] = await Promise.all([listening(plain), listening(pooler)]);
    try {
        for (const probe of [() => probeHttp({ url: `http://127.0.0.1:${port}/ready` }), () => probePostgres('127.0.0.1', poolerPort)]) {
            const before = timers();
            assert.equal((await probe()).ok, true);
            assert.equal(timers(), before, 'its bound cleared with its answer');
        }
    } finally {
        plain.close();
        pooler.close();
    }
});

test('@lesson a URL that names no port is asked at its scheme\'s own, 80 over HTTP and 443 over TLS', async (t) => {
    const gonePort = await closedPort(t);
    const ports: unknown[] = [];
    for (const agent of [HttpAgent.prototype, HttpsAgent.prototype]) {
        const connect = agent.createConnection;
        t.mock.method(agent, 'createConnection', function (this: HttpAgent, ...[options, callback]: Parameters<HttpAgent['createConnection']>) {
            ports.push(options.port);
            return connect.call(this, { ...options, port: gonePort }, callback);
        });
    }
    assert.deepEqual(await probeHttp({ url: 'http://127.0.0.1/ready' }), { ok: false, why: 'refused' });
    assert.deepEqual(await probeHttp({ url: 'https://127.0.0.1/ready' }), { ok: false, why: 'refused' });
    assert.deepEqual(ports, [80, 443]);
});

test('@lesson a part probed at its address is asked no server name in the handshake, as RFC 6066 has it, its certificate held to that address, or to the one the probe is given', async (t) => {
    const authority = testIdentity({ commonName: 'TEST watch address authority' });
    trusting(t, authority);
    const [end, notAfter] = ['2031-05-06T07:08:09.000Z', '310506070809Z'];
    const own = await served(t, testIdentity({ commonName: 'TEST watch address', ipAddress: '127.0.0.1', issuer: authority, notAfter }));
    const other = await served(t, testIdentity({ commonName: 'TEST watch other address', ipAddress: '192.0.2.1', issuer: authority, notAfter }));
    assert.deepEqual(await probeHttp({ url: own.url }), { ok: true, status: 200, expiresAt: end });
    assert.deepEqual(own.seen, [false], 'no name where the probe asks an address');
    assert.deepEqual(await probeHttp({ url: other.url }), { ok: false, why: 'certificate_name', expiresAt: end });
    // The address given in the place of the URL's, as a public one before an address of the cluster.
    assert.deepEqual(await probeHttp({ url: own.url, name: '192.0.2.1' }), { ok: false, why: 'certificate_name', expiresAt: end });
    assert.deepEqual(await probeHttp({ url: other.url, name: '192.0.2.1' }), { ok: true, status: 200, expiresAt: end });
});

const [ROOT, STRANGER] = [testIdentity({ commonName: 'TEST watch root' }), testIdentity({ commonName: 'TEST watch stranger' })];
const between = (commonName: string, issuer: TestIdentity, terms: Partial<CertificateTerms> = {}) => testIdentity({ commonName: `TEST watch ${commonName}`, issuer, authority: true, ...terms });
const [ABOVE, ENDED] = [between('intermediate', ROOT), between('ended intermediate', ROOT, { notAfter: '210101000000Z' })];
const [STRANGERS, STRANGERS_ENDED] = [between('stranger intermediate', STRANGER), between('stranger ended intermediate', STRANGER, { notAfter: '210101000000Z' })];
const leaf = (commonName: string, terms: Partial<CertificateTerms> = {}) => testIdentity({ commonName: `TEST watch ${commonName}`, dnsName: 'core.test', issuer: ROOT, ...terms });
/** What a client of this Node's gets at the name core.test, verifying by its defaults: the answer's status, or its error's code. */
const plainly = (url: string): Promise<unknown> => new Promise((resolve) => {
    httpsGet(url, { servername: 'core.test', agent: false }, (answer) => { answer.resume(); resolve(answer.statusCode); }).on('error', (error: NodeJS.ErrnoException) => { resolve(error.code); });
});
/** Certificates a client that trusts ROOT refuses, asked by the name core.test: what each is, why it is refused, it and what its server sends above it. */
const REFUSED: ReadonlyArray<readonly [string, { readonly why: string; readonly expiresAt?: string }, TestIdentity, ...TestIdentity[]]> = [
    ['of another name', { why: 'certificate_name', expiresAt: '2031-05-06T07:08:09.000Z' }, leaf('other', { dnsName: 'other.test', notAfter: '310506070809Z' })],
    ['past its end', { why: 'certificate_expired' }, leaf('ended', { notAfter: '210101000000Z' })],
    ['under an intermediate past its end', { why: 'certificate_expired' }, leaf('under an ended one', { issuer: ENDED }), ENDED],
    ['before its beginning', { why: 'certificate_not_yet_valid' }, leaf('early', { notBefore: '480101000000Z' })],
    ['of an authority not trusted, its chain whole', { why: 'certificate_authority' }, leaf('strange', { issuer: STRANGER }), STRANGER],
    ['of an authority not trusted, its intermediate sent', { why: 'certificate_authority' }, leaf('strange below', { issuer: STRANGERS }), STRANGERS],
    ['of an authority not trusted, alone', { why: 'certificate_authority' }, leaf('strange alone', { issuer: STRANGER })],
    ['signed by itself', { why: 'certificate_authority' }, testIdentity({ commonName: 'TEST watch itself', dnsName: 'core.test', authority: false })],
    ['whose chain comes without its intermediate', { why: 'certificate_authority' }, leaf('short', { issuer: ABOVE })],
    ['of an authority that has a trusted one\'s name and another key, as one made again', { why: 'certificate_authority' }, leaf('made again', { signedBy: STRANGER.key })],
    ['of a client\'s use alone', { why: 'certificate_refused' }, leaf('client', { usage: 'clientAuth' })],
    ['with a critical extension no client knows', { why: 'certificate_refused' }, leaf('critical', { critical: '1.2.3.4.5' })],
    // Two at once, one said: its own dates before its authority, its authority before its name and, its root not sent, before an
    // intermediate's dates.
    ['past its end and of an authority not trusted', { why: 'certificate_expired' }, leaf('ended strange', { issuer: STRANGER, notAfter: '210101000000Z' })],
    ['past its end and of another name', { why: 'certificate_expired' }, leaf('ended other', { dnsName: 'other.test', notAfter: '210101000000Z' })],
    ['of another name and of an authority not trusted', { why: 'certificate_authority' }, leaf('strange other', { dnsName: 'other.test', issuer: STRANGER })],
    ['under an intermediate past its end of an authority not trusted', { why: 'certificate_authority' }, leaf('under a strange ended one', { issuer: STRANGERS_ENDED }), STRANGERS_ENDED],
];
for (const [what, failure, own, ...above] of REFUSED) test(`@lesson a certificate ${what} is refused, as a client refuses it, and said by why, its end where the refusal hands it; nothing is asked under it`, async (t) => {
    trusting(t, ROOT);
    const { url, seen } = await served(t, own, ...above);
    assert.deepEqual([await probeHttp({ url, name: 'core.test' }), seen], [{ ok: false, ...failure }, []]);
    assert.equal(failureOf({ code: await plainly(url) }).why, failure.why, 'a client\'s own reason');
});

test('@lesson a certificate a client takes is taken: its intermediate sent, a name of a wildcard, one asked in capitals; of an authority of the installation\'s own, once this process is given it', async (t) => {
    trusting(t, ROOT);
    const answered = { ok: true, status: 200, expiresAt: '2049-01-01T00:00:00.000Z' };
    const whole = await served(t, leaf('whole', { issuer: ABOVE }), ABOVE);
    const wild = await served(t, leaf('wildcard', { dnsName: '*.installation.test' }));
    const installation = await served(t, leaf('installation', { issuer: STRANGERS }), STRANGERS);
    assert.deepEqual([await probeHttp({ url: whole.url, name: 'core.test' }), await plainly(whole.url)], [answered, 200]);
    assert.deepEqual(await probeHttp({ url: wild.url, name: 'CORE.installation.test' }), answered);
    assert.deepEqual(await probeHttp({ url: installation.url, name: 'core.test' }), { ok: false, why: 'certificate_authority' });
    trusting(t, STRANGER);
    assert.deepEqual(await probeHttp({ url: installation.url, name: 'core.test' }), answered);
});

test('@lesson a runtime\'s answer is read to its end, so that its socket is let go at once, not held to the probe\'s bound', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'gbw-'));
    let whole: Promise<boolean> = Promise.resolve(false);
    const runtime = createHttpServer((_request, response) => {
        whole = new Promise((resolve) => response.on('close', () => resolve(response.writableFinished)));
        response.writeHead(200).end(Buffer.alloc(4 * 1024 * 1024, '{'));
    });
    const socket = join(dir, 'ner.sock');
    await listening(runtime, socket);
    try {
        assert.deepEqual(await probeRuntime(socket, 1_000), { ok: true, status: 200 });
        assert.equal(await whole, true, 'four MiB of an answer read to their end, not cut at the bound');
    } finally {
        runtime.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson a failure is said by its code\'s kind alone: each code a probe meets its own, a certificate\'s refusal among them, a handshake\'s and an answer\'s parse theirs, any other other', () => {
    const coded = (code: unknown) => failureOf(Object.assign(new Error('TEST remote words'), { code })).why;
    const kinds: Record<string, string> = {
        ECONNREFUSED: 'refused', ETIMEDOUT: 'timeout', ECONNRESET: 'reset', EPIPE: 'reset', ECONNABORTED: 'reset', ENOTFOUND: 'unresolved', EAI_AGAIN: 'unresolved',
        EAI_FAIL: 'unresolved', EAI_NONAME: 'unresolved', ENOENT: 'unresolved', ENOTDIR: 'unresolved', EPROTO: 'tls', ERR_SSL_WRONG_VERSION_NUMBER: 'tls',
        ERR_TLS_HANDSHAKE_TIMEOUT: 'tls', HPE_INVALID_CONSTANT: 'malformed', ERR_CHILD_PROCESS_STDIO_MAXBUFFER: 'too_large', EACCES: 'other',
        constructor: 'other', toString: 'other', 'TEST remote words': 'other', ERR_TLS_CERT_ALTNAME_INVALID: 'certificate_name',
        CERT_HAS_EXPIRED: 'certificate_expired', CERT_NOT_YET_VALID: 'certificate_not_yet_valid', DEPTH_ZERO_SELF_SIGNED_CERT: 'certificate_authority',
        SELF_SIGNED_CERT_IN_CHAIN: 'certificate_authority', UNABLE_TO_GET_ISSUER_CERT: 'certificate_authority', UNABLE_TO_GET_ISSUER_CERT_LOCALLY: 'certificate_authority',
        UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'certificate_authority', CERT_UNTRUSTED: 'certificate_authority', CERT_SIGNATURE_FAILURE: 'certificate_authority',
        UNABLE_TO_DECRYPT_CERT_SIGNATURE: 'certificate_refused', UNABLE_TO_DECODE_ISSUER_PUBLIC_KEY: 'certificate_refused', ERROR_IN_CERT_NOT_BEFORE_FIELD: 'certificate_refused',
        ERROR_IN_CERT_NOT_AFTER_FIELD: 'certificate_refused', CERT_CHAIN_TOO_LONG: 'certificate_refused', PATH_LENGTH_EXCEEDED: 'certificate_refused',
        INVALID_CA: 'certificate_refused', INVALID_PURPOSE: 'certificate_refused', CERT_REJECTED: 'certificate_refused', UNSPECIFIED: 'certificate_refused',
    };
    for (const [code, kind] of Object.entries(kinds)) assert.equal(coded(code), kind, code);
    for (const code of [undefined, null, 9]) assert.equal(coded(code), 'other', String(code));
    assert.deepEqual([failureOf(null), failureOf('TEST remote words')], [{ why: 'other' }, { why: 'other' }]);
    for (const kind of Object.values(kinds)) assert.ok((PROBE_FAILURES as readonly string[]).includes(kind), kind);
});

test('@lesson a handshake that fails is tls, an answer not of HTTP malformed, a socket or a file that is not there unresolved: no word of either side', async () => {
    const plain = createHttpServer((_q, r) => r.writeHead(200).end('TEST remote words'));
    const junk = createNetServer((socket) => socket.on('data', () => socket.end('TEST remote words\r\n\r\n')));
    const [plainPort, junkPort] = await Promise.all([listening(plain), listening(junk)]);
    const dir = mkdtempSync(join(tmpdir(), 'gb-probes-'));
    try {
        assert.deepEqual(await probeHttp({ url: `https://127.0.0.1:${plainPort}/` }), { ok: false, why: 'tls' });
        assert.deepEqual(await probeHttp({ url: `http://127.0.0.1:${junkPort}/`, keep: 100 }), { ok: false, why: 'malformed' });
        assert.deepEqual(await probeRuntime(join(dir, 'none.sock')), { ok: false, why: 'unresolved' });
        writeFileSync(join(dir, 'garbled.pem'), '-----BEGIN CERTIFICATE-----\nTEST remote words\n-----END CERTIFICATE-----\n');
        assert.deepEqual(certificatesFileExpiry(join(dir, 'garbled.pem')), { ok: false, why: 'malformed' });
    } finally {
        plain.close();
        junk.close();
        rmSync(dir, { recursive: true, force: true });
    }
});
