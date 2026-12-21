// @lesson The client's `state`, which anyone writes with no credential, sealed for the browser and never stored (stateCookie.ts): sealed
// and opened byte for byte, a new IV for each; a cookie altered in any segment, of another key or form, holding a member outside its
// form, or past its flow's life, opens to nothing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { bearerSecretHash } from '../bearer/bearerSecret.ts';
import { ticketKeyOf } from '../http/admissionTicket.ts';
import { testTicketKey } from '../http/testing/admissionTicket.ts';
import { OAUTH_STATE_MAX } from '../../../../packages/surface/src/index.ts';
import { isClientState, openState, sealState, stateKeyOf, type StateKey } from './stateCookie.ts';

const KEY = stateKeyOf(testTicketKey());
const AT = Date.UTC(2026, 10, 27, 12, 0, 0);
const FLOW = bearerSecretHash('TEST-provider-state');
const seal = (state: string | null, endsAtMs = AT + 600_000) => sealState(KEY, { stateHash: FLOW, state, endsAtMs });

/** A sealing of any plaintext under `key`, in the cookie's form: what only the key's holder writes, to hold each member's form. */
function sealedText(key: StateKey, plaintext: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
    cipher.setAAD(Buffer.from('gbst1', 'ascii'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return ['gbst1', iv.toString('base64url'), ciphertext.toString('base64url'), cipher.getAuthTag().toString('base64url')].join('.');
}

test('a state sealed opens to itself, byte for byte, with the flow it names; none opens to none; each sealing is new', () => {
    const states = ['', 'TEST-state', ' !"#$%&\'()*+,-./09:;<=>?@AZ[\\]^_`az{|}~', 'tessa_coppervale 12500 EUR', '~'.repeat(OAUTH_STATE_MAX), null];
    for (const state of states) assert.deepEqual(openState(KEY, seal(state), AT), { ok: true, stateHash: FLOW, state }, JSON.stringify(state));
    assert.notEqual(seal('TEST-state'), seal('TEST-state'), 'a new IV for each');
    assert.ok(seal('~'.repeat(OAUTH_STATE_MAX)).length < 4096 - 100, 'the longest state\'s cookie, under a browser\'s 4 KiB with its attributes');
});

test('a state is OAuth\'s characters, printable ASCII, OAUTH_STATE_MAX at most: what the authorization endpoint takes', () => {
    for (const state of ['', 'a', ' ~', 'x'.repeat(OAUTH_STATE_MAX)]) assert.equal(isClientState(state), true, state);
    for (const state of ['\u0000', 'a\tb', 'a\nb', '\u007f', 'caf\u00e9', '\u{1F600}', 'x'.repeat(OAUTH_STATE_MAX + 1)]) assert.equal(isClientState(state), false, JSON.stringify(state));
});

test('a cookie altered in any character of its segments, of another key, of another form or none opens to nothing', () => {
    const cookie = seal('TEST-state');
    const parts = cookie.split('.');
    for (let at = 1; at < parts.length; at++) {
        const part = parts[at] as string;
        for (const offset of [0, Math.floor(part.length / 2), part.length - 1]) {
            const flipped = part.slice(0, offset) + (part[offset] === 'A' ? 'B' : 'A') + part.slice(offset + 1);
            const altered = [...parts.slice(0, at), flipped, ...parts.slice(at + 1)].join('.');
            assert.deepEqual(openState(KEY, altered, AT), { ok: false, reason: 'state_cookie_invalid' }, `segment ${at}, offset ${offset}`);
        }
    }
    const otherKey = stateKeyOf(ticketKeyOf(createHash('sha256').update('TEST MATERIAL ONLY: another core').digest()));
    assert.deepEqual(openState(otherKey, cookie, AT), { ok: false, reason: 'state_cookie_invalid' }, 'another core\'s key');
    for (const text of [null, '', 'gbst1', `gbst2.${parts.slice(1).join('.')}`, `${cookie}.x`, parts.slice(0, 3).join('.'), cookie.replace(/=*$/, '=')]) {
        assert.deepEqual(openState(KEY, text, AT), { ok: false, reason: 'state_cookie_invalid' }, JSON.stringify(text));
    }
    assert.deepEqual(openState(KEY, cookie, AT), { ok: true, stateHash: FLOW, state: 'TEST-state' }, 'the control');
});

test('a cookie of the key holds its three members, each in its form, or opens to nothing', () => {
    const members = (over: Record<string, unknown>) => sealedText(KEY, JSON.stringify({ exp: AT + 600_000, sh: FLOW, st: 'TEST-state', ...over }));
    for (const [why, over] of [
        ['a state outside its characters', { st: 'a\nb' }], ['a state past its bound', { st: 'x'.repeat(OAUTH_STATE_MAX + 1) }], ['a state of no string', { st: 12_500 }],
        ['a digest of another form', { sh: FLOW.toUpperCase() }], ['an end of no instant', { exp: 'tomorrow' }], ['a member more', { name: 'tessa' }],
    ] as const) assert.deepEqual(openState(KEY, members(over), AT), { ok: false, reason: 'state_cookie_invalid' }, why);
    assert.deepEqual(openState(KEY, sealedText(KEY, 'not json'), AT), { ok: false, reason: 'state_cookie_invalid' }, 'no JSON');
    assert.deepEqual(openState(KEY, members({}), AT), { ok: true, stateHash: FLOW, state: 'TEST-state' }, 'the control');
});

test('a cookie ends with its flow: open to its last millisecond, expired at its end', () => {
    const cookie = seal('TEST-state', AT + 600_000);
    assert.equal(openState(KEY, cookie, AT + 599_999).ok, true);
    assert.deepEqual(openState(KEY, cookie, AT + 600_000), { ok: false, reason: 'state_cookie_expired' });
});

test('the cookies\' key is derived from the tickets\', and is not it: a cookie sealed under the tickets\' key opens to nothing', () => {
    const tickets = testTicketKey();
    assert.notDeepEqual(KEY.export(), tickets.export());
    const underTickets = sealState(tickets, { stateHash: FLOW, state: 'TEST-state', endsAtMs: AT + 600_000 });
    assert.deepEqual(openState(KEY, underTickets, AT), { ok: false, reason: 'state_cookie_invalid' });
});
