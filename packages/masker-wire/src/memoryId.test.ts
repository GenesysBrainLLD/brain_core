// A memory id's two forms (packages/masker-wire/src/index.ts, MEMORY_ID and CLIENT_MEMORY_ID): one grammar, 32 lowercase hex, split by the
// top bit of the first digit into a client's form, the one a write binds, and the reserved form the core mints a family's other ids in;
// and the two maps onto them, which change that bit alone. The masker's payload, the core's route, the surface and the TypeScript client
// read these; the Python client its copy, held to the client's vectors.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLIENT_MEMORY_ID, MEMORY_ID, inClientForm, inReservedForm } from './index.ts';

const HEX = '0123456789abcdef';
const REST = 'f'.repeat(31);

test('the grammar is 32 lowercase hex, and the client\'s form its ids whose first digit is 0 to 7: the two forms split every id of the grammar, none of both', () => {
    for (const digit of HEX) {
        const id = digit + REST;
        assert.match(id, MEMORY_ID, digit);
        assert.equal(CLIENT_MEMORY_ID.test(id), parseInt(digit, 16) < 8, `first digit ${digit}`);
    }
    for (const text of ['', 'f'.repeat(31), 'f'.repeat(33), `0${'F'.repeat(31)}`, `0${'g'.repeat(31)}`, ` ${'0'.repeat(31)}`, `${'0'.repeat(32)}\n`, `０${'0'.repeat(31)}`]) {
        assert.doesNotMatch(text, MEMORY_ID, JSON.stringify(text));
        assert.doesNotMatch(text, CLIENT_MEMORY_ID, JSON.stringify(text));
    }
});

test('the two maps change the first digit\'s top bit alone: a client\'s id is its own in the client\'s form, a minted one its own in the reserved form, and each map lands every id in its form', () => {
    for (const digit of HEX) {
        const id = digit + REST;
        const client = inClientForm(id);
        const reserved = inReservedForm(id);
        assert.match(client, CLIENT_MEMORY_ID, `${digit}: in the client's form`);
        assert.match(reserved, MEMORY_ID, `${digit}: of the grammar`);
        assert.doesNotMatch(reserved, CLIENT_MEMORY_ID, `${digit}: in the reserved form`);
        assert.equal(client.slice(1), REST, 'every other digit as it was');
        assert.equal(reserved.slice(1), REST, 'every other digit as it was');
        assert.equal(parseInt(client[0] as string, 16), parseInt(digit, 16) & 0x7);
        assert.equal(parseInt(reserved[0] as string, 16), parseInt(digit, 16) | 0x8);
        assert.equal(inClientForm(client), client, 'a client\'s id is its own');
        assert.equal(inReservedForm(reserved), reserved, 'a minted id is its own');
        assert.equal(inClientForm(reserved), client, 'the forms differ by that bit alone');
    }
    for (const text of ['', 'F'.repeat(32), 'f'.repeat(31), 'g'.repeat(32)]) {
        assert.throws(() => inClientForm(text), /32 lowercase hex/, JSON.stringify(text));
        assert.throws(() => inReservedForm(text), /32 lowercase hex/, JSON.stringify(text));
    }
});
