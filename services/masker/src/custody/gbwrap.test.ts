// gbwrap/1, held to its vectors in both directions and to a second implementation: every positive vector sealed stage
// by stage with its nonce gives its blob and opens to its secret; every negative vector is refused with its code, in
// docs/architecture/formats/custody.md's order; the custody opens the vectors' wraps as the format does; the oracle written from docs/architecture/formats/custody.md alone, in
// Python with no library, agrees byte for byte, and refuses a corrupted copy; and a nonce is fresh at every seal.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PYTHON_GUARD } from '../../../../tools/tests/pythonGuard.ts';
import { deriveTagKeys } from '../tags/keys.ts';
import {
    SELF_WRAP_BYTES, WRAP_KID_LABEL, WrapRefused, assertWrapFields, openSelfWrap, refuseWrap, sealSelfWrap, wrapAssociatedData, type WrapCode,
} from './gbwrap.ts';
import { CONTINUATION_KID_LABEL, symmetricKid } from './keyring.ts';
import { testCustody } from './testing/material.ts';
import type { WrapPurpose } from './types.ts';

type Row = {
    readonly name: string; readonly purpose: WrapPurpose; readonly workspace: string; readonly space: string | null; readonly recipient: string;
    readonly counter: number; readonly blob: string; readonly use: 'encrypt' | 'decrypt'; readonly code?: WrapCode;
    readonly key?: string; readonly secret?: string; readonly nonce?: string; readonly aad?: string;
};
const VECTORS = join(import.meta.dirname, 'vectors.json');
const vectors = JSON.parse(readFileSync(VECTORS, 'utf8')) as {
    readonly wrapKeys: Record<string, { readonly key: string; readonly kid: string }>;
    readonly ring: readonly string[];
    readonly continuationKid: { readonly key: string; readonly label: string; readonly kid: string };
    readonly positive: readonly Row[];
    readonly negative: readonly Row[];
};
const hex = (s: string) => Uint8Array.from(Buffer.from(s, 'hex'));
const toHex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const once = (bytes: Uint8Array) => {
    let used = false;
    return (n: number) => {
        assert.ok(!used && n === bytes.length, 'one draw, of the nonce\'s length');
        used = true;
        return bytes;
    };
};
const ring = new Map(vectors.ring.map((n) => [vectors.wrapKeys[n].kid, hex(vectors.wrapKeys[n].key)]));

/** docs/architecture/formats/custody.md's opening, in order, over the format's functions: the fields, the key the recipient names, the AEAD, the use. */
function openRow(row: Row): Uint8Array {
    const fields = { purpose: row.purpose, workspace: row.workspace, space: row.space, recipient: row.recipient, counter: row.counter };
    assertWrapFields(fields);
    const blob = hex(row.blob);
    if (blob.length !== SELF_WRAP_BYTES) refuseWrap('wrap_malformed', 'the blob\'s length');
    const key = ring.get(row.recipient);
    if (key === undefined) refuseWrap('wrap_key_unknown', 'no K_wrap held');
    const secret = openSelfWrap(key, fields, blob);
    if (row.purpose === 4 && row.use === 'encrypt') refuseWrap('epoch_retired', 'retired');
    return secret;
}

function codeOf(f: () => unknown): string {
    try {
        f();
        return 'opened';
    } catch (error) {
        if (error instanceof WrapRefused) return error.code;
        throw error;
    }
}

test('the vectors cover each purpose, the four codes and the fields one by one', () => {
    for (const purpose of [1, 2, 4]) assert.ok(vectors.positive.some((v) => v.purpose === purpose), `purpose ${purpose}`);
    const codes = new Set(vectors.negative.map((v) => v.code));
    assert.deepEqual([...codes].sort(), ['epoch_retired', 'wrap_key_unknown', 'wrap_malformed', 'wrap_unopenable']);
    assert.ok(vectors.positive.some((v) => v.counter === 2 ** 31 - 1) && vectors.positive.some((v) => v.counter === 0));
    assert.equal(vectors.positive.find((v) => v.workspace.length === 128)?.space?.length, 128);
    assert.equal(vectors.positive.every((v) => v.blob.length / 2 === 60), true);
});

test('the kids: K_wrap\'s HMAC under "gbwrap/1 kid", K_cont\'s under "gbcap/1 kid"', () => {
    for (const { key, kid } of Object.values(vectors.wrapKeys)) assert.equal(symmetricKid(hex(key), WRAP_KID_LABEL), kid);
    const c = vectors.continuationKid;
    assert.equal(c.label, CONTINUATION_KID_LABEL);
    assert.equal(symmetricKid(hex(vectors.wrapKeys[c.key].key), CONTINUATION_KID_LABEL), c.kid);
    assert.notEqual(c.kid, vectors.wrapKeys[c.key].kid, 'one key, two labels, two kids');
});

test('each positive vector sealed with its nonce gives its blob, stage by stage, and opens to its secret', () => {
    for (const v of vectors.positive) {
        const fields = { purpose: v.purpose, workspace: v.workspace, space: v.space, recipient: v.recipient, counter: v.counter };
        assert.equal(toHex(wrapAssociatedData(fields)), v.aad, `${v.name}: the associated data`);
        const blob = sealSelfWrap(hex(vectors.wrapKeys[v.key as string].key), fields, hex(v.secret as string), once(hex(v.nonce as string)));
        assert.equal(toHex(blob), v.blob, `${v.name}: the blob`);
        assert.equal(toHex(openRow(v)), v.secret, `${v.name}: opened`);
    }
});

test('each negative vector is refused with its code, in the format\'s order', () => {
    const failed = vectors.negative.filter((v) => codeOf(() => openRow(v)) !== v.code).map((v) => `${v.name}: ${codeOf(() => openRow(v))}, not ${v.code}`);
    assert.deepEqual(failed, []);
    assert.ok(vectors.negative.length >= 40);
});

test('the custody opens the vectors\' self wraps as the format does: the same secrets, the same codes, the root as its derived keys', async () => {
    const wrapKeys = vectors.ring.map((n) => ({ kid: vectors.wrapKeys[n].kid, key: hex(vectors.wrapKeys[n].key) }));
    const { custody } = await testCustody({ wrapKeys });
    const open = (v: Row): Uint8Array | ReturnType<typeof deriveTagKeys> => {
        const wrap = { purpose: v.purpose, space: v.space, counter: v.counter, kid: v.recipient, blob: hex(v.blob) };
        const root = v.purpose === 1 || (v.purpose === 4 && v.space === null) || (v.purpose !== 2 && v.purpose !== 4);
        return root ? custody.openRoot(v.workspace, wrap) : custody.openEpochKey(v.workspace, v.space as string, wrap, v.use);
    };
    let checked = 0;
    for (const v of vectors.positive) {
        if (v.purpose === 4 && v.space === null) {
            assert.equal(codeOf(() => open(v)), 'epoch_retired', `${v.name}: a root opens to mask alone`);
        } else if (v.purpose === 1) {
            assert.deepEqual(open(v), deriveTagKeys(hex(v.secret as string)), v.name);
        } else {
            assert.equal(toHex(open(v) as Uint8Array), v.secret, v.name);
        }
        checked += 1;
    }
    for (const v of vectors.negative) {
        assert.equal(codeOf(() => open(v)), v.code, v.name);
        checked += 1;
    }
    assert.ok(checked >= 40, `${checked} rows through the custody`);
});

test('a second implementation, written from the format\'s text alone in Python with no library, agrees byte for byte, and names a corrupted copy', () => {
    const oracle = join(import.meta.dirname, 'testing', 'gbwrap_oracle.py');
    // Through the tests' guard in Python, as every Python process of a run (tools/tests/confinement.py).
    const guard = join(import.meta.dirname, '..', '..', '..', '..', PYTHON_GUARD);
    const run = (file: string) => spawnSync('python3', ['-I', guard, oracle, file], { encoding: 'utf8', timeout: 120_000, env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
    const agreed = run(VECTORS);
    assert.equal(agreed.status, 0, agreed.stdout + agreed.stderr);
    assert.match(agreed.stdout, /^gbwrap\/1 oracle: 4 primitives held to their standards, 9 positive and 40 negative vectors, 80 stages compared, 0 disagree\n$/);
    // The control: one blob changed and one code changed are each named, and the run is red.
    const dir = mkdtempSync(join(tmpdir(), 'gbwrap-oracle-'));
    try {
        const copy = JSON.parse(readFileSync(VECTORS, 'utf8'));
        const blob = Buffer.from(copy.positive[2].blob, 'hex');
        blob[30] ^= 0x01;
        copy.positive[2].blob = blob.toString('hex');
        copy.negative[3].code = 'wrap_key_unknown';
        writeFileSync(join(dir, 'vectors.json'), JSON.stringify(copy));
        const refused = run(join(dir, 'vectors.json'));
        assert.equal(refused.status, 1, refused.stdout + refused.stderr);
        assert.match(refused.stdout, new RegExp(`DISAGREE ${copy.positive[2].name}: the blob is `));
        assert.match(refused.stdout, new RegExp(`DISAGREE ${copy.negative[3].name}: the code is wrap_unopenable, the vectors say wrap_key_unknown`));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('a nonce is drawn fresh at every seal: one secret sealed twice under one key and one row gives two blobs that both open', () => {
    const key = hex(vectors.wrapKeys.test.key);
    const fields = { purpose: 1, workspace: 'prj_vectors', space: null, recipient: vectors.wrapKeys.test.kid, counter: 0 } as const;
    const secret = new Uint8Array(32).fill(7);
    const [a, b] = [sealSelfWrap(key, fields, secret), sealSelfWrap(key, fields, secret)];
    assert.notEqual(toHex(a.subarray(0, 12)), toHex(b.subarray(0, 12)));
    assert.deepEqual([openSelfWrap(key, fields, a), openSelfWrap(key, fields, b)], [secret, secret]);
});

test('a self wrap is sealed under the K_wrap its recipient names', () => {
    const fields = { purpose: 2, workspace: 'prj_vectors', space: 'space_ops', recipient: vectors.wrapKeys.other.kid, counter: 0 } as const;
    assert.equal(codeOf(() => sealSelfWrap(hex(vectors.wrapKeys.test.key), fields, new Uint8Array(32))), 'wrap_malformed');
    assert.equal(sealSelfWrap(hex(vectors.wrapKeys.other.key), fields, new Uint8Array(32)).length, 60, 'the control: its own key');
    assert.equal(codeOf(() => sealSelfWrap(hex(vectors.wrapKeys.other.key), fields, new Uint8Array(31))), 'wrap_malformed', 'a secret is 32 bytes');
});
