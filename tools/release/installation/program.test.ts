// The program on the clients' world of the suites (testing/world.ts): an installation written and read back, nothing differing; every table
// of the schema holding a row of its writing or named with why not, and every operation that only reads asked or named; what is kept, in
// files of its user's alone, its secrets in none of the states; a row changed, taken away or added said by the operation that reads it; what
// is written, taken and left under way later on, each a state more, and an earlier one read again; and an installation put back from a copy.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OPERATIONS } from '../../../packages/sdk/src/index.ts';
import { openCursor, sealCursor } from '../../../services/core/src/http/feedCursor.ts';
import { ticketKeyOf } from '../../../services/core/src/http/admissionTicket.ts';
import { testTicketKey } from '../../../services/core/src/http/testing/admissionTicket.ts';
import { REPO } from '../../clients/testing/world.ts';
import { asJson } from '../../rehearsal/contracts.ts';
import type { State } from './kept.ts';
import { later, read, write } from './program.ts';
import { NOT_READ, type Reading } from './readings.ts';
import { NOT_WRITTEN, TABLES } from './tables.ts';
import { installationWorld, type InstallationWorld } from './testing/world.ts';

const BOUND = { timeout: 120_000 };

/** Every kind of reading, by its operation, who asks it and whether in clear, and how many there are of each: what one left out would change. */
const KINDS: ReadonlyMap<string, number> = new Map([
    ['listProjects by owner', 1], ['listProjects by member', 1], ['listSpaces by owner', 1], ['listMembers by owner', 2],
    ['listAdministrators by owner', 1], ['listApps by owner', 1], ['listKeys by owner', 1], ['getPolicy by owner', 1],
    ['listClosingGrants by owner', 1], ['listTypes by owner', 1], ['getApp by owner', 4], ['getKey by owner', 6],
    ['getCurrentCredential by key writer', 1], ['getCurrentCredential by key rotated', 1], ['getCurrentCredential by key revoked', 1],
    ['getCurrentCredential by key before the rotation', 1], ['readChanges by key writer', 2], ['readChanges by owner', 1], ['toolRead by owner', 15],
    ['toolRead by owner, in clear', 13], ['getJob by key writer', 1], ['search by key writer', 9], ['search by end user of writer', 1],
    ['search by owner, in clear', 1], ['search by key reader, in clear', 1], ['search by member', 1], ['search by gb writer', 1],
    ['changes by gb writer', 1], ['toolRecords by owner', 3], ['toolUnitHistory by owner', 1], ['toolRecordSearch by owner', 1],
    ['toolEntity by owner', 4], ['toolPrivate by owner, in clear', 1], ['readMaskedHistory by owner', 1], ['readHistory by owner, in clear', 1],
    ['readMaskedHistory by end user of writer', 1], ['readHistory by end user of writer, in clear', 1], ['listIdentities by owner', 1],
    ['listIdentities by owner, in clear', 1], ['proposeErasure by owner', 1], ['listPersonRequests by owner', 1], ['getPersonRequest by member', 2],
    ['getErasure by owner', 2], ['getErasureRecipients by owner', 2], ['audits by the operator', 1], ['genesysbrain_spaces by host', 1],
    ['genesysbrain_search by host', 1], ['oauthToken by host', 1], ['getMaskerCertificates by no one', 1],
    ['createProject by owner administrator', 1], ['createSpace by owner administrator', 2], ['ingestMemory by key writer', 1],
    ['linkIdentities by owner administrator', 1], ['vetoIdentities by owner administrator', 1],
]);
const kindOf = ({ operation, by, input }: Reading): string => `${operation} by ${by}${asJson(input.consent).mode === 'clear' ? ', in clear' : ''}`;

/** A world the program has written in. */
async function written(t: TestContext): Promise<InstallationWorld & { readonly state: State; readAgain(options?: Parameters<typeof read>[2]): Promise<readonly string[]> }> {
    const w = await installationWorld(t, REPO);
    const n = await write(w.askers, w.kept, 'https://core.example.test', w.mcpClient, w.say);
    assert.equal(n, 1);
    return {
        ...w, state: w.kept.state(1),
        // The lines of a reading, the last of them, its count, left out: a difference each, but for what it did on the way.
        async readAgain(options = {}) {
            const from = w.said.length;
            const differing = await read(w.askers, w.kept, options, w.mcpClient, w.say);
            const lines = w.said.slice(from, -1);
            assert.equal(lines.filter((line) => !/^(?:ended|signed in again|kept as state|not at rest yet)/.test(line)).length > 0, differing > 0, w.said.at(-1));
            return lines;
        },
    };
}

test('an installation written and read back answers the same; every table holds a row of the writing or is named, and every operation that only reads is asked or named', BOUND, async (t) => {
    const w = await written(t);
    assert.deepEqual(await w.readAgain(), []);
    const { sql } = w.world.h.scratch;
    const empty: string[] = [];
    for (const table of TABLES) if ((await sql.unsafe(`SELECT 1 FROM core.${table} LIMIT 1`)).length === 0) empty.push(table);
    assert.equal(TABLES.length > 60, true, 'the tables of the DDL are read');
    assert.deepEqual(empty, Object.keys(NOT_WRITTEN), 'the tables left empty are those named, no more and no fewer');
    const kinds = new Map<string, number>();
    for (const reading of w.state.readings) kinds.set(kindOf(reading), (kinds.get(kindOf(reading)) ?? 0) + 1);
    assert.deepEqual([...kinds].sort(), [...KINDS].sort(), 'every kind of reading, as many as there are');
    const asked = new Set(w.state.readings.map(({ operation }) => operation));
    const reads = Object.entries(OPERATIONS).filter(([, operation]) => operation.safe).map(([id]) => id);
    assert.deepEqual(reads.filter((id) => !asked.has(id)), Object.keys(NOT_READ), 'the operations no reading asks are those named, no more and no fewer');
    assert.equal(w.state.readings.every(({ answer }) => answer !== null && answer !== undefined), true);
});

test('what is kept is in files of its user alone, and no state holds a secret', BOUND, async (t) => {
    const w = await written(t);
    const walk = (folder: string): readonly string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? [join(folder, entry.name), ...walk(join(folder, entry.name))] : [join(folder, entry.name)]));
    const paths = [w.kept.folder, ...walk(w.kept.folder)];
    // The CLI's own home is the CLI's to keep: its lessons hold it (tools/clients/store.test.ts).
    for (const path of paths.filter((held) => !held.startsWith(join(w.kept.home, '.')))) assert.equal(lstatSync(path).mode & 0o077, 0, path);
    const secrets = [...w.state.made.ids['key writer'] === undefined ? [] : ['writer', 'reader', 'closer', 'rotated', 'revoked', 'before the rotation'].flatMap((name) => { const { bearer, clientKey } = w.kept.key(name); return [bearer, clientKey]; }),
        ...Object.entries(asJson(w.kept.grant())).filter(([name]) => ['token', 'refresh'].includes(name)).map(([, value]) => String(value))];
    assert.equal(secrets.length, 14);
    const states = w.kept.states.map((n) => readFileSync(join(w.kept.folder, `state-${n}.json`), 'utf8')).join('\n');
    for (const secret of secrets) assert.equal(states.includes(secret), false, 'a secret in a state');
    assert.doesNotMatch(states, /gb[sker]_[A-Za-z0-9_-]{20,}/);
});

test('a row changed, taken away or added is said, by the operation that reads it and at its place', BOUND, async (t) => {
    const w = await written(t);
    const { sql } = w.world.h.scratch;
    const { ids } = w.state.made;
    /** What a change of the tables makes the program say, and that once it is undone it says nothing. */
    const says = async (what: string, change: () => Promise<unknown>, undo: () => Promise<unknown>, expected: RegExp) => {
        await change();
        const lines = await w.readAgain();
        assert.match(lines.join('\n'), expected, what);
        await undo();
        assert.deepEqual(await w.readAgain(), [], `${what}, undone`);
    };
    const [project, member] = [ids.project!, w.state.made.people.member!];
    await says('a Space renamed', () => sql`UPDATE core.clusters SET cluster_name = 'other' WHERE cluster_id = ${ids.beta!}`, () => sql`UPDATE core.clusters SET cluster_name = 'beta' WHERE cluster_id = ${ids.beta!}`,
        /^its Spaces \(listSpaces\), data\[\d\]\.name: was "beta", is "other"$/m);
    const text = 'Agent note: another text.';
    const said = ids['document the note of an agent']!;
    const [{ was }] = await sql<Array<{ was: string }>>`SELECT text AS was FROM core.passages WHERE document_id = ${said}`;
    await says('a passage rewritten', () => sql`UPDATE core.passages SET text = ${text} WHERE document_id = ${said}`, () => sql`UPDATE core.passages SET text = ${was} WHERE document_id = ${said}`,
        /^the note of an agent, page 1 \(toolRead\), data\.passages\[0\]\.text: was "Agent note: the pilot boat/m);
    const members = await sql<Array<{ subject: string; added_by: string; added_at: Date }>>`SELECT subject, added_by, added_at FROM core.cluster_members WHERE cluster_id = ${ids.alpha!} AND subject = ${member}`;
    assert.equal(members.length, 1);
    await says('a member taken away', () => sql`DELETE FROM core.cluster_members WHERE cluster_id = ${ids.alpha!} AND subject = ${member}`,
        () => sql`INSERT INTO core.cluster_members (project_id, cluster_id, subject, added_by, added_at) VALUES (${project}, ${ids.alpha!}, ${member}, ${members[0]!.added_by}, ${members[0]!.added_at})`,
        /^the members of alpha \(listMembers\), data\[\d\]: was \{.*\}, is nothing$/m);
    await says('an administrator added', () => sql`INSERT INTO core.project_admins (project_id, subject, granted_by, granted_at) VALUES (${project}, ${member}, ${w.state.made.people.owner!}, ${new Date(w.askers.clock.now())})`,
        () => sql`DELETE FROM core.project_admins WHERE project_id = ${project} AND subject = ${member}`, /^its administrators \(listAdministrators\), data\[\d\]: was nothing, is \{.*-member/m);
});

test('later on: a little written beside the rest and read with it, three things taken away, a document and a deletion left under way and waited for; each a state more, and an earlier one read again says what came after it', BOUND, async (t) => {
    const w = await written(t);
    const command = async (name: 'add' | 'take' | 'ask') => later(name, w.askers, w.kept, w.mcpClient, w.say);
    assert.equal(await command('add'), 2);
    assert.deepEqual(await w.readAgain(), []);
    const added = (await w.readAgain({ state: 1 })).join('\n');
    assert.match(added, /^the feed of alpha, from the start \(readChanges\), items\[\d+\]: was nothing, is \{/m);
    assert.equal(await command('take'), 3, w.said.slice(-6).join('\n'));
    const taken = (await w.readAgain({ state: 2 })).join('\n');
    for (const line of [/^the Spanish document, page 1 \(toolRead\), /m, /^the key rotated \(getKey\), revokedAt: was null, is "/m, /^what the key rotated says of itself \(getCurrentCredential\), /m, /^the German document, page 1 \(toolRead\), .*\[REDACTED\]/m]) assert.match(taken, line);
    assert.deepEqual(await w.readAgain(), []);
    assert.equal(await command('ask'), 4);
    assert.equal(w.kept.state(4).made.underWay.length, 1);
    // Read once the document has ended, done once; and nothing else is other than it was.
    assert.deepEqual(await w.readAgain(), ['ended, once: the document asked for before the stop']);
    // One done twice, as after a stop that lost what it had done, is said.
    const document = String(asJson(asJson(w.kept.state(4).made.underWay[0]).accepted).documentId);
    await w.world.h.scratch.sql`UPDATE core.document_changes SET changes = changes + 1 WHERE document_id = ${document}`;
    await assert.rejects(w.readAgain(), /was not done once/);
});

test('a later command writes nothing over an installation that no longer answers as its newest state says', BOUND, async (t) => {
    const w = await written(t);
    await w.world.h.scratch.sql`UPDATE core.clusters SET cluster_name = 'other' WHERE cluster_id = ${w.state.made.ids.beta!}`;
    assert.equal(await later('add', w.askers, w.kept, w.mcpClient, w.say), null);
    assert.deepEqual(w.kept.states, [1]);
});

test('read as put back from a copy: the follower\'s cursor of before it must be refused, an MCP host whose sign-in the copy does not hold signs in again, and the state it was read as is the newest from then on', BOUND, async (t) => {
    const w = await written(t);
    // The ticket key as it was: the cursor still opens, which a new key would refuse. Nothing is kept of an installation that is not as it was.
    assert.deepEqual(await w.readAgain({ restored: true }), ['the feed of alpha, from where its follower stopped (readChanges): its cursor of before the copy was not refused invalid_cursor']);
    assert.deepEqual(w.kept.states, [1]);
    // The same cursor sealed under another ticket key, as one of before a copy is put back, and the host's token one the core never gave.
    const path = join(w.kept.folder, 'state-1.json');
    const [cursor] = w.state.readings.filter(({ operation, input }) => operation === 'readChanges' && input.cursor !== undefined).map(({ input }) => String(input.cursor));
    const other = sealCursor(ticketKeyOf(randomBytes(32)), openCursor([testTicketKey()], cursor!)!);
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll(cursor!, other), { mode: 0o600 });
    const refresh = String(asJson(w.kept.grant()).refresh);
    w.kept.keepGrant({ ...asJson(w.kept.grant()), refresh: `${refresh.slice(0, -8)}${refresh.endsWith('AAAAAAAA') ? 'BBBBBBBB' : 'AAAAAAAA'}` });
    assert.deepEqual(await w.readAgain({ restored: true }), ['signed in again: the MCP host, whose sign-in was renewed after the copy', 'kept as state 2']);
    // From then on it is read, and written in, as any other: what was taken after the copy is taken again.
    assert.deepEqual(await w.readAgain(), []);
    assert.match((await w.readAgain({ state: 1 })).join('\n'), /invalid_cursor/, 'and without the word the cursor refused is a difference');
    assert.equal(await later('take', w.askers, w.kept, w.mcpClient, w.say), 3, w.said.slice(-4).join('\n'));
});
