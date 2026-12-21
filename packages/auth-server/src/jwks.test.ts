// What the published key set is allowed to mean — and the bounded GET that fetches it.
//
// The verifier suite drives these paths through a token. This one drives them directly,
// because these rules are about the DOCUMENT rather than about a token: a key the
// provider published for encryption, a key id that appears twice, a key that leaked
// private material. A token cannot express any of those, so none of them would ever be
// reached from the other side.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TokenRejected } from './errors.ts';
import { createHttpsJwksTransport, createKeySet, parseKeySet, type KeySetOptions } from './jwks.ts';
import type { SigningAlgorithm } from './signingAlgorithms.ts';
import {
    generateSigningKey, keySetDocument, type JsonObject, type SigningKeyFixture,
} from './testing/hostileTokens.ts';
import { movableClock, scriptedKeySetEndpoint } from './testing/keySetHarness.ts';

const JWKS_URI = 'https://identity.example/oidc/keys';
const NOW_MS = 1_760_000_000_000;

let sharedKey: SigningKeyFixture | null = null;
async function rsaKey(): Promise<SigningKeyFixture> {
    sharedKey ??= await generateSigningKey('RS256', 'key-one');
    return sharedKey;
}

function keySet(document: unknown, overrides: Partial<KeySetOptions> = {}) {
    const clock = movableClock(NOW_MS);
    const endpoint = scriptedKeySetEndpoint(document);
    const set = createKeySet({
        jwksUri: JWKS_URI,
        algorithms: ['RS256'],
        freshForSeconds: 300,
        refetchCooldownSeconds: 30,
        transport: endpoint.transport,
        now: clock.now,
        ...overrides,
    });
    return { set, clock, endpoint };
}

async function expectRefusal(attempt: Promise<unknown>, reason: string): Promise<void> {
    let caught: unknown;
    try {
        await attempt;
    } catch (error: unknown) {
        caught = error;
    }
    assert.ok(caught instanceof TokenRejected, `expected TokenRejected, got ${String(caught)}`);
    assert.equal(caught.reason, reason);
}

/** A JWK with the given members overridden, so each test states only what it changes. */
function published(key: SigningKeyFixture, overrides: JsonObject): JsonObject {
    return { ...key.publicJwk, ...overrides };
}

test('a key id that appears twice refuses the whole document', async () => {
    // With two keys under one id, any choice this code made would be the attacker's
    // choice. Dropping just that id would present as "some users cannot sign in", which
    // is the hardest kind of incident to diagnose; refusing the document is one log line.
    const key = await rsaKey();
    const second = await generateSigningKey('RS256', 'key-one');
    await assert.rejects(
        parseKeySet({ keys: [key.publicJwk, second.publicJwk] }, ['RS256']),
        (error: unknown) => error instanceof TokenRejected && error.reason === 'key_set_unavailable',
    );
});

test('a key published for encryption is not a verification key', async () => {
    const key = await rsaKey();
    const good = await generateSigningKey('RS256', 'key-two');
    for (const unusable of [
        published(key, { use: 'enc' }),
        published(key, { key_ops: ['encrypt', 'decrypt'] }),
    ]) {
        const index = await parseKeySet({ keys: [unusable, good.publicJwk] }, ['RS256']);
        assert.equal(index.has('key-one'), false, 'an encryption key must not be usable');
        assert.equal(index.has('key-two'), true, 'and the rest of the document still works');
    }
});

test('a key carrying private material is not used', async () => {
    // A published private key or shared secret is a provider catastrophe. It is not key
    // material to verify with, and `k` must never be imported at all.
    const key = await rsaKey();
    const good = await generateSigningKey('RS256', 'key-two');
    for (const member of ['d', 'p', 'q', 'dp', 'dq', 'qi', 'k']) {
        const index = await parseKeySet(
            { keys: [published(key, { [member]: 'AAAA' }), good.publicJwk] },
            ['RS256'],
        );
        assert.equal(index.has('key-one'), false, `a key with ${member} must be skipped`);
    }
});

test('a key that names another algorithm is bound to it', async () => {
    const key = await rsaKey();
    const bound = await parseKeySet({ keys: [published(key, { alg: 'RS384' })] }, ['RS384']);
    assert.deepEqual([...bound.get('key-one')!.keys()], ['RS384']);
    await assert.rejects(parseKeySet({ keys: [published(key, { alg: 'RS384' })] }, ['RS256']));
});

test('a key with no id is skipped: there is no way to select it', async () => {
    const key = await rsaKey();
    const good = await generateSigningKey('RS256', 'key-two');
    const anonymous = published(key, {});
    delete anonymous.kid;
    const index = await parseKeySet({ keys: [anonymous, good.publicJwk] }, ['RS256']);
    assert.deepEqual([...index.keys()], ['key-two']);
});

test('a key of the wrong type for the algorithm yields no pair', async () => {
    const rsa = await rsaKey();
    const ec = await generateSigningKey('ES256', 'key-ec');
    const index = await parseKeySet({ keys: [rsa.publicJwk, ec.publicJwk] }, ['ES256']);
    assert.equal(index.has('key-one'), false, 'an RSA key cannot carry an ECDSA signature');
    assert.equal(index.has('key-ec'), true);
});

test('an EC key on the wrong curve yields no pair', async () => {
    // ES256 is P-256 and nothing else. Without the curve check, the kty alone would
    // match and the import would be attempted with the wrong parameters.
    const ec = await generateSigningKey('ES384', 'key-ec');
    await assert.rejects(parseKeySet({ keys: [ec.publicJwk] }, ['ES256']));
    const right = await parseKeySet({ keys: [ec.publicJwk] }, ['ES384']);
    assert.deepEqual([...right.get('key-ec')!.keys()], ['ES384']);
});

test('one key serves every configured algorithm it can carry', async () => {
    // An RSA key with no `alg` of its own is usable for RS* and PS* alike: both are RSA
    // signatures over the same key, and a forger without the private key has neither.
    const key = await rsaKey();
    const anonymous = published(key, {});
    delete anonymous.alg;
    const index = await parseKeySet({ keys: [anonymous] }, ['RS256', 'PS256', 'RS512']);
    assert.deepEqual([...index.get('key-one')!.keys()].sort(), ['PS256', 'RS256', 'RS512']);
});

test('an unusable document is unavailability, not an empty set', async () => {
    // Returning an empty index would leave every token refused with "unknown key",
    // which reads like a token problem and is a provider problem.
    const key = await rsaKey();
    for (const document of [
        { keys: [] },
        { keys: [published(key, { use: 'enc' })] },
        { keys: ['not-an-object', 7, null] },
    ]) {
        await assert.rejects(
            parseKeySet(document, ['RS256']),
            (error: unknown) => error instanceof TokenRejected && error.reason === 'key_set_unavailable',
        );
    }
});

test('a key id that is not in the set is refused, never substituted', async () => {
    // The set holds exactly one key, which is the shape that tempts a fallback to "the
    // only key we have" — and that fallback is the attacker writing the key selection.
    const key = await rsaKey();
    const { set, clock, endpoint } = keySet(keySetDocument(key));
    assert.ok(await set.keyFor('key-one', 'RS256'));
    await expectRefusal(set.keyFor('key-absent', 'RS256'), 'unknown_signing_key');
    assert.equal(endpoint.callCount(), 1, 'and inside the cooldown it does not refetch');

    // Past the cooldown the refetch happens, which is what makes a real rotation
    // recover without a restart. The id is still absent, so it is still refused.
    clock.advanceSeconds(31);
    await expectRefusal(set.keyFor('key-absent', 'RS256'), 'unknown_signing_key');
    assert.equal(endpoint.callCount(), 2, 'exactly one refetch, not one per attempt');
});

test('a known key id with an unconfigured algorithm is refused', async () => {
    const key = await rsaKey();
    const { set } = keySet(keySetDocument(key), { algorithms: ['RS256'] });
    await expectRefusal(set.keyFor('key-one', 'RS512' as SigningAlgorithm), 'unknown_signing_key');
});

test('the transport is asked for the configured URI and nothing else', async () => {
    const key = await rsaKey();
    const { set, endpoint } = keySet(keySetDocument(key));
    await set.keyFor('key-one', 'RS256');
    assert.deepEqual(endpoint.requestedUris(), [JWKS_URI]);
});

test('a fresh key set is served from memory', async () => {
    const key = await rsaKey();
    const { set, clock, endpoint } = keySet(keySetDocument(key), { freshForSeconds: 120 });
    await set.keyFor('key-one', 'RS256');
    clock.advanceSeconds(119);
    await set.keyFor('key-one', 'RS256');
    assert.equal(endpoint.callCount(), 1);
    clock.advanceSeconds(2);
    await set.keyFor('key-one', 'RS256');
    assert.equal(endpoint.callCount(), 2, 'past the bound it must refresh before use');
    assert.equal(set.fetchCount(), 2);
});

// ---------------------------------------------------------------------------
// The production transport. Thin on purpose, and every refusal in it is testable
// because the fetch is a parameter.
// ---------------------------------------------------------------------------

type FetchCall = { readonly url: string; readonly init: RequestInit | undefined };

function recordingFetch(reply: () => Response): { fetchImpl: typeof fetch; calls: FetchCall[] } {
    const calls: FetchCall[] = [];
    return {
        calls,
        fetchImpl: async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
            calls.push({ url: String(input), init });
            return reply();
        },
    };
}

test('the transport returns the parsed document', async () => {
    const document = { keys: [{ kid: 'key-one' }] };
    const { fetchImpl, calls } = recordingFetch(() => new Response(JSON.stringify(document), { status: 200 }));
    const transport = createHttpsJwksTransport({ fetchImpl });
    assert.deepEqual(await transport(JWKS_URI), document);
    assert.equal(calls[0].url, JWKS_URI);
});

test('the transport refuses a redirect rather than following it', async () => {
    // A redirect from the key-set endpoint is an instruction to fetch the root of trust
    // from somewhere else — another host, or plain http. Following it would make the
    // pinned URI advisory.
    const { fetchImpl, calls } = recordingFetch(() => new Response('{}', { status: 200 }));
    await createHttpsJwksTransport({ fetchImpl })(JWKS_URI);
    assert.equal(calls[0].init?.redirect, 'error');
    assert.ok(calls[0].init?.signal, 'and the request is bounded in time');
});

/**
 * The bound of a test that awaits a fetch the transport's own time bound must end: a body that never ends fails the test
 * there, where Node 24's runner keeps a process alive as long as a test is pending. The transport's bound is 50 ms here.
 */
const WAITS = { timeout: 20_000 };

test('the time bound reaches the body, not only the response', WAITS, async () => {
    // "A signal is passed" is not the property that matters: a key-set endpoint that answers
    // instantly and then dribbles the body would hold a verification open for as long as it
    // liked, and every request behind it. The bound is the signal's, which the platform's own
    // response body honours in production; a body that IGNORES it hangs forever, and only a
    // custom transport, which does not leave this package (index.ts), can supply one.
    const stalling = createHttpsJwksTransport({
        timeoutMs: 50,
        fetchImpl: async (_input: string | URL | Request, init?: RequestInit): Promise<Response> => {
            const body = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(new TextEncoder().encode('{"keys":'));
                    init?.signal?.addEventListener('abort', () => {
                        controller.error(new Error('aborted'));
                    });
                },
            });
            return new Response(body, { status: 200 });
        },
    });
    await assert.rejects(stalling(JWKS_URI));
});

test('the transport refuses a URI that is not https', async () => {
    const { fetchImpl, calls } = recordingFetch(() => new Response('{}', { status: 200 }));
    await assert.rejects(createHttpsJwksTransport({ fetchImpl })('http://identity.example/keys'));
    assert.equal(calls.length, 0, 'and it refuses before the request is made');
});

test('the transport refuses any status but 200', async () => {
    // 204 and 304 carry no body by definition, which the Response constructor enforces;
    // the point of the case is the status, so the body follows the status.
    for (const status of [201, 204, 301, 304, 400, 403, 500, 503]) {
        const body = status === 204 || status === 304 ? null : '{}';
        const { fetchImpl } = recordingFetch(() => new Response(body, { status }));
        await assert.rejects(createHttpsJwksTransport({ fetchImpl })(JWKS_URI), /answered \d+/);
    }
});

test('the transport refuses a body past the ceiling', async () => {
    // `response.text()` would buffer whatever the endpoint sends, which on an
    // unauthenticated path is somebody else's memory budget.
    const { fetchImpl } = recordingFetch(() => new Response('x'.repeat(4096), { status: 200 }));
    await assert.rejects(
        createHttpsJwksTransport({ fetchImpl, maxBytes: 1024 })(JWKS_URI),
        /exceeded 1024 bytes/,
    );
});

test('the transport refuses a body that is not JSON', async () => {
    const { fetchImpl } = recordingFetch(() => new Response('<html>sign in</html>', { status: 200 }));
    await assert.rejects(createHttpsJwksTransport({ fetchImpl })(JWKS_URI));
});
