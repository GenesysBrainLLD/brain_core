// The real model's weights as the CI job fetches them: at the pinned revision, every file checked against the size and
// the sha256 the manifest gives before it takes its place, a file already right kept, a wrong one fetched again, and a
// fetch that does not give the pinned bytes an error that names the file and leaves nothing in its place. Served here
// by a server of the suite's own on the loopback, the Hub's paths and a redirect as the Hub answers: no network.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ATTEMPTS, MANIFEST, backoff, cacheKey, ensureWeights, readWeights, type Weights } from './weights.ts';

const REPO = join(import.meta.dirname, '../..');
const REVISION = 'e40819b10177c9b9cdea62a3ece5cfdebd921e01';
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

/** The Hub, as far as the job reads it: `/<model>/resolve/<revision>/<path>`, a large file behind a redirect. */
async function hub(files: Record<string, Buffer>): Promise<{
    base: string; requests: string[]; serve: Record<string, Buffer>; refuse: { status: number; times: number; retryAfter?: string }[]; close: () => Promise<void>;
}> {
    const requests: string[] = [];
    const serve = { ...files };
    // The answers the Hub gives before it serves: a rate limit, a server's error; each once, in order.
    const refuse: { status: number; times: number; retryAfter?: string }[] = [];
    const server = createServer((req, res) => {
        requests.push(req.url ?? '');
        const first = refuse[0];
        if (first !== undefined && first.times > 0) {
            first.times -= 1;
            if (first.times === 0) refuse.shift();
            res.writeHead(first.status, first.retryAfter === undefined ? {} : { 'retry-after': first.retryAfter, 'ratelimit': 'limit=1, remaining=0, reset=7' }).end();
            return;
        }
        const redirected = /^\/cdn\/(.+)$/.exec(req.url ?? '');
        const m = /^\/org\/model\/resolve\/([0-9a-f]{40})\/(.+)$/.exec(req.url ?? '');
        if (m !== null && m[1] === REVISION && m[2] === 'model.safetensors') {
            res.writeHead(302, { location: `/cdn/${m[2]}` }).end();
            return;
        }
        const path = redirected?.[1] ?? (m !== null && m[1] === REVISION ? decodeURIComponent(m[2]!) : undefined);
        const body = path === undefined ? undefined : serve[path];
        if (body === undefined) {
            res.writeHead(404).end();
            return;
        }
        res.writeHead(200, { 'content-length': body.length }).end(body);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    return { base: `http://127.0.0.1:${port}`, requests, serve, refuse, close: () => new Promise((resolve) => server.close(() => resolve())) };
}

const FILES = { 'config.json': Buffer.from('{"a":1}\n'), 'encoder_config/config.json': Buffer.from('{"b":2}\n'), 'model.safetensors': Buffer.alloc(70_000, 7) };
const WEIGHTS: Weights = {
    model: 'org/model', revision: REVISION,
    files: Object.entries(FILES).map(([path, body]) => ({ path, bytes: body.length, sha256: sha(body) })), manifest: MANIFEST,
};

test('every file fetched at the pinned revision, the large one through its redirect, then kept; a wrong file on disk fetched again', async () => {
    const h = await hub(FILES);
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gold-weights-')));
    try {
        assert.deepEqual(await ensureWeights(WEIGHTS, dir, { hub: h.base, log: () => {} }), WEIGHTS.files.map((f) => ({ path: f.path, how: 'fetched' })));
        assert.deepEqual(h.requests, [`/org/model/resolve/${REVISION}/config.json`, `/org/model/resolve/${REVISION}/encoder_config/config.json`,
            `/org/model/resolve/${REVISION}/model.safetensors`, '/cdn/model.safetensors']);
        for (const f of WEIGHTS.files) assert.equal(sha(readFileSync(join(dir, f.path))), f.sha256, f.path);
        h.requests.length = 0;
        assert.deepEqual(await ensureWeights(WEIGHTS, dir, { hub: h.base, log: () => {} }), WEIGHTS.files.map((f) => ({ path: f.path, how: 'kept' })));
        assert.deepEqual(h.requests, [], 'nothing fetched when every file is right');
        // The same size and other bytes, then another size: each fetched again, and only it.
        writeFileSync(join(dir, 'config.json'), '{"a":2}\n');
        writeFileSync(join(dir, 'encoder_config/config.json'), 'x');
        assert.deepEqual((await ensureWeights(WEIGHTS, dir, { hub: h.base, log: () => {} })).map((d) => d.how), ['fetched', 'fetched', 'kept']);
    } finally {
        await h.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a fetch that does not give the pinned bytes is an error naming the file, and leaves nothing in its place; a file the Hub does not hold, too', async () => {
    const h = await hub(FILES);
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gold-weights-')));
    try {
        h.serve['encoder_config/config.json'] = Buffer.from('{"b":3}\n');
        await assert.rejects(ensureWeights(WEIGHTS, dir, { hub: h.base, log: () => {} }),
            new RegExp(`^Error: encoder_config/config\\.json: fetched 8 bytes of sha256 [0-9a-f]{64}, where ${MANIFEST.replace(/[./]/g, '\\$&')} pins 8 bytes of ${WEIGHTS.files[1]!.sha256}$`));
        assert.deepEqual([existsSync(join(dir, 'encoder_config/config.json')), existsSync(join(dir, 'encoder_config/config.json.part'))], [false, false]);
        delete h.serve['encoder_config/config.json'];
        await assert.rejects(ensureWeights(WEIGHTS, dir, { hub: h.base, log: () => {} }), /^Error: encoder_config\/config\.json: http:\/\/127\.0\.0\.1:\d+\/org\/model\/resolve\/e40819b1[0-9a-f]+\/encoder_config\/config\.json answered 404$/);
        // The control: the right bytes again, every file in place.
        h.serve['encoder_config/config.json'] = FILES['encoder_config/config.json'];
        assert.deepEqual((await ensureWeights(WEIGHTS, dir, { hub: h.base, log: () => {} })).map((d) => d.how), ['kept', 'fetched', 'fetched']);
    } finally {
        await h.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('the manifest as the job reads it: a revision that is a commit, relative paths, each file\'s size and sha256; the cache\'s key the weights\' alone', () => {
    const manifest = readFileSync(join(REPO, MANIFEST), 'utf8');
    const pinned = readWeights(manifest, MANIFEST);
    assert.equal(pinned.revision, REVISION);
    assert.equal(pinned.files.find((f) => f.path === 'model.safetensors')?.bytes, 1_228_421_964);
    const parsed = JSON.parse(manifest) as Record<string, unknown>;
    for (const [what, change] of [
        ['a branch', { revision: 'main' }], ['no files', { files: [] }], ['a path out of the directory', { files: [{ path: '../x', sha256: 'a'.repeat(64), bytes: 1 }] }],
        ['an absolute path', { files: [{ path: '/x', sha256: 'a'.repeat(64), bytes: 1 }] }], ['no sha256', { files: [{ path: 'x', sha256: 'abc', bytes: 1 }] }],
        ['no size', { files: [{ path: 'x', sha256: 'a'.repeat(64) }] }],
    ] as const) {
        assert.throws(() => readWeights(JSON.stringify({ ...parsed, ...change }), MANIFEST), new RegExp(`^Error: ${MANIFEST.replace(/[./]/g, '\\$&')}: `), what);
    }
    const key = cacheKey(pinned);
    assert.match(key, new RegExp(`^ner-weights-${REVISION}-[0-9a-f]{16}$`));
    const relabelled = { ...parsed, threshold: 0.5, labelsVersion: 'cat0', labels: [['person name', 'person', 0.5]] };
    assert.equal(cacheKey(readWeights(JSON.stringify(relabelled), MANIFEST)), key, 'a label, its threshold or the labels\' version changed fetches nothing again');
    const other = { ...parsed, files: (parsed.files as { sha256: string }[]).map((f, i) => (i === 0 ? { ...f, sha256: 'b'.repeat(64) } : f)) };
    assert.notEqual(cacheKey(readWeights(JSON.stringify(other), MANIFEST)), key, 'another file is another key');
});

test('the judge\'s manifest as the fetch reads it: its model at a commit, every file of its weights with its size and sha256, each refusal naming that manifest', async () => {
    const judge = 'services/masker/judge-runtime/model.json';
    const pinned = readWeights(readFileSync(join(REPO, judge), 'utf8'), judge);
    assert.deepEqual([pinned.model, pinned.revision, pinned.files.length, pinned.manifest], ['mlx-community/Qwen3.5-4B-MLX-4bit', '32f3e8ecf65426fc3306969496342d504bfa13f3', 12, judge]);
    assert.equal(pinned.files.find((f) => f.path === 'model.safetensors')?.bytes, 3_034_300_695);
    assert.throws(() => readWeights(JSON.stringify({ ...pinned, revision: 'main' }), judge), /^Error: services\/masker\/judge-runtime\/model\.json: the revision is no commit$/);
    const h = await hub(FILES);
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gold-weights-')));
    try {
        h.serve['config.json'] = Buffer.from('{"a":9}\n');
        await assert.rejects(ensureWeights({ ...WEIGHTS, manifest: judge }, dir, { hub: h.base, log: () => {} }),
            /^Error: config\.json: fetched 8 bytes of sha256 [0-9a-f]{64}, where services\/masker\/judge-runtime\/model\.json pins 8 bytes of [0-9a-f]{64}$/);
    } finally {
        await h.close();
        rmSync(dir, { recursive: true, force: true });
    }
});

test('@lesson the Hub\'s 429 and its servers\' errors are tried again after the wait the answer names, else 5 s doubling, at most 120 s; a 404 is not', async () => {
    // The Hub limits anonymous downloads, and a runner shares its address: the weights can be answered 429 while the
    // small files come through. The waits are recorded, never waited.
    assert.deepEqual([1, 2, 3, 6, 7].map((n) => backoff(n, null)), [5_000, 10_000, 20_000, 120_000, 120_000]);
    assert.deepEqual([backoff(1, '7'), backoff(3, ' 30 '), backoff(1, '999'), backoff(2, 'Wed, 21 Oct 2026 07:28:00 GMT')], [7_000, 30_000, 120_000, 10_000]);
    const h = await hub(FILES);
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gold-weights-')));
    try {
        const waits: number[] = [];
        const lines: string[] = [];
        const fetching = { hub: h.base, wait: async (ms: number) => { waits.push(ms); }, log: (line: string) => lines.push(line) };
        h.refuse.push({ status: 429, times: 2, retryAfter: '7' }, { status: 503, times: 1 });
        assert.deepEqual((await ensureWeights(WEIGHTS, dir, fetching)).map((d) => d.how), ['fetched', 'fetched', 'fetched']);
        assert.deepEqual(waits, [7_000, 7_000, 20_000], 'the named wait twice, then the third attempt\'s own');
        assert.equal(lines.length, 3);
        assert.match(lines[0]!, /\/config\.json answered 429 \(retry-after: 7; ratelimit: limit=1, remaining=0, reset=7\): attempt 1 of 8, again in 7 s$/);
        assert.match(lines[2]!, /answered 503: attempt 3 of 8, again in 20 s$/);
        // A limit that never lifts: every attempt, then the last answer, named.
        rmSync(join(dir, 'config.json'));
        waits.length = 0;
        h.refuse.push({ status: 429, times: ATTEMPTS, retryAfter: '1' });
        await assert.rejects(ensureWeights(WEIGHTS, dir, fetching), /^Error: config\.json: .*\/config\.json answered 429$/);
        assert.equal(waits.length, ATTEMPTS - 1);
        // The control: a 404 is the answer, at once.
        waits.length = 0;
        delete h.serve['config.json'];
        await assert.rejects(ensureWeights(WEIGHTS, dir, fetching), /answered 404$/);
        assert.deepEqual(waits, []);
    } finally {
        await h.close();
        rmSync(dir, { recursive: true, force: true });
    }
});
