// The verifier's first proof: each use's true certificate accepted, and one certificate per refusal, in
// the format's order. The vectors every client passes, in TypeScript and in Python, are packages/anchor/vectors.json's; here,
// besides, what a vector's code cannot say: the payload's bound seen at its edge through the refusal's detail, an
// expectation of the wrong kind refused as the caller's error, and the reply-signing key directory's fetch, sync or
// async, its own failure passed on.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import {
    AnchorRefused, MAX_PAYLOAD_BYTES, PENDING_LIMIT, REREAD_INTERVAL_S, ReplyKeyDirectory, SharedRereads, USES, acceptRevocation, compileAnchor, memoryAnchorState, parseCertificate,
    thumbprint, verifyCertificate, withinDepth, type AnchorStateSnapshot, type CertificateDocument, type EcPublicJwk, type Env, type Use,
} from './index.ts';
import { certify, mintTestAnchor, mintTestRoot, signCertificate, signPayload, signRevocation } from './testing/testAnchor.ts';

const NOW = 1_800_000_000;
const DAY = 86_400;

function code(f: () => unknown): string {
    try {
        f();
        return 'accepted';
    } catch (error) {
        if (error instanceof AnchorRefused) return error.code;
        throw error;
    }
}

const keyOf = () => generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey;

test('each use\'s true certificate is accepted, and the hot state raised to its min_ver', () => {
    const t = mintTestAnchor();
    const anchor = compileAnchor(t.spec);
    const state = memoryAnchorState();
    for (const use of USES) {
        const cert = certify(t.principal, keyOf(), { env: 'prod', use, ver: 3, minVer: 2, nbf: NOW - DAY, exp: NOW + 90 * DAY });
        const key = verifyCertificate(anchor, state, cert, { env: 'prod', use, now: NOW });
        assert.equal(key.use, use);
        assert.equal(state.minVerSeen(`prod/${use}`), 2);
    }
});

test('each check refuses with its code, in the format\'s order', () => {
    const t = mintTestAnchor({ floors: { 'prod/ingress-p256': 2 } });
    const anchor = compileAnchor(t.spec);
    const k = keyOf();
    const good = { env: 'prod', use: 'ingress-p256', ver: 5, minVer: 5, nbf: NOW - DAY, exp: NOW + DAY } as const;
    const expect = { env: 'prod', use: 'ingress-p256', now: NOW } as const;
    const v = (cert: string, state = memoryAnchorState()) => code(() => verifyCertificate(anchor, state, cert, expect));
    assert.equal(v(certify(t.principal, k, good)), 'accepted');
    assert.equal(v(certify(mintTestRoot(), k, good)), 'anchor_root_unknown');
    const revoked = memoryAnchorState();
    revoked.markRevoked(t.principal.kid);
    assert.equal(v(certify(t.principal, k, good), revoked), 'anchor_root_revoked');
    assert.equal(v(certify(t.recovery, k, good)), 'anchor_use_mismatch');
    const [payload, signature] = certify(t.principal, k, good).split('.');
    const other = certify(t.principal, k, { ...good, ver: 6, minVer: 6 }).split('.')[1];
    assert.notEqual(other, signature);
    assert.equal(v(`${payload}.${other}`), 'anchor_signature_invalid');
    assert.equal(v(certify(t.principal, k, { ...good, env: 'staging' })), 'anchor_env_mismatch');
    assert.equal(v(certify(t.principal, keyOf(), { ...good, use: 'reply-sign-p256' })), 'anchor_use_mismatch');
    assert.equal(v(certify(t.principal, k, { ...good, nbf: NOW + 1, exp: NOW + DAY })), 'anchor_not_yet_valid');
    assert.equal(v(certify(t.principal, k, { ...good, nbf: NOW - DAY, exp: NOW })), 'anchor_expired');
    const bodyOf = (cert: string) => JSON.parse(Buffer.from(cert.split('.')[0], 'base64url').toString('utf8'));
    const otherKid: string = bodyOf(certify(t.principal, keyOf(), good)).kid;
    const { typ: _typ, iss: _iss, ...rest } = bodyOf(certify(t.principal, k, good));
    assert.equal(v(signCertificate(t.principal, { ...rest, kid: otherKid })), 'anchor_kid_mismatch');
    assert.equal(v(certify(t.principal, k, { ...good, ver: 1, minVer: 1 })), 'anchor_rollback', 'below the cold floor compiled in');
    const hot = memoryAnchorState();
    assert.equal(v(certify(t.principal, k, { ...good, ver: 7, minVer: 7 }), hot), 'accepted');
    assert.equal(v(certify(t.principal, k, good), hot), 'anchor_rollback', 'below the min_ver seen');
});

test('a certificate signed by the recovery root is refused always, before and after the main root\'s revocation', () => {
    const t = mintTestAnchor();
    const anchor = compileAnchor(t.spec);
    const state = memoryAnchorState();
    const terms = { env: 'prod', use: 'ingress-p256', ver: 9, nbf: NOW - DAY, exp: NOW + DAY } as const;
    const byRecovery = certify(t.recovery, keyOf(), terms);
    const expect = { env: 'prod', use: 'ingress-p256', now: NOW } as const;
    assert.equal(code(() => verifyCertificate(anchor, state, byRecovery, expect)), 'anchor_use_mismatch');
    assert.deepEqual(acceptRevocation(anchor, state, signRevocation(t.recovery, t.principal.kid)), { revoked: t.principal.kid });
    assert.equal(code(() => verifyCertificate(anchor, state, byRecovery, expect)), 'anchor_use_mismatch');
    assert.equal(code(() => verifyCertificate(anchor, state, certify(t.principal, keyOf(), terms), expect)), 'anchor_root_revoked');
    assert.equal(code(() => acceptRevocation(anchor, memoryAnchorState(), signRevocation(t.principal, t.recovery.kid))), 'anchor_use_mismatch', 'a main root revokes nothing');
});

test('the payload\'s bound, at its edge: 2048 bytes are read and refused for what they hold, 2049 are not even decoded', () => {
    const t = mintTestAnchor();
    const anchor = compileAnchor(t.spec);
    const expect = { env: 'prod', use: 'ingress-p256', now: NOW } as const;
    const padded = (bytes: number) => signPayload(t.principal, new Uint8Array(Buffer.from(`{"pad":"${'a'.repeat(bytes - 10)}"}`, 'utf8')));
    const detail = (cert: string) => {
        try {
            verifyCertificate(anchor, memoryAnchorState(), cert, expect);
            return 'accepted';
        } catch (error) {
            return (error as Error).message;
        }
    };
    assert.match(detail(padded(MAX_PAYLOAD_BYTES)), /^anchor_malformed: a certificate holds exactly /);
    assert.match(detail(padded(MAX_PAYLOAD_BYTES + 1)), /^anchor_malformed: the payload is past 2048 bytes$/, 'its 2732 characters, refused before they are decoded');
});

// @lesson -- red with the payload parsed before its depth is read (gbkey.ts, withinDepth), or a string's brackets counted: a payload
// three deep that is no JSON refused for its depth, as gbkey.py refuses it before a parse that would recurse, the twins' one order;
// a string of brackets, an escaped quote among them, no depth at all. The same cases in packages/anchor/python/vectors_test.py.
test('@lesson a payload nested past a body\'s two objects is refused for its depth before it is parsed, a string\'s brackets no depth', () => {
    const detail = (text: string) => {
        try {
            parseCertificate(`${Buffer.from(text, 'utf8').toString('base64url')}.${Buffer.alloc(64).toString('base64url')}`);
            return 'read';
        } catch (error) {
            return (error as Error).message;
        }
    };
    assert.deepEqual(['{"a":{"b":{"c":', '{"a":"[[[{{{"', '{"a":"\\"[[[{{{"}'].map(detail), [
        'anchor_malformed: a body nests at most 2 objects', 'anchor_malformed: the payload is not JSON in UTF-8',
        'anchor_malformed: a certificate holds exactly env, exp, iss, kid, min_ver, nbf, pub, replaces, typ, use, ver',
    ]);
});

// @lesson -- red with a string's pattern that starts again at every quote of a string left open (jsonDepth.ts, withinDepth): 400 KB of
// escaped quotes held the scan for tens of seconds, where a parse refuses them at once. Read in one pass: well under two seconds.
test('@lesson a string left open is read in one pass: 400 KB of escaped quotes well under two seconds', () => {
    const started = performance.now();
    assert.equal(withinDepth(`"${'\\"'.repeat(200_000)}`, 2), true);
    assert.ok(performance.now() - started < 2_000);
});

// @lesson -- red with a string's pattern that backtracks once per escape (jsonDepth.ts, withinDepth): past about 3.4 million escapes in
// one string its stack ran out and a valid text threw, refused here where Python takes it. Read in a loop: within its depth.
test('@lesson one string of four million escapes, valid JSON, is within its depth', () => {
    assert.equal(withinDepth(`{"a":"${'\\n'.repeat(4_000_000)}"}`, 64), true);
});

test('an expectation the format does not name is the caller\'s error, a TypeError, never a refusal', () => {
    const t = mintTestAnchor();
    const anchor = compileAnchor(t.spec);
    const cert = certify(t.principal, keyOf(), { env: 'prod', use: 'ingress-p256', ver: 1, nbf: NOW - DAY, exp: NOW + DAY });
    assert.equal(code(() => verifyCertificate(anchor, memoryAnchorState(), cert, { env: 'prod', use: 'ingress-p256', now: NOW })), 'accepted');
    assert.throws(() => verifyCertificate(anchor, memoryAnchorState(), cert, { env: 'production' as Env, use: 'ingress-p256', now: NOW }), TypeError);
    assert.throws(() => verifyCertificate(anchor, memoryAnchorState(), cert, { env: 'prod', use: 'ingress' as Use, now: NOW }), TypeError);
    assert.throws(() => verifyCertificate(anchor, memoryAnchorState(), cert, { env: 'prod', use: 'ingress-p256', now: NOW + 0.5 }), TypeError);
    assert.throws(() => verifyCertificate(anchor, memoryAnchorState(), cert, { env: 'prod', use: 'ingress-p256', now: -1 }), TypeError);
});

test('the reply-signing key directory takes a fetch sync or async, passes the fetch\'s own failure on, and fetches once a lookup', async () => {
    const t = mintTestAnchor();
    const anchor = compileAnchor(t.spec);
    const reply = generateKeyPairSync('ec', { namedCurve: 'P-256' }).publicKey;
    const cert = certify(t.principal, reply, { env: 'prod', use: 'reply-sign-p256', ver: 1, nbf: NOW - DAY, exp: NOW + DAY });
    const kid = parseCertificate(cert).body.kid;
    let calls = 0;
    const sync = new ReplyKeyDirectory(anchor, memoryAnchorState(), 'prod', () => { calls++; return { certificates: [cert] }; });
    assert.equal((await sync.resolve(kid, NOW)).kid, kid);
    const later = new ReplyKeyDirectory(anchor, memoryAnchorState(), 'prod', async () => { calls++; return { certificates: [cert] }; });
    assert.equal((await later.resolve(kid, NOW)).kid, kid);
    assert.equal((await later.resolve(kid, NOW)).kid, kid, 'held now: no fetch');
    assert.equal(calls, 2);
    const failing = new ReplyKeyDirectory(anchor, memoryAnchorState(), 'prod', async () => { calls++; throw new Error('the core did not answer'); });
    await assert.rejects(failing.resolve(kid, NOW), /^Error: the core did not answer$/);
    assert.equal(calls, 3);
    await assert.rejects(sync.resolve(kid, -1), TypeError);
    // A document that is not one is the fetch's failure too, never iterated: a list of certificates, revocations a list or none.
    for (const document of [{ certificates: cert }, {}, null, { certificates: [cert], rootRevocations: 'x' }]) {
        const odd = new ReplyKeyDirectory(anchor, memoryAnchorState(), 'prod', () => document as never);
        await assert.rejects(odd.resolve(kid, NOW), TypeError, JSON.stringify(document));
    }
    const plain = new ReplyKeyDirectory(anchor, memoryAnchorState(), 'prod', () => ({ certificates: [cert], rootRevocations: [] }));
    assert.equal((await plain.resolve(kid, NOW)).kid, kid, 'the positive control: a document with an empty list of revocations');
});

// @lesson -- red with a reread for each lookup that misses (replyKeys.ts, resolve): concurrent misses each fetched, a run of forged heads
// cost one fetch a head, and a fetch that throws at once left its slot taken for every lookup after it.
test('@lesson lookups of kids the directory does not hold share one reread, and a reread comes again only past its interval: concurrent misses one fetch, a run of forged heads none more, a key rotated in found at its first use past it; a fetch that fails passed on to every lookup that waited, starting no interval; one that throws at once frees its slot', async () => {
    const t = mintTestAnchor();
    const anchor = compileAnchor(t.spec);
    const replyKey = () => {
        const cert = certify(t.principal, keyOf(), { env: 'prod', use: 'reply-sign-p256', ver: 1, nbf: NOW - DAY, exp: NOW + DAY });
        return { cert, kid: parseCertificate(cert).body.kid as string };
    };
    const [first, rotated] = [replyKey(), replyKey()];
    const forged = Array.from({ length: 5 }, () => replyKey().kid);
    const refusal = (lookup: Promise<unknown>) => lookup.then(() => 'resolved', (error: unknown) => (error instanceof AnchorRefused ? error.code : String(error)));
    let serving: CertificateDocument = { certificates: [first.cert] };
    let calls = 0;
    let open: () => void = () => {};
    const gate = new Promise<void>((resolve) => { open = resolve; });
    const directory = new ReplyKeyDirectory(anchor, memoryAnchorState(), 'prod', async () => { calls++; await gate; return serving; });
    const waiting = [refusal(directory.resolve(first.kid, NOW)), ...forged.map((kid) => refusal(directory.resolve(kid, NOW)))];
    open();
    assert.deepEqual(await Promise.all(waiting), ['resolved', ...forged.map(() => 'reply_signing_key_unknown')]);
    assert.equal(calls, 1, 'concurrent misses, one fetch');
    for (const at of [NOW, NOW + 1, NOW + REREAD_INTERVAL_S - 1]) assert.equal(await refusal(directory.resolve(rotated.kid, at)), 'reply_signing_key_unknown', `${at}`);
    assert.equal(calls, 1, 'a run of misses within the interval, none more');
    serving = { certificates: [first.cert, rotated.cert] };
    assert.equal((await directory.resolve(rotated.kid, NOW + REREAD_INTERVAL_S)).kid, rotated.kid, 'a key rotated in, found at its first use past the interval');
    assert.equal(calls, 2);
    let failed = 0;
    let fail: () => void = () => {};
    const failing = new ReplyKeyDirectory(anchor, memoryAnchorState(), 'prod', async () => {
        failed++;
        await new Promise<void>((resolve) => { fail = resolve; });
        throw new Error('the core did not answer');
    });
    const together = [refusal(failing.resolve(first.kid, NOW)), refusal(failing.resolve(forged[0]!, NOW))];
    await Promise.resolve();
    fail();
    assert.deepEqual(await Promise.all(together), ['Error: the core did not answer', 'Error: the core did not answer'], 'the failure, every lookup that waited');
    assert.equal(failed, 1);
    const later = refusal(failing.resolve(first.kid, NOW));
    await Promise.resolve();
    fail();
    assert.deepEqual([await later, failed], ['Error: the core did not answer', 2], 'a failed reread starts no interval');
    let thrown = 0;
    const throwing = new ReplyKeyDirectory(anchor, memoryAnchorState(), 'prod', () => { thrown++; throw new Error('at once'); });
    assert.deepEqual([await refusal(throwing.resolve(first.kid, NOW)), await refusal(throwing.resolve(first.kid, NOW)), thrown], ['Error: at once', 'Error: at once', 2]);
});

// @lesson -- red with each directory's own rereads (replyKeys.ts, SharedRereads): the clients of one process, the local MCP's a tool call,
// each fetched for a run of forged heads, and one made after another's reread fetched again for the key it brought.
test('@lesson the directories of one process\'s clients share their rereads: concurrent misses across them one fetch, a run of forged heads through them none more, a key another\'s reread brought found with no fetch; each verifies what was read against its own state, a root it holds revoked refused', async () => {
    const t = mintTestAnchor();
    const anchor = compileAnchor(t.spec);
    const replyKey = () => {
        const cert = certify(t.principal, keyOf(), { env: 'prod', use: 'reply-sign-p256', ver: 1, nbf: NOW - DAY, exp: NOW + DAY });
        return { cert, kid: parseCertificate(cert).body.kid as string };
    };
    const [first, rotated] = [replyKey(), replyKey()];
    const forged = Array.from({ length: 3 }, () => replyKey().kid);
    const refusal = (lookup: Promise<unknown>) => lookup.then(() => 'resolved', (error: unknown) => (error instanceof AnchorRefused ? error.code : String(error)));
    let serving: CertificateDocument = { certificates: [first.cert] };
    let calls = 0;
    const fetch = async () => { calls++; await Promise.resolve(); return serving; };
    const rereads = new SharedRereads();
    const client = (state = memoryAnchorState()) => new ReplyKeyDirectory(anchor, state, 'prod', fetch, rereads);
    const [a, b] = [client(), client()];
    assert.deepEqual(await Promise.all([refusal(a.resolve(first.kid, NOW)), refusal(b.resolve(first.kid, NOW)), refusal(b.resolve(forged[0]!, NOW))]),
        ['resolved', 'resolved', 'reply_signing_key_unknown']);
    assert.equal(calls, 1, 'concurrent misses across two clients, one fetch');
    for (const [directory, kid] of [[a, forged[1]!], [b, forged[2]!], [client(), forged[0]!]] as const) {
        assert.equal(await refusal(directory.resolve(kid, NOW + 1)), 'reply_signing_key_unknown', kid);
    }
    assert.equal(calls, 1, 'a run of forged heads through three clients, none more');
    serving = { certificates: [first.cert, rotated.cert] };
    assert.equal((await a.resolve(rotated.kid, NOW + REREAD_INTERVAL_S)).kid, rotated.kid, 'a key rotated in, found at its first use past the interval');
    assert.equal(calls, 2);
    assert.equal((await client().resolve(rotated.kid, NOW + REREAD_INTERVAL_S + 1)).kid, rotated.kid, 'a client made after it: the key it brought, no fetch');
    assert.equal(calls, 2);
    const revoked = memoryAnchorState();
    revoked.markRevoked(t.principal.kid);
    assert.equal(await refusal(client(revoked).resolve(rotated.kid, NOW + REREAD_INTERVAL_S + 1)), 'reply_signing_key_unknown', 'its own state: the root it holds revoked');
    assert.equal(calls, 2);
});

// @lesson -- red with every certificate read before its start held, or the first ones let go (replyKeys.ts, PENDING_LIMIT): past the
// bound, the one that starts last is the one not held, found at its start by a reread alone.
test('@lesson certificates read before their start are held to PENDING_LIMIT, those that start first: each found at its start with no fetch; the one past the bound found at its start by one reread', async () => {
    const t = mintTestAnchor();
    const anchor = compileAnchor(t.spec);
    const upcoming = Array.from({ length: PENDING_LIMIT + 1 }, (_, i) => {
        const cert = certify(t.principal, keyOf(), { env: 'prod', use: 'reply-sign-p256', ver: 1, nbf: NOW + 10 * (i + 1), exp: NOW + DAY });
        return { cert, kid: parseCertificate(cert).body.kid as string, start: NOW + 10 * (i + 1) };
    });
    let calls = 0;
    const directory = new ReplyKeyDirectory(anchor, memoryAnchorState(), 'prod', () => { calls++; return { certificates: upcoming.map((u) => u.cert) }; });
    assert.deepEqual(directory.add({ certificates: [...upcoming].reverse().map((u) => u.cert) }, NOW), []);
    for (const { kid, start } of upcoming.slice(0, -1)) assert.equal((await directory.resolve(kid, start)).kid, kid, 'held: found at its start');
    assert.equal(calls, 0, 'with no fetch');
    const last = upcoming[PENDING_LIMIT]!;
    assert.equal((await directory.resolve(last.kid, last.start)).kid, last.kid, 'past the bound: found at its start by a reread');
    assert.equal(calls, 1);
});

// @lesson -- red with what a reread brought added by the directory alone (replyKeys.ts, take): its owner's stores never told of a
// document another client's reread read, nor of a certificate held whose start came.
test('@lesson a client takes through its own take, once and at its own instant, each document a reread brought, its own or another client\'s, and the certificates held whose start came', async () => {
    const t = mintTestAnchor();
    const anchor = compileAnchor(t.spec);
    const first = certify(t.principal, keyOf(), { env: 'prod', use: 'reply-sign-p256', ver: 1, nbf: NOW - DAY, exp: NOW + DAY });
    const next = certify(t.principal, keyOf(), { env: 'prod', use: 'reply-sign-p256', ver: 2, nbf: NOW + 5, exp: NOW + DAY });
    const served: CertificateDocument = { certificates: [first, next] };
    const rereads = new SharedRereads();
    const taken: Array<[string, number, number]> = [];
    const client = (name: string) => {
        const directory: ReplyKeyDirectory = new ReplyKeyDirectory(anchor, memoryAnchorState(), 'prod', () => served, rereads, (document, now) => {
            taken.push([name, document.certificates.length, now]);
            directory.add(document, now);
        });
        return directory;
    };
    const [a, b] = [client('a'), client('b')];
    const kidOf = (cert: string) => parseCertificate(cert).body.kid as string;
    assert.equal((await a.resolve(kidOf(first), NOW)).kid, kidOf(first));
    assert.equal((await b.resolve(kidOf(first), NOW + 1)).kid, kidOf(first));
    assert.equal((await b.resolve(kidOf(first), NOW + 2)).kid, kidOf(first), 'held: nothing taken again');
    assert.equal((await b.resolve(kidOf(next), NOW + 5)).kid, kidOf(next), 'the certificate held, at its start');
    assert.deepEqual(taken, [['a', 2, NOW], ['b', 2, NOW + 1], ['b', 1, NOW + 5]]);
});

// @lesson -- red with a shared document marked taken before its take ended (replyKeys.ts, #takeShared): a take whose store's load threw left
// the document untaken for good, the floor it raised never raised in that client -- a key below it still usable, the key it brought refused
// within the interval. The next lookup takes it again, with no fetch; and a take that looks a key up of its own directory takes nothing again.
test('@lesson a take that threw is taken again by the next lookup: the floor it raises raised, the key it brings found, no fetch more; a take that looks a key up takes nothing again', async () => {
    const t = mintTestAnchor();
    const anchor = compileAnchor(t.spec);
    const first = certify(t.principal, keyOf(), { env: 'prod', use: 'reply-sign-p256', ver: 1, nbf: NOW - DAY, exp: NOW + DAY });
    const next = certify(t.principal, keyOf(), { env: 'prod', use: 'reply-sign-p256', ver: 2, minVer: 2, nbf: NOW - DAY, exp: NOW + DAY });
    const [firstKid, nextKid] = [first, next].map((cert) => parseCertificate(cert).body.kid as string) as [string, string];
    const refusal = (lookup: Promise<unknown>) => lookup.then(() => 'resolved', (error: unknown) => (error instanceof AnchorRefused ? error.code : String(error)));
    let [takes, calls] = [0, 0];
    const directory: ReplyKeyDirectory = new ReplyKeyDirectory(anchor, memoryAnchorState(), 'prod', () => { calls++; return { certificates: [first, next] }; }, new SharedRereads(),
        (document, now) => {
            takes++;
            if (takes === 1) throw new Error('TEST: the store did not load');
            directory.add(document, now);
        });
    directory.add({ certificates: [first] }, NOW);
    assert.equal(await refusal(directory.resolve(nextKid, NOW)), 'Error: TEST: the store did not load');
    assert.equal(await refusal(directory.resolve(firstKid, NOW + 1)), 'reply_signing_key_unknown', 'the key below the floor the document raised');
    assert.deepEqual([(await directory.resolve(nextKid, NOW + 1)).kid, takes, calls], [nextKid, 2, 1], 'taken again, one fetch');
    let looks = 0;
    const looked: Array<Promise<string>> = [];
    const looking: ReplyKeyDirectory = new ReplyKeyDirectory(anchor, memoryAnchorState(), 'prod', () => ({ certificates: [first, next] }), new SharedRereads(), (document, now) => {
        looks++;
        looked.push(refusal(looking.resolve(firstKid, now)));
        looking.add(document, now);
    });
    looking.add({ certificates: [first] }, NOW);
    assert.equal((await looking.resolve(nextKid, NOW)).kid, nextKid);
    assert.deepEqual([await Promise.all(looked), looks], [['resolved'], 1], 'the take\'s own lookup took nothing again');
});

// @lesson -- red with the certificates held to their start let go before their take ended (replyKeys.ts, #weigh): a take that threw at their
// start dropped them, the floor one raises never raised in that client while no reread brought it back -- the key it passes still usable.
// The next lookup weighs them again, with no fetch: the key passed refused, the one held found.
test('@lesson certificates held to their start whose take threw are held again: the next lookup weighs them, the key they pass refused, theirs found, no fetch more', async () => {
    const t = mintTestAnchor();
    const anchor = compileAnchor(t.spec);
    const first = certify(t.principal, keyOf(), { env: 'prod', use: 'reply-sign-p256', ver: 1, nbf: NOW - DAY, exp: NOW + DAY });
    const next = certify(t.principal, keyOf(), { env: 'prod', use: 'reply-sign-p256', ver: 2, minVer: 2, nbf: NOW + 30, exp: NOW + DAY });
    const [firstKid, nextKid] = [first, next].map((cert) => parseCertificate(cert).body.kid as string) as [string, string];
    const refusal = (lookup: Promise<unknown>) => lookup.then(() => 'resolved', (error: unknown) => (error instanceof AnchorRefused ? error.code : String(error)));
    let [failing, calls] = [false, 0];
    const directory: ReplyKeyDirectory = new ReplyKeyDirectory(anchor, memoryAnchorState(), 'prod', () => { calls++; return { certificates: [first, next] }; }, new SharedRereads(),
        (document, now) => {
            if (failing) {
                failing = false;
                throw new Error('TEST: the store did not load');
            }
            directory.add(document, now);
        });
    directory.add({ certificates: [first, next] }, NOW);
    assert.equal(await refusal(directory.resolve(nextKid, NOW + 29)), 'reply_signing_key_unknown', 'held: refused before its start');
    failing = true;
    assert.equal(await refusal(directory.resolve(firstKid, NOW + 30)), 'Error: TEST: the store did not load');
    assert.equal(await refusal(directory.resolve(firstKid, NOW + 30)), 'reply_signing_key_unknown', 'the key the held certificate passes');
    assert.deepEqual([(await directory.resolve(nextKid, NOW + 30)).kid, calls], [nextKid, 1], 'weighed again, one fetch');
});

test('@lesson the anchor a release compiles: a root is an EC P-256 key, and a snapshot is what a state writes', () => {
    const t = mintTestAnchor();
    // A root not EC P-256, or with a member past its RFC 7638 ones, is refused, as the Python twin refuses it.
    const p384 = generateKeyPairSync('ec', { namedCurve: 'P-384' }).publicKey.export({ format: 'jwk' }) as unknown as EcPublicJwk;
    assert.throws(() => compileAnchor({ ...t.spec, principal: [{ kid: thumbprint(p384), jwk: p384 }] }), TypeError);
    assert.throws(() => compileAnchor({ ...t.spec, principal: [{ kid: t.principal.kid, jwk: { ...t.principal.jwk, alg: 'ES256' } as unknown as EcPublicJwk }] }), TypeError);
    // Two main roots live, the release after a loss of Rp, compiles, as does the release after a compromise.
    const next = mintTestRoot();
    const both = [...t.spec.principal, { kid: next.kid, jwk: next.jwk }];
    assert.doesNotThrow(() => compileAnchor({ ...t.spec, principal: both }), 'after a loss');
    assert.doesNotThrow(() => compileAnchor({ ...t.spec, principal: both, revoked: [t.principal.kid] }), 'after a compromise');
    // A snapshot's revoked, when present, is a list of kids, its versions within the format's; no snapshot, or
    // one without revoked, is an empty state, as the twin reads it.
    assert.throws(() => memoryAnchorState({ minVer: {}, revoked: 'x' as unknown as string[] }), TypeError);
    assert.throws(() => memoryAnchorState({ minVer: {}, revoked: null as unknown as string[] }), TypeError);
    assert.deepEqual(memoryAnchorState({ minVer: { 'prod/ingress-p256': 2 } } as unknown as AnchorStateSnapshot).snapshot(), { minVer: { 'prod/ingress-p256': 2 }, revoked: [] });
    assert.deepEqual(memoryAnchorState(null).snapshot(), { minVer: {}, revoked: [] });
    assert.throws(() => memoryAnchorState({ minVer: {}, revoked: ['not a kid'] }), TypeError);
    assert.throws(() => memoryAnchorState({ minVer: { 'prod/ingress-p256': 2 ** 31 }, revoked: [] }), TypeError);
    assert.deepEqual(memoryAnchorState({ minVer: { 'prod/ingress-p256': 2 ** 31 - 1 }, revoked: [t.principal.kid] }).snapshot(),
        { minVer: { 'prod/ingress-p256': 2 ** 31 - 1 }, revoked: [t.principal.kid] }, 'the control');
});
