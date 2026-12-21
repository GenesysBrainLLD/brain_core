// @lesson -- the anchor's hot state, saved so that the floor it keeps never goes down, two runs at once included: a client reads what
// its store holds before it verifies and saves its state merged with the store's, so that one made before another saved a higher floor
// verifies over that floor and never puts it back. Each with its control: clients A and B made, A verifies a certificate of version 3
// and saves, then B, served version 2, refuses it as a rollback, the floor left at 3, a third client refusing it too -- through the
// CLI's store and through a store of the caller's; a single run saves, and a later one refuses version 2; two saves of the CLI's file
// at once -- each read before the other's write, a barrier of the suite's on the file's read, no timer -- keep the higher floor
// whichever writes last; and what the CLI's file reads as when a state is lost: none, an empty file and `{}` are the cold floors, a
// line cut short or a line that is no snapshot is refused, as a state the CLI cannot read. Time is the suite's: the clock is a
// function, the core's certificates the suite's fetch, nothing waits.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import fs, { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { anchorStateFile } from '../../apps/cli/src/profile.ts';
import { certify, mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { GenesysBrain, GenesysBrainError, type AnchorStateStore } from '../../packages/sdk/src/index.ts';
import type { AnchorStateSnapshot } from '../../packages/client/src/anchor.ts';

const ORIGIN = 'https://api.test.example';
const SLOT = 'dev/ingress-p256';
/** The suite's instant, in milliseconds: within every certificate's validity, from 100 s to 1000 s. */
const NOW_MS = 500_000;

/** A state folder of the suite's, removed at the test's end. */
function stateFolder(t: TestContext): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-anchor-state-')));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return dir;
}

/** A TEST anchor and the core of the suite's that serves one certificate of the ingress key at a version, counting its reads. */
function masker() {
    const roots = mintTestAnchor();
    const { publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    let reads = 0;
    const certificate = (ver: number) => certify(roots.principal, publicKey, { env: 'dev', use: 'ingress-p256', ver, nbf: 100, exp: 1000 });
    /** A client of the SDK served version `ver`, keeping its anchor's state in `store`. */
    const client = (ver: number, store: AnchorStateStore) => new GenesysBrain({
        endpoint: ORIGIN, environment: 'dev', anchor: roots.spec, anchorState: store, now: () => NOW_MS, retries: 0, sleep: async () => {},
        fetch: (async (url: string | URL | Request) => {
            if (!String(url).endsWith('/v1/masker/certificates')) throw new Error(`TEST: no request but the certificates' read: ${String(url)}`);
            reads += 1;
            return new Response(JSON.stringify({ certificates: [certificate(ver)] }), { status: 200, headers: { 'content-type': 'application/json' } });
        }) as typeof globalThis.fetch,
    });
    return { client, reads: () => reads };
}

const refusalOf = (call: Promise<unknown>): Promise<unknown> => call.then(() => null, (error: unknown) => error);

/** The sequence that would put the floor back, on `store`: B made before A verifies and saves; B, then a third client, served version 2. */
async function reviewSequence(store: AnchorStateStore, floor: () => number | undefined): Promise<void> {
    const core = masker();
    const a = core.client(3, store);
    const b = core.client(2, store);
    await a.ingressKey();
    assert.equal(floor(), 3, 'A verified version 3 and saved its floor');
    const refused = await refusalOf(b.ingressKey());
    assert.ok(refused instanceof GenesysBrainError && refused.code === 'anchor_rollback', `B, made before A saved, accepted version 2: ${String(refused)}`);
    assert.equal(floor(), 3, 'the floor B leaves');
    const third = await refusalOf(core.client(2, store).ingressKey());
    assert.ok(third instanceof GenesysBrainError && third.code === 'anchor_rollback', `a third client accepted version 2: ${String(third)}`);
    assert.equal(core.reads(), 3, 'the certificates read once a client, no request else');
}

test('the sequence that would put the floor back, through the CLI\'s store: B, made before A saved version 3, refuses version 2; the floor stays 3, and a third client refuses it', async (t) => {
    const dir = stateFolder(t);
    const store = anchorStateFile({ state: dir, config: dir }, 'TEST');
    await reviewSequence(store, () => store.load()?.minVer[SLOT]);
});

test('the sequence that would put the floor back, through a store of the caller\'s that writes whole: the same, the SDK reading the store before it verifies', async () => {
    let held: AnchorStateSnapshot | null = null;
    const memory: AnchorStateStore = { load: () => held, save: (snapshot) => { held = snapshot; } };
    await reviewSequence(memory, () => held?.minVer[SLOT]);
});

test('another\'s save landing while a client verifies, after the client read the store: kept -- the client saves the merge of what the store holds when it saves', async () => {
    let held: AnchorStateSnapshot | null = null;
    let landing: (() => void) | null = null;
    // A store that writes whole; its next read, once `landing` is set, returns what it held, and then the other client's save lands.
    const store: AnchorStateStore = {
        load: () => {
            const read = held;
            const land = landing;
            landing = null;
            land?.();
            return read;
        },
        save: (snapshot) => { held = snapshot; },
    };
    const core = masker();
    const b = core.client(2, store);
    landing = () => { held = { minVer: { [SLOT]: 3 }, revoked: [] }; };
    // B read the store before the other's save, so it verifies version 2 over the floor it read: the race is the stores' to close.
    assert.equal((await b.ingressKey()).kid.length, 43);
    assert.equal(landing, null, 'the other\'s save landed while B verified');
    assert.equal((held as AnchorStateSnapshot | null)?.minVer[SLOT], 3, 'B\'s save kept the floor that landed');
    const later = await refusalOf(core.client(2, store).ingressKey());
    assert.ok(later instanceof GenesysBrainError && later.code === 'anchor_rollback', String(later));
});

test('the control: a single run saves its floor, and a later run refuses version 2, through the CLI\'s store', async (t) => {
    const dir = stateFolder(t);
    const core = masker();
    await core.client(3, anchorStateFile({ state: dir, config: dir }, 'TEST')).ingressKey();
    const later = await refusalOf(core.client(2, anchorStateFile({ state: dir, config: dir }, 'TEST')).ingressKey());
    assert.ok(later instanceof GenesysBrainError && later.code === 'anchor_rollback', String(later));
    // And the version saved, verified again by a later run: no refusal where nothing is rolled back.
    assert.equal((await core.client(3, anchorStateFile({ state: dir, config: dir }, 'TEST')).ingressKey()).kid.length, 43);
});

/** `save` of the store run with `inside` run whole within its read of the file, after the read: both read before either writes. */
function saveWithin(store: AnchorStateStore, path: string, snapshot: AnchorStateSnapshot, inside: () => void): boolean {
    let ran = false;
    let saving = false;
    const original = fs.readFileSync;
    // The barrier: the outer save's read of the file returns what it read, once the inner save ran whole -- the suite's event, no timer.
    fs.readFileSync = function (this: unknown, ...args: Parameters<typeof fs.readFileSync>) {
        const read = (original as (...given: unknown[]) => unknown).apply(this, args);
        if (saving && !ran && String(args[0]) === path) {
            ran = true;
            inside();
        }
        return read;
    } as typeof fs.readFileSync;
    syncBuiltinESMExports();
    try {
        saving = true;
        store.save(snapshot);
        saving = false;
    } finally {
        fs.readFileSync = original;
        syncBuiltinESMExports();
    }
    // A store that does not read before it writes was never inside the barrier: the other save comes after it.
    if (!ran) inside();
    return ran;
}

test('two saves of the CLI\'s file at once, each read before the other\'s write: the higher floor kept, whichever writes last', async (t) => {
    for (const [first, second] of [[3, 2], [2, 3]] as const) {
        const dir = stateFolder(t);
        const path = join(dir, 'anchor-TEST.json');
        const store = anchorStateFile({ state: dir, config: dir }, 'TEST');
        store.save({ minVer: { [SLOT]: 1 }, revoked: [] });
        const ran = saveWithin(store, path, { minVer: { [SLOT]: first }, revoked: [] }, () => store.save({ minVer: { [SLOT]: second }, revoked: [] }));
        assert.equal(store.load()?.minVer[SLOT], 3, `${first} saved while ${second} was: the higher floor kept${ran ? '' : ' (the save read nothing before it wrote)'}`);
        assert.ok(ran, 'the save reads what the file holds before it writes');
    }
    // A revocation is kept the same way: the union of both saves.
    const dir = stateFolder(t);
    const store = anchorStateFile({ state: dir, config: dir }, 'TEST');
    const [one, two] = [mintTestAnchor().principal.kid, mintTestAnchor().principal.kid];
    store.save({ minVer: {}, revoked: [] });
    saveWithin(store, join(dir, 'anchor-TEST.json'), { minVer: {}, revoked: [one] }, () => store.save({ minVer: {}, revoked: [two] }));
    assert.deepEqual(store.load()?.revoked, [one, two].sort());
});

test('what the CLI\'s file reads as when a state is lost: none, an empty file and {} the cold floors; a line cut short or no snapshot refused', async (t) => {
    const dir = stateFolder(t);
    const path = join(dir, 'anchor-TEST.json');
    const store = anchorStateFile({ state: dir, config: dir }, 'TEST');
    assert.equal(store.load(), null, 'no file: no state');
    const floorOf = () => store.load()?.minVer[SLOT] ?? 0;
    for (const [what, text] of [['an empty file', ''], ['{}', '{}\n']] as const) {
        writeFileSync(path, text);
        assert.equal(floorOf(), 0, `${what}: the cold floors alone`);
    }
    for (const [what, text] of [
        ['a line cut short', '{"minVer":{"dev/ingress-p256":3},"revoked":[]}\n{"minVer":{"dev/ing'],
        ['a file of one line cut short', '{'],
        ['a line that is no snapshot', '{"minVer":{"dev/ingress-p256":3},"revoked":[]}\n{"minVer":{"nowhere":4}}\n'],
        ['a line of no JSON', 'TEST\n'],
    ] as const) {
        writeFileSync(path, text);
        assert.throws(() => store.load(), (error: unknown) => error instanceof GenesysBrainError && error.code === 'anchor_state_invalid', what);
    }
    // The control: a file of whole lines reads as their merge, each slot's highest floor.
    writeFileSync(path, '{"minVer":{"dev/ingress-p256":3},"revoked":[]}\n{"minVer":{"dev/ingress-p256":2},"revoked":[]}\n');
    assert.equal(floorOf(), 3);
    assert.equal(readFileSync(path, 'utf8').split('\n').length, 3);
});
