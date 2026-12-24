// What a project's creation asks the account service for (registration.ts): the project named by the request, the same asked again and
// another for another creator, another operation, another account or another owner key; its id in the grammar the server mints, its
// incarnation in a UUIDv4's form; and the derivation's answer for a request written here, so that a release that changed it would ask for
// a second place for every creation in flight.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MINTED_PROJECT_ID } from '../../../../packages/seal/src/formats.ts';
import { createProjectRegistrar } from './registration.ts';

const askPlace = async () => ({ allowed: true as const });
const registrar = createProjectRegistrar({ askPlace }, new Uint8Array(32).fill(7));
const asked = { subject: 'TEST-creator', keyDigest: 'ab'.repeat(32) };

test('the same request names the same project; another creator, operation, account or owner key, another id and another incarnation', () => {
    const named = registrar.identify(asked);
    assert.deepEqual(registrar.identify({ ...asked }), named);
    assert.match(named.project, MINTED_PROJECT_ID);
    assert.match(named.incarnation, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const others = [
        registrar.identify({ ...asked, subject: 'TEST-another' }), registrar.identify({ ...asked, keyDigest: 'cd'.repeat(32) }),
        registrar.identify({ ...asked, account: 'org_1' }), registrar.identify({ ...asked, account: 'org_2' }),
        createProjectRegistrar({ askPlace }, new Uint8Array(32).fill(8)).identify(asked),
    ];
    assert.equal(new Set([named, ...others].map((each) => each.project)).size, 6);
    assert.equal(new Set([named, ...others].map((each) => each.incarnation)).size, 6);
});

test('the derivation is kept from a release to the next: this request, this project', () => {
    assert.deepEqual(registrar.identify(asked), { project: 'prj_8e1b81e1d66574cf5fa29788', incarnation: 'c0fae7ad-b417-4c3d-9cc4-42a207280b7c' });
});
