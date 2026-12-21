// A follower's cursor (feedCursor.ts): what it seals opens whole under the key that sealed it or the one before its rotation, a byte altered
// anywhere or another form opens as none, and its text holds no Space's id and no filter, a cursor of 50 Spaces within a page cursor's bound.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { PAGE_CURSOR_MOST } from '../../../../packages/masker-wire/src/index.ts';
import { spaceIdOf } from '../../../../packages/seal/src/testing/ids.ts';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { openState, sealState, stateKeyOf } from '../oauth/stateCookie.ts';
import { ticketKeyOf } from './admissionTicket.ts';
import { CURSOR_FORM, digestOf, openCursor, sealCursor, spaceTagOf, type FeedCursor } from './feedCursor.ts';

const keyOf = (label: string) => ticketKeyOf(createHash('sha256').update(`TEST MATERIAL ONLY: ${label}`).digest());
const [CURRENT, PREVIOUS, OTHER] = [keyOf('the ticket key'), keyOf('the ticket key before'), keyOf('another core\'s key')];
const SPACES = Array.from({ length: 50 }, (_, i) => spaceIdOf(`space-${i}`));
const CURSOR: FeedCursor = {
    ticket: 2 ** 40 + 7, at: Date.UTC(2026, 11, 13, 9, 30), head: true, generation: 12,
    digest: digestOf(['prj', 'inc', 'subject', 'person-a', ['typ_x'], ['mine'], 'document']), poll: digestOf(['credential', null, 'prj', SPACES, ['typ_x'], ['mine'], 'document']),
    spaces: SPACES.map((id, i) => spaceTagOf(id, ['o', 'p', 'op'][i % 3]!)),
};

// @lesson -- red with a field written at one offset and read at another, or a Space's tag lost (feedCursor.ts, sealCursor and openCursor).
test('a cursor opens as it was sealed, each field and each Space\'s tag, its text new at every seal, within a page cursor\'s bound at 50 Spaces, naming no Space and no filter', () => {
    const text = sealCursor(CURRENT, CURSOR);
    assert.ok(text.startsWith(`${CURSOR_FORM}.`) && text.length <= PAGE_CURSOR_MOST, `${text.length} characters`);
    assert.deepEqual(openCursor([CURRENT], text), CURSOR);
    assert.deepEqual(openCursor([CURRENT], sealCursor(CURRENT, { ...CURSOR, head: false, spaces: [] })), { ...CURSOR, head: false, spaces: [] });
    assert.notEqual(sealCursor(CURRENT, CURSOR), text, 'a new salt and IV at every seal');
    for (const id of SPACES) assert.ok(!text.includes(id.slice(4)), 'no Space by its id');
    for (const digest of [CURSOR.digest, CURSOR.poll]) assert.ok(!Buffer.from(text.slice(CURSOR_FORM.length + 1), 'base64url').includes(digest), 'no digest in clear');
});

// The form's first bytes, after its name: the salt, 16, then the IV, 12. @lesson -- red with one salt for every seal, or one IV (feedCursor.ts,
// sealCursor): the cursors of a key sealed under one derived key, or under one key and one IV, which GCM never survives.
test('64 seals of one cursor draw 64 salts and 64 IVs, each its own', () => {
    const bodies = Array.from({ length: 64 }, () => Buffer.from(sealCursor(CURRENT, CURSOR).slice(CURSOR_FORM.length + 1), 'base64url'));
    const salts = new Set(bodies.map((body) => body.subarray(0, 16).toString('hex')));
    const ivs = new Set(bodies.map((body) => body.subarray(16, 28).toString('hex')));
    assert.deepEqual([salts.size, ivs.size], [64, 64]);
});

// @lesson -- red with the seal's check dropped, the form's associated data left out, or a segment past the body read (feedCursor.ts, openCursor).
test('a cursor altered in any byte, of another form, with a segment more or none, opens as none', () => {
    const text = sealCursor(CURRENT, { ...CURSOR, spaces: CURSOR.spaces.slice(0, 2) });
    const body = Buffer.from(text.slice(CURSOR_FORM.length + 1), 'base64url');
    for (let i = 0; i < body.length; i += 1) {
        const altered = Buffer.from(body);
        altered[i] = altered[i]! ^ 0x01;
        assert.equal(openCursor([CURRENT], `${CURSOR_FORM}.${altered.toString('base64url')}`), null, `byte ${i}`);
    }
    for (const other of [`gbfc2.${body.toString('base64url')}`, CURSOR_FORM, `${text}.x`, `${CURSOR_FORM}.${body.subarray(0, 40).toString('base64url')}`, `${CURSOR_FORM}.!`, '']) {
        assert.equal(openCursor([CURRENT], other), null, other.slice(0, 12));
    }
});

// The two texts the core seals with its one seal under keys of one ticket key, each laid out in the other's form as well: neither opens as the
// other, each its own form, its own derivation and its own associated data.
test('under one ticket key a state cookie opens as no cursor and a cursor as no state cookie, in its own form or laid out in the other\'s', () => {
    const cookieKey = stateKeyOf(CURRENT);
    const at = Date.UTC(2026, 11, 13, 9, 30);
    const cookie = sealState(cookieKey, { stateHash: bearerSecretHash('TEST-provider-state'), state: 'TEST-state', endsAtMs: at + 600_000 });
    const [, iv, ciphertext, tag] = cookie.split('.').map((part) => Buffer.from(part, 'base64url'));
    const cookieAsCursor = `${CURSOR_FORM}.${Buffer.concat([randomBytes(16), iv!, ciphertext!, tag!]).toString('base64url')}`;
    for (const text of [cookie, cookieAsCursor]) assert.equal(openCursor([CURRENT, PREVIOUS], text), null, text.slice(0, 8));
    const cursor = sealCursor(CURRENT, CURSOR);
    const body = Buffer.from(cursor.slice(CURSOR_FORM.length + 1), 'base64url');
    const cursorAsCookie = ['gbst1', body.subarray(16, 28), body.subarray(28, body.length - 16), body.subarray(body.length - 16)]
        .map((part) => (typeof part === 'string' ? part : part.toString('base64url'))).join('.');
    for (const text of [cursor, cursorAsCookie]) assert.deepEqual(openState(cookieKey, text, at), { ok: false, reason: 'state_cookie_invalid' }, text.slice(0, 8));
    assert.deepEqual([openCursor([CURRENT], cursor), openState(cookieKey, cookie, at).ok], [CURSOR, true], 'the controls');
});

// @lesson -- red with a cursor opened under its first key alone, or under any key (feedCursor.ts, openCursor): a routine rotation loses
// every follower's cursor, or another core's opens.
test('a cursor sealed under the key before its rotation opens while that key is kept, and under no other', () => {
    const before = sealCursor(PREVIOUS, CURSOR);
    assert.deepEqual(openCursor([CURRENT, PREVIOUS], before), CURSOR);
    assert.equal(openCursor([CURRENT], before), null, 'its key no longer kept');
    assert.deepEqual(openCursor([CURRENT, PREVIOUS], sealCursor(CURRENT, CURSOR)), CURSOR);
    assert.equal(openCursor([CURRENT, PREVIOUS], sealCursor(OTHER, CURSOR)), null);
    assert.equal(openCursor([CURRENT], sealCursor(keyOf(randomBytes(8).toString('hex')), CURSOR)), null);
});
