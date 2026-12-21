// Every case of packages/anchor/vectors.json through the TypeScript verifier: each step's outcome -- the key accepted,
// field by field, or the refusal code -- and the state after the case; the reply-signing key directory's lookups, each
// with the number of fetches it made through an async fetch; the canonical JSON, the values no body holds, and the
// thumbprints. The Python verifier runs the same file (packages/anchor/python/vectors_test.py), so the two agree on
// every case of it; and the file is what its writer writes again from it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    AnchorRefused, ReplyKeyDirectory, acceptRevocation, canonicalJson, compileAnchor, memoryAnchorState, thumbprint, verifyCertificate,
    type AnchorCode, type AnchorSpec, type AnchorStateSnapshot, type CertificateDocument, type EcPublicJwk, type Env, type Use,
} from './index.ts';
import { VECTORS_FILE, buildVectors, vectorsText } from './testing/vectors.ts';

type Outcome = { readonly accepted: unknown } | { readonly refused: AnchorCode };
type Step =
    | { readonly op: 'certificate'; readonly text: unknown; readonly env: Env; readonly use: Use; readonly now: number; readonly outcome: Outcome }
    | { readonly op: 'revocation'; readonly text: unknown; readonly outcome: Outcome }
    | { readonly op: 'add'; readonly document: CertificateDocument; readonly now: number; readonly added: readonly string[] }
    | { readonly op: 'resolve'; readonly kid: string; readonly now: number; readonly serves: CertificateDocument; readonly fetches: number; readonly outcome: Outcome };
type Case = {
    readonly name: string; readonly group: string; readonly model?: string; readonly anchor: string; readonly compiles?: false; readonly loads?: false;
    readonly state: AnchorStateSnapshot | null; readonly directory?: { readonly env: Env }; readonly steps: readonly Step[]; readonly after: AnchorStateSnapshot;
};
type Vectors = {
    readonly anchors: Record<string, AnchorSpec>; readonly cases: readonly Case[];
    readonly canonical: readonly { name: string; value: unknown; canonical: string; utf8: string }[];
    readonly refusedCanonical: readonly { name: string; value: unknown }[];
    readonly thumbprints: readonly { name: string; jwk: Record<string, unknown>; canonical: string; kid: string }[];
};

const vectors = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'vectors.json'), 'utf8')) as Vectors;

function outcome(run: () => unknown): Outcome {
    try {
        return { accepted: run() };
    } catch (error) {
        if (error instanceof AnchorRefused) return { refused: error.code };
        throw error;
    }
}

async function outcomeOf(run: () => Promise<unknown>): Promise<Outcome> {
    try {
        return { accepted: await run() };
    } catch (error) {
        if (error instanceof AnchorRefused) return { refused: error.code };
        throw error;
    }
}

/** A case run whole, on one state: the steps it took, for the assertion messages. */
async function runCase(c: Case): Promise<void> {
    if (c.compiles === false) {
        // A release's anchor out of the format's grammar does not build: a TypeError, never a refusal code, and no step.
        assert.throws(() => compileAnchor(vectors.anchors[c.anchor]), TypeError, 'the anchor compiles');
        assert.deepEqual([c.steps, c.state, c.after], [[], { minVer: {}, revoked: [] }, { minVer: {}, revoked: [] }]);
        return;
    }
    if (c.loads === false) {
        // A client's snapshot out of the format's grammar is not read: a TypeError, never the empty state, and no step.
        assert.throws(() => memoryAnchorState(c.state), TypeError, 'the snapshot loads');
        assert.deepEqual([c.steps, c.after], [[], { minVer: {}, revoked: [] }]);
        return;
    }
    const anchor = compileAnchor(vectors.anchors[c.anchor]);
    const state = memoryAnchorState(c.state);
    let serving: CertificateDocument = { certificates: [] };
    let fetched = 0;
    const directory = c.directory === undefined ? undefined : new ReplyKeyDirectory(anchor, state, c.directory.env, async () => {
        fetched++;
        return serving;
    });
    for (const [i, step] of c.steps.entries()) {
        const at = `step ${i + 1} (${step.op})`;
        switch (step.op) {
            case 'certificate':
                assert.deepEqual(outcome(() => verifyCertificate(anchor, state, step.text, { env: step.env, use: step.use, now: step.now })), step.outcome, at);
                break;
            case 'revocation':
                assert.deepEqual(outcome(() => acceptRevocation(anchor, state, step.text)), step.outcome, at);
                break;
            case 'add':
                assert.deepEqual(directory?.add(step.document, step.now), step.added, at);
                break;
            case 'resolve': {
                assert.ok(directory, `${at}: a resolve step in a case with no directory`);
                serving = step.serves;
                fetched = 0;
                assert.deepEqual(await outcomeOf(() => directory.resolve(step.kid, step.now)), step.outcome, at);
                assert.equal(fetched, step.fetches, `${at}: the fetches it made`);
                break;
            }
        }
    }
    assert.deepEqual(state.snapshot(), c.after, 'the state after the case');
}

for (const c of vectors.cases) {
    test(`${c.group}: ${c.name}`, async () => {
        await runCase(c);
    });
}

test('the canonical JSON of each value is the text given, byte for byte in UTF-8', () => {
    assert.ok(vectors.canonical.length > 0);
    for (const { name, value, canonical, utf8 } of vectors.canonical) {
        assert.equal(canonicalJson(value), canonical, name);
        assert.equal(Buffer.from(canonicalJson(value), 'utf8').toString('hex'), utf8, name);
    }
});

test('a value no body holds has no canonical JSON: a float, a negative or unsafe integer, a boolean, a list, a lone surrogate', () => {
    assert.ok(vectors.refusedCanonical.length > 0);
    for (const { name, value } of vectors.refusedCanonical) assert.throws(() => canonicalJson(value), TypeError, name);
    // The positive control: the same members, each with a value a body holds.
    assert.equal(canonicalJson({ a: 1 }), '{"a":1}');
    assert.equal(canonicalJson({ a: 'x' }), '{"a":"x"}');
});

test('each JWK\'s RFC 7638 thumbprint is the kid given, over the canonical JSON of its required members', () => {
    for (const { name, jwk, canonical, kid } of vectors.thumbprints) {
        assert.equal(thumbprint(jwk as EcPublicJwk), kid, name);
        assert.equal(canonicalJson({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y }), canonical, name);
    }
});

test('the vectors hold every code, each group, and each case that names the attack or the fault it shows on a key of gbkey/1\'s uses', () => {
    const codes = new Set<string>();
    for (const c of vectors.cases) {
        for (const step of c.steps) if ('outcome' in step && 'refused' in step.outcome) codes.add(step.outcome.refused);
    }
    assert.deepEqual([...codes].sort(), [
        'anchor_env_mismatch', 'anchor_expired', 'anchor_kid_mismatch', 'anchor_malformed', 'anchor_not_yet_valid', 'anchor_rollback',
        'anchor_root_revoked', 'anchor_root_unknown', 'anchor_signature_invalid', 'anchor_use_mismatch', 'reply_signing_key_unknown',
    ]);
    assert.deepEqual([...new Set(vectors.cases.map((c) => c.group))].sort(), ['accepted', 'anchor', 'malformed', 'order', 'refusal', 'reply-key', 'revocation', 'sequence', 'snapshot', 'validity']);
    // The cases that carry a `model`, a text that names the attack or the fault the case shows on a key of gbkey/1's two uses: a key
    // of one use presented as the other's stands on two, each key's certificate presented as the other's. What the masker's own checks
    // refuse (ingress_key_retired, masker_key_uncertified) is not a client's, and not here.
    assert.deepEqual(vectors.cases.flatMap((c) => (c.model === undefined ? [] : [c.model])).sort(), [
        'a key of the other use: the head signed with the masker ingress key',
        'a key of the other use: the reply key certificate presented as the ingress key, and the opposite',
        'a key of the other use: the reply key certificate presented as the ingress key, and the opposite',
        'environment: a staging certificate to a production client',
        'key without the anchor: a genuine certificate with the attacker\'s key pasted in',
        'key without the anchor: the core serves an ingress key signed by a root no client pins',
        'rollback at a cold start: a fresh client whose release compiled the floor 2',
        'rollback to an old masker key: a client that saw v2 (min_ver 2) is served v1 (still within its validity)',
        'root compromise: R1 revoked (the statement R2 signs, or the next release), an R1 certificate refused',
        'root loss: recovery root may not issue operational certificate',
        'root revocation: the recovery root revokes the main root, and signs no operational key after it',
        'validity: an expired certificate',
    ]);
});

// @lesson -- the file is what every verifier is held to, and its writer keeps each root, key and signature the file holds: a writer
// changed and not run again leaves a file that holds what the writer no longer writes.
test('@lesson the vectors written again from the committed file are that file, byte for byte: every root, key and signature kept', () => {
    assert.equal(vectorsText(buildVectors()), readFileSync(VECTORS_FILE, 'utf8'));
});
