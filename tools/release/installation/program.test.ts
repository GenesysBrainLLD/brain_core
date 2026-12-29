// The program on the clients' world of the suites (testing/world.ts): an installation written once, then read back, nothing differing; every
// table of the schema holding a row of its writing or named with why not, and every operation that only reads asked or named; what is kept,
// in files of its user's alone, its secrets in none of the states; a row changed, taken away or added said by the operation that reads it;
// nothing kept of an installation that answers otherwise than it must, and nothing written over it. What is written later on, all of it as
// it should be, is later.test.ts's.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OPERATIONS } from '../../../packages/sdk/src/index.ts';
import { RECORD_SEARCH_K } from '../../../services/core/src/repositories/storeReads.ts';
import { BY_A_DOUBLE } from '../../product/testing/modelAnswers.ts';
import { asJson, listOf } from '../../rehearsal/contracts.ts';
import type { Called } from './clients.ts';
import { VALUES_READ } from './material.ts';
import type { State } from './kept.ts';
import { later, settledReadings, written } from './program.ts';
import { NOT_READ, REFUSED, refusedAs, type Reading } from './readings.ts';
import { NOT_WRITTEN, TABLES } from './tables.ts';
import { Writer, add } from './write.ts';
import { writtenWorld } from './testing/world.ts';

/** Every kind of reading, by its operation, who asks it and whether in clear, and how many there are of each: what one left out would change. */
const KINDS: ReadonlyMap<string, number> = new Map([
    ['listProjects by owner', 1], ['listProjects by member', 1], ['listSpaces by owner', 1], ['listMembers by owner', 2],
    ['listAdministrators by owner', 1], ['listApps by owner', 1], ['listKeys by owner', 1], ['getPolicy by owner', 1],
    ['listClosingGrants by owner', 1], ['listTypes by owner', 1], ['getApp by owner', 5], ['getKey by owner', 7],
    ['listKeys by deputy', 1], ['listKeys by member', 1], ['search by member', 2], ['getCurrentCredential by the session kept', 1],
    ['getCurrentCredential by key writer', 1], ['getCurrentCredential by key rotated', 1], ['getCurrentCredential by key revoked', 1],
    ['getCurrentCredential by key before the rotation', 1], ['getCurrentCredential by key of the app removed', 1],
    ['readChanges by key writer', 3], ['readChanges by owner', 1], ['toolRead by owner', 17], ['getJob by key writer', 1],
    ['search by key writer', 11], ['search by end user of writer', 1], ['search by owner, in clear', 11],
    ['search by key reader, in clear', 1], ['search by gb writer', 1], ['changes by gb writer', 1], ['toolRecords by owner', 3],
    ['toolUnitHistory by owner', 1], ['toolRecordSearch by owner', 1], ['toolEntity by owner', 4], ['toolPrivate by owner, in clear', 1],
    ['listConversations by owner', 1], ['listConversations by end user of writer', 1], ['readMaskedHistory by owner', 2], ['readHistory by owner, in clear', 2], ['readMaskedHistory by end user of writer', 1],
    ['readHistory by end user of writer, in clear', 1], ['listIdentities by owner', 1], ['listIdentities by owner, in clear', 1],
    ['proposeErasure by owner', 2], ['listPersonRequests by owner', 1], ['getPersonRequest by member', 2], ['getErasure by owner', 2],
    ['getErasureRecipients by owner', 2], ['audits by the operator', 1], ['genesysbrain_spaces by host', 1],
    ['genesysbrain_search by host', 1], ['genesysbrain_search by host, in clear', 1], ['oauthToken by host', 1],
    ['getMaskerCertificates by no one', 1], ['createProject by owner administrator', 1], ['createSpace by owner administrator', 2],
    ['ingestMemory by key writer', 1], ['linkIdentities by owner administrator', 1], ['vetoIdentities by owner administrator', 1],
]);
/** What the texts write of each kind, read in clear beside its tag somewhere; and what the policy lets no one read in clear. */
const IN_CLEAR = ['Ida Rowntree', 'Lucía Bermejo', 'Penhallow Shipping', 'Calder Bay', 'example.org', '£12,400', 'quay@tarnwick.example', 'GB82 WEST 1234 5698 7654 32', VALUES_READ.phone, VALUES_READ.dob, `${VALUES_READ.street}, Calder Bay`];
const FORBIDDEN = '4111 1111 1111 1111';
const kindOf = ({ operation, by, input }: Reading): string => `${operation} by ${by}${asJson(input.consent).mode === 'clear' ? ', in clear' : ''}`;

test('an installation the program has written in', { timeout: 300_000 }, async (t) => {
    const w = await writtenWorld(t);

    await t.test('read back, it answers the same; every table holds a row of the writing or is named, and every operation that only reads is asked or named', async () => {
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
        assert.equal(new Set(w.state.readings.map(({ name }) => name)).size, w.state.readings.length, 'each reading by a name of its own');
        assert.deepEqual(Object.fromEntries(w.state.readings.flatMap(({ name, answer }) => { const code = refusedAs(answer); return code === null ? [] : [[name, code]]; })), REFUSED, 'the readings refused are those named');
        assert.match(w.said.join('\n'), new RegExp(`^kept as state 1: ${w.state.readings.length} readings, ${Object.keys(REFUSED).length} of them refusals \\(the app removed: app_not_found; `, 'm'));
        // What is asked in clear is read in clear: a value of each kind the texts write, and none of a kind the policy forbids.
        const clear = w.state.readings.filter(({ input }) => asJson(input.consent).mode === 'clear').map(({ name, answer }) => ({ name, effective: asJson(asJson(answer).presentation).effective, text: JSON.stringify(answer) }));
        assert.deepEqual(clear.filter(({ effective }) => effective === undefined || effective === 'masked').map(({ name }) => name), []);
        assert.deepEqual(IN_CLEAR.filter((value) => !clear.some(({ text }) => text.includes(`"value":"${value}"`))), []);
        assert.equal(w.state.readings.some(({ answer }) => JSON.stringify(answer).includes(FORBIDDEN)), false);
        // An answer of the chat stands, resting on what is left, and the one a name was shown for among them.
        const kept = listOf(asJson(w.state.readings.find(({ name }) => name === 'the conversation kept private, in clear')?.answer).data);
        assert.equal(kept.filter(({ role, text }) => role === 'answer' && String(text).startsWith(BY_A_DOUBLE)).length > 1, true);
    });

    await t.test('what is kept is in files of its user alone, and no state holds a secret', async () => {
        const walk = (folder: string): readonly string[] => readdirSync(folder, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? [join(folder, entry.name), ...walk(join(folder, entry.name))] : [join(folder, entry.name)]));
        const paths = [w.kept.folder, ...walk(w.kept.folder)];
        // The CLI's own home is the CLI's to keep: its lessons hold it (tools/clients/store.test.ts).
        for (const path of paths.filter((held) => !held.startsWith(join(w.kept.home, '.')))) assert.equal(lstatSync(path).mode & 0o077, 0, path);
        const secrets = [...w.state.made.ids['key writer'] === undefined ? [] : ['writer', 'reader', 'closer', 'rotated', 'revoked', 'before the rotation', 'of the app removed'].flatMap((name) => { const { bearer, clientKey } = w.kept.key(name); return [bearer, clientKey]; }),
            ...Object.entries(asJson(w.kept.grant())).filter(([name]) => ['token', 'refresh'].includes(name)).map(([, value]) => String(value))];
        secrets.push(w.kept.session(1).bearer, w.kept.session(1).clientKey);
        assert.equal(secrets.length, 18);
        const states = w.kept.states.map((n) => readFileSync(join(w.kept.folder, `state-${n}.json`), 'utf8')).join('\n');
        for (const secret of secrets) assert.equal(states.includes(secret), false, 'a secret in a state');
        assert.doesNotMatch(states, /gb[sker]_[A-Za-z0-9_-]{20,}/);
    });

    await t.test('a row changed, taken away or added is said, by the operation that reads it and at its place', async () => {
        const { sql } = w.world.h.scratch;
        const { ids } = w.state.made;
        /** What a change of the tables makes the program say; undone, as the last reading shows of them all. */
        const says = async (what: string, change: () => Promise<unknown>, undo: () => Promise<unknown>, expected: RegExp) => {
            await change();
            const lines = await w.readAgain();
            assert.match(lines.join('\n'), expected, what);
            await undo();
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
        const [{ at }] = await sql<Array<{ at: string }>>`SELECT revoked_at::text AS at FROM core.project_admins WHERE project_id = ${project} AND subject = ${member}`;
        await says('one who administers no more let in again', () => sql`UPDATE core.project_admins SET revoked_at = NULL, revoked_by = NULL WHERE project_id = ${project} AND subject = ${member}`,
            () => sql`UPDATE core.project_admins SET revoked_at = ${at}::timestamptz, revoked_by = ${w.state.made.people.owner!} WHERE project_id = ${project} AND subject = ${member}`,
            /^its keys, to one who administers no more \(listKeys\), the answer: was \{"refused":[\s\S]*^its administrators \(listAdministrators\), data\[\d\]: was nothing, is \{.*-member|^its administrators \(listAdministrators\), data\[\d\]: was nothing, is \{.*-member[\s\S]*^its keys, to one who administers no more \(listKeys\), the answer: was \{"refused":/m);
        assert.deepEqual(await w.readAgain(), [], 'each undone, nothing differs');
    });

    // @lesson -- red with the stand-in's records of one kind alike: a Space held more of them than the search for the nearest takes, which gives
    // those its index meets first, and an installation on a copy restored answered the same question by others.
    await t.test('@lesson the records\' vectors laid down again in another order, as a restore may lay them, nothing differs: a Space holds more than the nearest a search takes, and no two alike', async () => {
        const { sql } = w.world.h.scratch;
        const [{ most, alike }] = await sql<Array<{ most: number; alike: number }>>`SELECT max(n)::int AS most, max(n - own)::int AS alike
            FROM (SELECT count(*) AS n, count(DISTINCT embedding::text) AS own FROM core.record_vectors WHERE embedding IS NOT NULL GROUP BY cluster_id) AS of_a_space`;
        assert.deepEqual([most > RECORD_SEARCH_K, alike], [true, 0]);
        // In a replica's session, which fires no trigger and checks no key: these rows alone go, and come back the last of them first.
        await sql.begin((tx) => tx.unsafe(`SET LOCAL session_replication_role = replica; CREATE TABLE public.kept_rows AS SELECT * FROM core.record_vectors; DELETE FROM core.record_vectors;
            INSERT INTO core.record_vectors SELECT * FROM public.kept_rows ORDER BY ctid DESC; DROP TABLE public.kept_rows`));
        assert.deepEqual(await w.readAgain(), []);
    });

    /** The program's clients, `call` in the place of theirs, until `undone` puts theirs back. */
    const clients = w.askers.clients as { call: typeof w.askers.clients.call };
    const theirs = clients.call.bind(clients);
    const undone = () => { clients.call = theirs; };
    /** The state the installation is in now, kept as a writing's, for a lesson to go on from: what the ones before it left written is in it. */
    const keptNow = () => written(w.askers, w.kept, 'https://core.example.test', structuredClone(w.state.made), w.say);

    // @lesson -- red with whatever is refused kept as what is refused ever after: an operation that fails each time it is asked was the
    // installation's state, and every reading after it said no difference.
    await t.test('@lesson nothing is kept of a writing one of whose readings is refused and must be answered, is answered and must be refused, or is refused by another code: each is said', async () => {
        clients.call = async (held, operation, input) => {
            if (operation === 'toolRecordSearch') return { value: null, refused: { code: 'internal', status: 500, retryable: false } };
            if (operation === 'getApp') return { value: { appId: 'app' }, refused: null };
            const answer = await theirs(held, operation, input);
            return operation === 'listKeys' && answer.refused !== null ? { value: null, refused: { ...answer.refused, code: 'internal' } } : answer;
        };
        await assert.rejects(keptNow(), { message: 'nothing is kept of a writing whose readings are not as they must be: the app removed (getApp): must be refused, app_not_found, and is answered; '
            + 'its keys, to one who administers no more (listKeys): must be refused, operation_not_permitted, and is refused, internal; the records nearest a question (toolRecordSearch): must be answered, and is refused, internal' });
        undone();
        assert.deepEqual(w.kept.states, [1]);
    });

    const { sql } = w.world.h.scratch;
    /** The clients, `done` made in the database as the core first takes `operation`, and each answer from then on `as` it says: what a release that goes wrong would do by itself. */
    const going = (operation: string, done: () => Promise<unknown>, as: (operation: string, answer: Called) => Called = (_, answer) => answer) => {
        let gone = false;
        clients.call = async (held, asked, input) => {
            const answer = await theirs(held, asked, input);
            if (asked === operation && !gone) { gone = true; await done(); }
            return gone ? as(asked, answer) : answer;
        };
    };
    const named = (name: string) => sql`UPDATE core.clusters SET cluster_name = ${name} WHERE cluster_id = ${w.state.made.ids.beta!}`;

    // @lesson -- red with the state kept before it is judged: the red a command says once is no difference at the next one.
    await t.test('@lesson what moved beside a little written is said, and nothing is kept: the state before stands, and the next command says it again and writes nothing', async () => {
        // And, from then on, one who is no longer of a Space refused by another code: a search ranks what it finds, and its refusal is held all the same.
        going('ingestMemory', () => named('other'), (operation, answer) => (operation === 'search' && answer.refused?.code === 'not_a_member' ? { value: null, refused: { ...answer.refused, code: 'internal' } } : answer));
        assert.deepEqual(await later('add', w.askers, w.kept, w.mcpClient, w.say), { n: 1, wrong: 3 }, w.said.slice(-12).join('\n'));
        undone();
        assert.equal(w.said.at(-4), 'a search of beta, by one who is no longer of it (search): must be refused, not_a_member, and is refused, internal');
        assert.match(w.said.at(-3)!, /^moved: its Spaces \(listSpaces\), data\[\d\]\.name: was "beta", is "other"$/);
        assert.match(w.said.at(-2)!, /^moved: the Spaces the MCP host reads \(genesysbrain_spaces\), .*: was "beta", is "other"$/);
        assert.equal(w.said.at(-1), 'nothing is kept: state 1 stands');
        const from = w.said.length;
        assert.equal(await later('add', w.askers, w.kept, w.mcpClient, w.say), null);
        assert.match(w.said.slice(from).join('\n'), /^its Spaces \(listSpaces\), data\[\d\]\.name: was "beta", is "other"$/m);
        assert.deepEqual(w.kept.states, [1]);
        await named('beta');
    });

    await t.test('a call refused for ever as for the moment stops what reads; a line of the audit more in one round, and the readings are not at rest', async () => {
        clients.call = async (held, asked, input) => (asked === 'toolRecordSearch' ? { value: null, refused: { code: 'unavailable', retryable: true } } : theirs(held, asked, input));
        await assert.rejects(settledReadings(w.askers, w.state.made, w.say), /^Error: the records nearest a question \(toolRecordSearch\) is refused each time it is asked, unavailable, and for the moment alone/);
        undone();
        // A line more that a call asked again by itself left in one round, though each answers alike.
        const askers = w.askers as { audits: typeof w.askers.audits };
        const audits = askers.audits.bind(askers);
        let n = 0;
        askers.audits = async (projectId) => { n += 1; const lines = await audits(projectId); return n === 3 ? [...lines, { id: 'one more' }] : lines; };
        const from = w.said.length;
        assert.equal(await keptNow(), 2);
        assert.match(w.said.slice(from).join('\n'), /^not at rest yet, 1 places of its answers moved: the audit's lines that asking every reading once leaves: was \d+, is \d+$/m);
        askers.audits = audits;
    });

    await t.test('a state is read within the day the core keeps what it is asked again by; and the audit\'s lines that the readings leave are counted', async () => {
        const path = join(w.kept.folder, 'state-2.json');
        const kept = JSON.parse(readFileSync(path, 'utf8')) as State;
        writeFileSync(path, JSON.stringify({ ...kept, leaves: kept.leaves + 1 }));
        assert.equal(kept.leaves > 10, true);
        assert.deepEqual(await w.readAgain(), [`the audit's lines that asking every reading once leaves: was ${kept.leaves + 1}, is ${kept.leaves}`]);
        writeFileSync(path, JSON.stringify({ ...kept, made: { ...kept.made, began: new Date(Date.parse(kept.made.began) - 23.5 * 3_600_000).toISOString() } }));
        await assert.rejects(w.readAgain(), /^Error: the writing of state 2 began at .*, more than 23 hours ago: /);
        writeFileSync(path, JSON.stringify(kept, null, 1));
    });

    // @lesson -- red with a reading that held something taken away not looked at once it is gone: one that fails for ever after was kept as
    // refused, and said no difference at the next command.
    await t.test('@lesson what was taken away and stands is said, what else moved, and what fails from then on, whatever it held; and nothing is kept', async () => {
        going('revokeKey', async () => {
            await named('Clara Feldmann');
            await sql`UPDATE core.api_keys SET revoked_at = NULL WHERE key_id = ${w.state.made.ids['key rotated']!}`;
        }, (operation, answer) => (operation === 'listKeys' && answer.refused === null ? { value: null, refused: { code: 'internal', status: 500, retryable: false } } : answer));
        const taken = await later('take', w.askers, w.kept, w.mcpClient, w.say);
        undone();
        assert.equal(taken?.n === 2 && taken.wrong > 0, true);
        assert.equal(w.said.includes('its Spaces (listSpaces) still holds Clara Feldmann, which was taken away'), true);
        assert.equal(w.said.includes('what the key rotated says of itself (getCurrentCredential): must be refused, unauthorized, and is answered'), true);
        assert.equal(w.said.includes('its keys (listKeys): must be answered, and is refused, internal'), true);
        assert.match(w.said.join('\n'), /^moved: its Spaces \(listSpaces\), data\[\d\]\.name: was "beta", is "Clara Feldmann"$/m);
        assert.deepEqual(w.kept.states, [1, 2]);
    });

    await t.test('a name or a mail written again under another tag than the one it has stops what is written later', async () => {
        const adding = (made: State['made'], n: number) => add(new Writer(w.askers, made, w.mcpClient, w.say), n);
        const made = structuredClone(w.state.made);
        made.ids['tag of the harbour master'] = `[PERSON_${'0'.repeat(16)}]`;
        await assert.rejects(adding(made, 3), /^Error: the document added 3 names Ida Rowntree by another tag than the texts before it: \[PERSON_0{16}\] is not in "Work order 3 /);
        // The mail's tag, read of the contact sheet as another.
        const page = Writer.prototype.page;
        t.after(() => { Writer.prototype.page = page; });
        Writer.prototype.page = async function other(name, n) { const read = await page.call(this, name, n); return name === 'the contact sheet' ? read.replace(/\[EMAIL_[0-9a-f]{16}/, `[EMAIL_${'0'.repeat(16)}`) : read; };
        await assert.rejects(adding(w.state.made, 4), /^Error: the document added 4 names the mail of the quay by another tag than the texts before it: \[EMAIL_0{16}\] is not in "Work order 4 /);
    });
});
