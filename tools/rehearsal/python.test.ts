// The Python door's names given an address (python.py): each name its first line gives an address answered there by socket.getaddrinfo,
// which every connection the SDK opens asks first -- in any case of its ASCII letters, for a connection of its address's family and of no
// other --, and every other name asked of the system's getaddrinfo, one of another script that folds into a name given and the machine's
// own among them; where the line gives none, an empty map, which leaves every name to the system. The door runs as the run starts it,
// through the tests' guard in Python, on a stand-in for the SDK whose calls are lookups (testing/pythonDoor.py): a name not the machine's
// that reaches the system is refused there.
// THE TEST SHARDS HAVE NO PYTHON: it runs where GENESYSBRAIN_PYTHON names an interpreter, in the python part
// (tools/tests/shards.ts, PYTHON_FILES), and is skipped, with that reason, where it does not.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { PYTHON, PYTHON_MISSING } from '../clients/testing/python.ts';
import { PYTHON_GUARD } from '../tests/pythonGuard.ts';
import { ran } from './children.ts';
import { REPO } from './contracts.ts';

/** The calls made of the door, each a lookup: a name, and the family of the connection it is for. */
const ASKED = [
    ['core.example.invalid', 'AF_UNSPEC'], ['Core.Example.INVALID', 'AF_INET'], ['core.example.invalid', 'AF_INET6'], ['KEYCLOAK.example.invalid', 'AF_UNSPEC'],
    ['keycloak.example.invalid', 'AF_INET'], ['Keycloak.example.invalid', 'AF_UNSPEC'], ['sub.core.example.invalid', 'AF_UNSPEC'], ['core.example.invalid.', 'AF_UNSPEC'],
    ['localhost', 'AF_INET'],
] as const;

/** What the door answered each call, after `first`: the addresses with their families, or the name of the error that refused the lookup. */
async function answered(first: Readonly<Record<string, unknown>>): Promise<unknown[]> {
    const calls = ASKED.map(([name, family], at) => ({ id: String(at), op: 'lookup', inputs: { name, family }, credential: { kind: 'key', bearer: 'TEST', clientKey: 'TEST' } }));
    const door = await ran('the Python door', PYTHON, ['-I', '-B', join(REPO, PYTHON_GUARD), join(import.meta.dirname, 'testing', 'pythonDoor.py')], {
        env: { PATH: process.env.PATH, TZ: 'UTC' }, ms: 60_000, stdin: [first, ...calls].map((line) => `${JSON.stringify(line)}\n`).join(''),
    });
    assert.equal(door.status, 0, door.stderr);
    return door.stdout.trim().split('\n').map((line) => {
        const { value, failed } = JSON.parse(line) as { readonly value?: unknown; readonly failed?: string };
        return value ?? failed;
    });
}

test("the Python door answers each name its first line gives an address there, in any case, for a connection of the address's family alone, before its first call; every other name by the system's getaddrinfo, and every name where the line gives none", {
    skip: PYTHON === '' ? PYTHON_MISSING : false,
}, async () => {
    const settings = { endpoint: 'https://core.example.invalid', environment: 'dev', anchor: {} };
    const before = await answered(settings);
    assert.deepEqual(before.slice(0, -1), Array(ASKED.length - 1).fill('OffTheMachine'), 'every name not the machine\'s asked of the system, and refused there');
    assert.ok(Array.isArray(before.at(-1)), 'the machine\'s own name answered');
    const given = await answered({ ...settings, hosts: { 'core.example.invalid': '127.0.0.7', 'keycloak.example.invalid': '::1' } });
    assert.deepEqual(given, [[['AF_INET', '127.0.0.7']], [['AF_INET', '127.0.0.7']], 'gaierror', [['AF_INET6', '::1']], 'gaierror', ...before.slice(5)]);
});
