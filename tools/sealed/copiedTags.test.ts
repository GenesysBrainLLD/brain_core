// The data agents pass between Spaces, on the real core and masker: a member's quote published in one Space, the quay's; an agent whose key
// writes the world's Space and reads the quay's. Values passed in clear are masked as the Space written in masks its own. A tag copied from a
// masked read is made its value where the writer reads it in clear -- the read cone given on_request -- and masked in the new Space as its
// own, of its own type, a Tier 3 copy marked with the tag it copies, a name inside a longer one that name's; under the read cone's forbidden
// level the write is refused, the next step to write the value, a typed write's issues each path, and so from a Space marked deleted, from
// its mark, a live Space's material alone handed beside it, at a write's round trips. One glued to the words beside it is masked as the
// interval its value was made at, one whose provenance the masking cannot tell refused. A payload holding other tags than its header
// declares is refused. A reader of the world's Space alone who copies a quay's tag into a computation is told it stands in nothing it may
// read; an erasure takes a copy with its source, at every step. Every name and figure is invented.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { envelopeProof, generateReplyKey, openReply, type KeyHeld } from '../../packages/client/src/index.ts';
import { toolOperationId, type IngestMaskRequest } from '../../packages/masker-wire/src/index.ts';
import { ORIGIN, rows } from '../../services/core/src/http/testing/harness.ts';
import { nerDouble, type DoubleName } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { PROJECT, SPACE, SUBJECT, sealedWorld, spaceOf, toolTarget, type SealedWorld } from './testing/world.ts';
import { confirmedErasure } from './testing/erasures.ts';

/** A survey's quote, its berth its key: what the typed lessons write a copied tag into. */
const QUOTE_FIELDS = [
    { name: 'berth', type: 'string', description: 'The berth quoted.', required: true },
    { name: 'price', type: 'amount', description: 'The price quoted.', required: true },
    { name: 'quoted_by', type: 'entity', description: 'Who quoted it.', required: false },
];

const WAITS = { timeout: 120_000 };
const PERSON = 'Odalys Brandt';
const QUOTE = `${PERSON} quoted USD 4,200.50 for the dredging of berth 7.`;
const READER = 'reader';

type Asker = { readonly bearer: string; readonly key: KeyHeld };

/** The quote published in the quay's Space by its member, committed; the tags its passage holds; a member of the world's Space alone. */
async function withTheQuote(t: TestContext, names: readonly DoubleName[] = []) {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: PERSON, category: 'person' }, ...names] }) });
    const quay = await spaceOf(world, 'quay', [SUBJECT]);
    await rows(world.h).member(PROJECT, SPACE, READER);
    const member = await world.signIn();
    assert.equal((await world.ingest(member, QUOTE, { space: quay, publishToSpace: true })).status, 202);
    const worker = await world.worker(t);
    await worker.ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.documents d USING (project_id, document_id)
        WHERE d.cluster_id = ${quay}`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)?.[0];
    const amount = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(passage!.text)?.[0];
    assert.ok(person !== undefined && amount !== undefined, passage!.text);
    return { world, quay, worker, person, amount, copied: `Seen in the quay's notes: ${person} quoted ${amount} for the dredging of berth 7.` };
}

/** An agent's key writing the world's Space and reading the quay's, its read cone at `level`. */
const agentOf = (world: SealedWorld, quay: string, level: 'on_request' | 'forbidden') =>
    world.issueKey({ spaceIds: [SPACE], readSpaceIds: [quay], readClearPolicy: level, operations: ['ingest', 'search'] });

/** The passages of the world's Space beside what each copies, newest first. */
const ownPassages = (world: SealedWorld) => world.h.scratch.sql<Array<{ text: string; copied_from: string[]; copied_as: string[] }>>`
    SELECT p.text, p.copied_from, p.copied_as FROM core.passages p JOIN core.documents d USING (project_id, document_id) WHERE d.cluster_id = ${SPACE}
    ORDER BY d.created_at DESC`;

/** The rows a search of the world's Space answers in clear to `asker`: each its text and the values beside its tags. */
async function inClear(world: SealedWorld, asker: Asker, question: string) {
    const { result } = await world.searched(asker, { question, spaces: [SPACE] }, 'clear');
    return (result as { data: ReadonlyArray<{ text: string; values?: ReadonlyArray<{ tag: string; value?: string }> }> }).data;
}

// @lesson -- red with a write's tag left a literal or made its value in the core (services/masker/src/calls/ingestMask.ts, madeWrite): it holds
// that a tag copied where the writer reads it in clear is the value, masked in the new Space as its own and read there in clear by its readers.
test('@lesson a tag copied from a masked read, its writer reading it in clear, is made its value and masked in the new Space as its own: a reader of that Space alone reads it in clear; the Tier 3 copy names the tag it copies; nothing of the value in the core', WAITS, async (t) => {
    const { world, quay, worker, person, amount, copied } = await withTheQuote(t);
    const agent = await agentOf(world, quay, 'on_request');
    const before = world.calls.mask;
    const written = await world.ingest(agent, copied, { publishToSpace: true });
    assert.equal(written.status, 202, JSON.stringify(written.body));
    assert.equal(world.calls.mask - before, 1, 'the one call to the masker');
    await worker.ended(6);
    const [own] = await ownPassages(world);
    // The name masked again as the project's one identity, its form the new write's own; the amount a value of the new write's namespace.
    const newAmount = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(own!.text)?.[0];
    assert.ok(own!.text.includes(person) && newAmount !== undefined && newAmount !== amount, own!.text);
    assert.deepEqual([own!.copied_from, own!.copied_as], [[amount], [newAmount]], 'the copy names the value it copies: the erasure of that value takes it');
    const reader = await world.signIn(READER);
    const found = (await inClear(world, reader, `What did ${PERSON} quote for the dredging of berth 7?`)).find((row) => row.text.includes('quay\'s notes'));
    assert.deepEqual(found?.values?.map((v) => v.value).sort(), [PERSON, 'USD 4,200.50'].sort(), JSON.stringify(found));
    for (const value of [PERSON, '4,200.50']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with a tag of a write its writer may not read in clear made its value (services/core/src/repositories/copiedMaterial.ts,
// readsInClear; copiedOf; services/masker/src/calls/copies.ts, madeValues): it holds that under the read cone's forbidden level, a key's own
// level forbidding the clear, or a person who reads no Space of the quay, the write is refused, its next step to write the value.
test('@lesson the same copy is refused before anything is written where its writer reads it in clear nowhere -- a read cone given no clear, a key whose own level forbids the clear, a member of the world\'s Space alone --: 400 tag_not_readable, the next step to write the value; no job, the one call to the masker each', WAITS, async (t) => {
    const { world, quay, copied } = await withTheQuote(t);
    const writers = [
        ['a read cone given no clear', await agentOf(world, quay, 'forbidden')],
        ['a key whose own level forbids the clear', await world.issueKey({ spaceIds: [SPACE], readSpaceIds: [quay], readClearPolicy: 'on_request', clearPolicy: 'forbidden', operations: ['ingest', 'search'] })],
        ['a member of the world\'s Space alone', await world.signIn(READER)],
    ] as const;
    for (const [why, writer] of writers) {
        const before = { mask: world.calls.mask, jobs: await jobsOf(world) };
        const refused = await world.ingest(writer, copied, { publishToSpace: true });
        assert.deepEqual([refused.status, refused.body.code, refused.body.action], [400, 'tag_not_readable', 'fix_request'], `${why}: ${JSON.stringify(refused.body)}`);
        assert.match(String((refused.body as { title?: unknown }).title), /write the value$/u, why);
        assert.deepEqual([world.calls.mask - before.mask, await jobsOf(world)], [1, before.jobs], `${why}: refused by the masker, nothing enqueued`);
    }
});

/** A Space of the world marked deleted through its route by the project's owner: its rows are the worker's, two minutes on. */
async function markedDeleted(world: SealedWorld, space: string): Promise<void> {
    const admin = await world.h.signIn('owner', { use: 'admin' });
    const deleted = await world.h.request('DELETE', `/v1/projects/${PROJECT}/spaces/${space}`, { headers: { authorization: `Bearer ${admin.bearer}` } });
    assert.equal(deleted.status, 204, JSON.stringify(deleted.body));
}

/** What a Space's deletion leaves to the worker: its documents, and the live memberships in it. */
const leftIn = async (world: SealedWorld, space: string) => (await world.h.scratch.sql<Array<{ documents: number; members: number }>>`SELECT
    (SELECT count(*)::int FROM core.documents WHERE project_id = ${PROJECT} AND cluster_id = ${space}) AS documents,
    (SELECT count(*)::int FROM core.cluster_members WHERE project_id = ${PROJECT} AND cluster_id = ${space} AND deleted_at IS NULL) AS members`)[0];

// @lesson -- red with a copy's holder read in a Space marked deleted (copiedMaterial.ts, holderOf, its Space's live row; copiedOf, the
// request's gate): the same member's copy of the same row made after the quay's mark, its document and her membership not taken yet.
test('@lesson a copy reads its source\'s Space as a read naming it would: the member\'s copy of the quay\'s tags made while the quay is live, the same copy refused from its mark, before its rows go -- 400 tag_not_readable, nothing enqueued, the one call to the masker', WAITS, async (t) => {
    const { world, quay, worker, copied } = await withTheQuote(t);
    const member = await world.signIn();
    const written = await world.ingest(member, copied, { publishToSpace: true });
    assert.equal(written.status, 202, `the control, the quay live: ${JSON.stringify(written.body)}`);
    await worker.ended(6);
    await markedDeleted(world, quay);
    const before = { mask: world.calls.mask, jobs: await jobsOf(world) };
    const refused = await world.ingest(member, copied, { publishToSpace: true });
    assert.deepEqual([refused.status, refused.body.code, refused.body.action], [400, 'tag_not_readable', 'fix_request'], JSON.stringify(refused.body));
    assert.deepEqual([world.calls.mask - before.mask, await jobsOf(world)], [1, before.jobs], 'refused by the masker, nothing enqueued');
    assert.deepEqual(await leftIn(world, quay), { documents: 1, members: 1 }, 'the quay\'s document and her membership still there: its mark alone refused the copy');
});

// @lesson -- red with a key's copy read in a Space marked deleted (copiedMaterial.ts, holderOf; copiedOf, the request's gate for the key's
// caller): a deletion revokes the keys whose write cone names the Space, so an agent that reads it through its read cone copies on.
test('@lesson an agent\'s key that reads the quay through its read cone, which the quay\'s deletion leaves live, copies its tags while the quay is live and never from its mark: 202, then 400 tag_not_readable', WAITS, async (t) => {
    const { world, quay, worker, copied } = await withTheQuote(t);
    const agent = await agentOf(world, quay, 'on_request');
    const written = await world.ingest(agent, copied, { publishToSpace: true });
    assert.equal(written.status, 202, `the control, the quay live: ${JSON.stringify(written.body)}`);
    await worker.ended(6);
    await markedDeleted(world, quay);
    // A 400 of the masker's, never a 401: the key holds, and the masker refuses the copy.
    const refused = await world.ingest(agent, copied, { publishToSpace: true });
    assert.deepEqual([refused.status, refused.body.code], [400, 'tag_not_readable'], JSON.stringify(refused.body));
    assert.deepEqual(await leftIn(world, quay), { documents: 1, members: 1 }, 'the quay\'s rows not taken yet');
});

/** Another member's quote, of a price of its own, published in the yard: what a write copies beside the quay's. */
const INES_QUOTE = 'Ines Calloway quoted USD 3,100.00 for the dredging of berth 9.';

// @lesson -- red with a holder of a Space marked deleted handed beside a live one's (copiedMaterial.ts, holderOf; copiedOf): the masker is
// handed the yard's writings and wraps with the quay's, and makes both values.
test('@lesson one write copying an amount of the quay and one of a Space marked deleted: the masker is handed the quay\'s holder, its writings and its Space\'s wraps alone, and refuses the write, tag_not_readable; while both are live the same write is made', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: PERSON, category: 'person' }, { surface: 'Ines Calloway', category: 'person' }] }) });
    const [quay, yard] = [await spaceOf(world, 'quay', [SUBJECT]), await spaceOf(world, 'yard', [SUBJECT])];
    const member = await world.signIn();
    for (const [space, quote] of [[quay, QUOTE], [yard, INES_QUOTE]] as const) {
        assert.equal((await world.ingest(member, quote, { space, publishToSpace: true })).status, 202);
    }
    const worker = await world.worker(t);
    await worker.ended(6);
    const amountIn = async (space: string) => {
        const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.documents d USING (project_id, document_id)
            WHERE d.cluster_id = ${space}`;
        const tag = /\[AMOUNT_([0-9a-f]{16})_1\]/u.exec(passage!.text);
        assert.ok(tag !== null, passage!.text);
        return { tag: tag[0], namespace: tag[1]! };
    };
    const [ofQuay, ofYard] = [await amountIn(quay), await amountIn(yard)];
    const handed: Array<IngestMaskRequest['copied']> = [];
    world.hooks.beforeMask = (request) => {
        handed.push(request.copied);
        return request;
    };
    const content = `Two quotes: ${ofQuay.tag} for berth 7 and ${ofYard.tag} for berth 9.`;
    const both = await world.ingest(member, content, { publishToSpace: true });
    assert.equal(both.status, 202, `the control, both live: ${JSON.stringify(both.body)}`);
    await worker.ended(9);
    await markedDeleted(world, yard);
    const refused = await world.ingest(member, content, { publishToSpace: true });
    assert.deepEqual([refused.status, refused.body.code], [400, 'tag_not_readable'], JSON.stringify(refused.body));
    const shown = (copied: IngestMaskRequest['copied']) => ({
        holders: copied?.holders, namespaces: [...new Set(copied?.writings.map((w) => w.namespace))].sort(), spaces: [...new Set(copied?.wraps.map((w) => w.space))].sort(),
    });
    const held = [ofQuay, ofYard].sort((a, b) => (a.tag < b.tag ? -1 : 1));
    assert.deepEqual(shown(handed[0]), { holders: held.map((a) => [a.tag, a.namespace]), namespaces: held.map((a) => a.namespace).sort(), spaces: [quay, yard].sort() },
        'the control: both holders handed while both Spaces are live');
    assert.deepEqual(shown(handed[1]), { holders: [[ofQuay.tag, ofQuay.namespace]], namespaces: [ofQuay.namespace], spaces: [quay] }, 'the yard\'s nothing');
});

// @lesson -- red with a copy's holders read in a statement of their own, or a round trip more (sealedIngestFacts.ts, copiedColumn in the
// first statement): a write that copies costs what a write costs.
test('@lesson a write that copies tags costs a write\'s round trips: 2 statements, 4 round trips and one call to the masker, under a session and under a key, the holders read in the first', WAITS, async (t) => {
    const { world, quay, copied } = await withTheQuote(t);
    const relay = world.h.relay!;
    for (const [who, writer] of [['a session', await world.signIn()], ['a key', await agentOf(world, quay, 'on_request')]] as const) {
        // A first write opens the connections the pool keeps; the one after is counted on them.
        assert.equal((await world.ingest(writer, copied, { publishToSpace: true })).status, 202, who);
        const before = { ...relay.counts(), mask: world.calls.mask };
        world.h.log.clear();
        const written = await world.ingest(writer, copied, { publishToSpace: true });
        assert.equal(written.status, 202, `${who}: ${JSON.stringify(written.body)}`);
        const after = relay.counts();
        const sent = world.h.log.statements().filter((text) => !/pg_catalog\.pg_type/.test(text));
        const counted = { connections: after.connections - before.connections, roundTrips: after.roundTrips - before.roundTrips, statements: sent.length, mask: world.calls.mask - before.mask };
        t.diagnostic(`${who}: ${JSON.stringify(counted)}`);
        assert.deepEqual(counted, { connections: 0, roundTrips: 4, statements: 2, mask: 1 }, `${who}: ${sent.join('\n---\n')}`);
        assert.match(sent[0]!, /"core"\."passages"/, `${who}: the holders read in the first statement`);
    }
});

// @lesson -- red with a typed write's copied tag left a literal or its issues naming a value (services/masker/src/calls/ingestMask.ts,
// madeWrite): it holds the rule for a typed write's records, each refused value by its path.
test('@lesson a typed write receives the copied tags as a memory does: made the values of its record where its writer reads them in clear, the record holding them masked as its own; refused under no clear, the issues each path, never a value', WAITS, async (t) => {
    const { world, quay, worker, person, amount } = await withTheQuote(t);
    const type = { id: await declared(world), version: 1 };
    const records = [{ berth: 'Berth 7', price: amount, quoted_by: person }];
    const refused = await world.ingest(await agentOf(world, quay, 'forbidden'), '', { publishToSpace: true, typed: { type, records } });
    assert.deepEqual([refused.status, refused.body.code, refused.body.issues], [400, 'tag_not_readable',
        [{ path: '/records/0/price', code: 'copied_tag' }, { path: '/records/0/quoted_by', code: 'copied_tag' }]], JSON.stringify(refused.body));
    const prompts = worker.prompts.length;
    const written = await world.ingest(await agentOf(world, quay, 'on_request'), '', { publishToSpace: true, typed: { type, records } });
    assert.equal(written.status, 202, JSON.stringify(written.body));
    await worker.ended(6);
    assert.equal(worker.prompts.length, prompts, 'no model called by its stages');
    const [record] = await world.h.scratch.sql<Array<{ fields: Record<string, string> }>>`SELECT extracted_fields AS fields FROM core.memories WHERE type_id = ${type.id}`;
    assert.ok(record !== undefined && record.fields.quoted_by === person && /^\[AMOUNT_[0-9a-f]{16}_1\]$/u.test(record.fields.price!) && record.fields.price !== amount,
        JSON.stringify(record));
    for (const value of [PERSON, '4,200.50']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with a copied value left to the readings of the words glued to it (services/masker/src/pipeline/spans.ts, withCopies): in a
// script written without spaces no reading finds it whole, and a memory or a typed record that copies a tag there is refused.
test('@lesson a copied tag glued to the words beside it -- a script written without spaces, or Latin letters -- is masked as the interval its value was made at, one tag of its type, in a memory and in a typed record: 202, the Tier 3 copy naming its source, the name its own tag; nothing of the values in the core', WAITS, async (t) => {
    const { world, quay, worker, person, amount } = await withTheQuote(t);
    const agent = await agentOf(world, quay, 'on_request');
    const type = { id: await declared(world), version: 1 };
    const contents = [`今天${amount}已经到了`, `担当は${person}です`, `ผู้รับ${amount}มาถึง`, `Ref:x${amount}y.`];
    for (const content of contents) {
        const written = await world.ingest(agent, content, { publishToSpace: true });
        assert.equal(written.status, 202, `${content}: ${JSON.stringify(written.body)}`);
    }
    const records = [{ berth: 'Berth 7', price: `ผู้รับ${amount}มาถึง`, quoted_by: `担当は${person}です` }];
    const typed = await world.ingest(agent, '', { publishToSpace: true, typed: { type, records } });
    assert.equal(typed.status, 202, JSON.stringify(typed.body));
    await worker.ended(3 * (contents.length + 2));
    const own = await ownPassages(world);
    for (const content of contents) {
        const expected = new RegExp(`^${content.split(amount).map((part) => part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('\\[AMOUNT_[0-9a-f]{16}_1\\]')}$`, 'u');
        const passage = own.find((p) => expected.test(p.text));
        assert.ok(passage !== undefined, `${content}: ${JSON.stringify(own.map((p) => p.text))}`);
        assert.deepEqual(passage.copied_from, content.includes(amount) ? [amount] : [], `${content}: the copy names its source`);
    }
    const [record] = await world.h.scratch.sql<Array<{ fields: Record<string, string> }>>`SELECT extracted_fields AS fields FROM core.memories WHERE type_id = ${type.id}`;
    assert.ok(record !== undefined && record.fields.quoted_by === `担当は${person}です` && /^ผู้รับ\[AMOUNT_[0-9a-f]{16}_1\]มาถึง$/u.test(record.fields.price!),
        JSON.stringify(record));
    for (const value of [PERSON, '4,200.50']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with the readings over a copied value kept whole (services/masker/src/pipeline/spans.ts, withCopies): a name found in part, a
// person's name inside an organization's, a sum read on with its scale word, hold the copy in another reading, and the write is refused.
test('@lesson a copied value the readings around it cross or hold is masked as its interval, their pieces outside it as the precedence keeps a loser\'s -- a name found in part; a person\'s name inside an organization\'s, its rest the organization\'s own tag; a sum read on with its scale word, the word as written --: 202, the copy naming its source', WAITS, async (t) => {
    const { world, quay, worker, person, amount } = await withTheQuote(t, [
        { surface: 'Odalys', category: 'person' }, { surface: `${PERSON} Shipping`, category: 'organization' },
    ]);
    const agent = await agentOf(world, quay, 'on_request');
    const contents = [`Contact:${person}Ltd. for berth 7.`, `${person} Shipping quoted the dredging.`, `The quote was ${amount} million.`];
    for (const content of contents) {
        const written = await world.ingest(agent, content, { publishToSpace: true });
        assert.equal(written.status, 202, `${content}: ${JSON.stringify(written.body)}`);
    }
    await worker.ended(3 * (contents.length + 1));
    const own = await ownPassages(world);
    const texts = own.map((p) => p.text);
    assert.ok(texts.includes(`Contact:${person}Ltd. for berth 7.`), JSON.stringify(texts));
    assert.ok(texts.some((text) => new RegExp(`^\\${person.slice(0, -1)}\\] \\[ORGANIZATION_[0-9a-f]{16}\\] quoted the dredging\\.$`, 'u').test(text)), JSON.stringify(texts));
    const scaled = own.find((p) => /^The quote was \[AMOUNT_[0-9a-f]{16}_1\] million\.$/u.test(p.text));
    assert.deepEqual(scaled?.copied_from, [amount], JSON.stringify(texts));
    for (const value of ['Brandt', '4,200.50']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with a made name held to its copy's own type (services/masker/src/calls/ingestMask.ts, maskedAgain): a row keeps the tag it had when a
// contract said what a shop is, and whoever copies that tag, alone or beside a legal form, is refused for good.
test('@lesson a copied value stands masked as one tag of its own type whatever its context reads it as -- a person\'s name read there as a user name is its person, its source\'s tag --, and a name that its project holds as an organization by now as that one\'s, the same identity, alone or in a longer name', WAITS, async (t) => {
    const surface = 'Arvella';
    const names: DoubleName[] = [{ surface, category: 'person' }];
    const world = await sealedWorld(t, { ner: nerDouble({ names }) });
    const quay = await spaceOf(world, 'quay', [SUBJECT]);
    const worker = await world.worker(t);
    assert.equal((await world.ingest(await world.signIn(), `${surface} submitted the schedule.`, { space: quay, publishToSpace: true })).status, 202);
    await worker.ended(3);
    const [first] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages`;
    const name = /\[PERSON_[0-9a-f]{16}\]/u.exec(first!.text)?.[0];
    assert.ok(name !== undefined, first!.text);
    // In the new context the model reads the same surface as a user name: written in clear, a handle of letters alone the registry knows as a
    // person is that person (services/masker/src/pipeline/mask.ts, KNOWN_READING), as the copy is its source's tag.
    names.splice(0, 1, { surface, category: 'username' });
    const agent = await agentOf(world, quay, 'on_request');
    const said = (x: string) => `The user name is ${x}.`;
    assert.equal((await world.ingest(agent, said(surface), { publishToSpace: true })).status, 202);
    const copied = await world.ingest(agent, said(name), { publishToSpace: true });
    assert.equal(copied.status, 202, JSON.stringify(copied.body));
    await worker.ended(9);
    const texts = (await ownPassages(world)).map((p) => p.text);
    assert.deepEqual(texts.filter((text) => text.startsWith('The user name is ')), [said(name), said(name)], 'in clear and copied, its person\'s tag');
    // Held as a card's line alone leaves a name, typed by the sentence beside the copy, and an organization for the project since (registryWrite.ts, promotion).
    await world.h.scratch.sql`UPDATE core.entity_identity SET parts_only = true WHERE entity_id = ${name.slice(8, -1)}`;
    names.splice(0, 1, { surface: `${surface} Ltd.`, category: 'organization' }, { surface, category: 'organization' });
    const [firm, longer] = [surface, `${surface} Ltd.`].map((one) => `[ORGANIZATION_${world.identityOfName('ORGANIZATION', one)}]`) as [string, string];
    assert.equal(firm.slice(14, -1), name.slice(8, -1), 'one identity');
    for (const [stages, content, written] of [[12, `Beside ${name}, ${surface} sells quills.`, `Beside ${firm}, ${firm} sells quills.`], [15, `Again: ${name}.`, `Again: ${firm}.`],
        [18, `Then ${name} Ltd. called.`, `Then ${longer} called.`]] as const) {
        const retyped = await world.ingest(agent, content, { publishToSpace: true });
        assert.equal(retyped.status, 202, `${content}: ${JSON.stringify(retyped.body)}`);
        await worker.ended(stages);
        assert.ok((await ownPassages(world)).some((p) => p.text === written), content);
    }
    assert.deepEqual(await world.holding(surface), [], 'nowhere in the core');
});

/** Another member's quote in the quay, of the same price as the first's. */
const INES = 'Ines Calloway';

// @lesson -- red with a copied value taken whole where its provenance is not told (services/masker/src/pipeline/spans.ts, withCopies;
// services/masker/src/calls/ingestMask.ts, the copies' sources and their tags' standing): a longer number is written as the copy, the digit
// beside it lost; the one value of two copies, or a copy beside the writer's own value alike, names one source for both, which an erasure takes.
test('@lesson a copied value whose provenance the masking cannot tell is refused -- a longer number a rule reads through it, the one value of two copies, a copy beside the writer\'s own value written in clear alike --: 400 copy_not_masked, a typed write\'s issues each path; nothing enqueued, nothing of it in the core', WAITS, async (t) => {
    const { world, quay, worker, amount } = await withTheQuote(t, [{ surface: INES, category: 'person' }]);
    assert.equal((await world.ingest(await world.signIn(), `${INES} quoted USD 4,200.50 for the dredging of berth 9.`, { space: quay, publishToSpace: true })).status, 202);
    await worker.ended(6);
    const [second] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT p.text FROM core.passages p JOIN core.documents d USING (project_id, document_id)
        WHERE d.cluster_id = ${quay} AND p.text LIKE '%berth 9%'`;
    const other = /\[AMOUNT_[0-9a-f]{16}_1\]/u.exec(second!.text)?.[0];
    assert.ok(other !== undefined && other !== amount, second!.text);
    const agent = await agentOf(world, quay, 'on_request');
    const type = { id: await declared(world), version: 1 };
    const before = { mask: world.calls.mask, jobs: await jobsOf(world) };
    for (const [why, content] of [
        ['a longer number', `Ref ${amount}1 for berth 7.`],
        ['one value of two copies', `Two quotes: ${amount} for berth 7 and ${other} for berth 9.`],
        ['a copy beside its value in clear', `Our own invoice was USD 4,200.50 too, the same as the quay's ${amount}.`],
    ] as const) {
        const refused = await world.ingest(agent, content, { publishToSpace: true });
        assert.deepEqual([refused.status, refused.body.code], [400, 'copy_not_masked'], `${why}: ${JSON.stringify(refused.body)}`);
    }
    const refused = await world.ingest(agent, '', { publishToSpace: true, typed: { type, records: [{ berth: 'Berth 7', price: `${amount}1` }] } });
    assert.deepEqual([refused.status, refused.body.code, refused.body.issues], [400, 'copy_not_masked', [{ path: '/records/0/price', code: 'copied_tag' }]],
        JSON.stringify(refused.body));
    assert.deepEqual([world.calls.mask - before.mask, await jobsOf(world)], [4, before.jobs], 'refused by the masker, nothing enqueued');
    assert.deepEqual(await world.holding('4,200.50'), [], '4,200.50 nowhere in the core');
});

// @lesson -- red with a made name held to a tag of its own stretch alone (services/masker/src/calls/ingestMask.ts, maskedAgain's `within`):
// a name the masking reads whole with the title before it, masked as one name, is refused; and red with the copied identity kept over the
// longer name's reading (services/masker/src/pipeline/spans.ts, withCopies): the copy stands as its source's name, the rest a name of its own.
test('@lesson a copied name the masking reads inside a longer name of its kind -- a title before it, a name after it -- stands masked as that longer name, the identity its reading gives, as the same name written in clear would, never the copied one\'s: 202, nothing of it in the core', WAITS, async (t) => {
    const { world, quay, worker, person } = await withTheQuote(t, [{ surface: `Captain ${PERSON}`, category: 'person' }, { surface: `${PERSON} Kessler`, category: 'person' }]);
    const agent = await agentOf(world, quay, 'on_request');
    const contents = [`Captain ${person} signed the survey.`, `${person} Kessler countersigned it.`, `${PERSON} Kessler countersigned the log.`];
    for (const content of contents) {
        const written = await world.ingest(agent, content, { publishToSpace: true });
        assert.equal(written.status, 202, `${content}: ${JSON.stringify(written.body)}`);
    }
    await worker.ended(3 * (contents.length + 1));
    const texts = (await ownPassages(world)).map((p) => p.text);
    assert.ok(texts.some((text) => /^\[PERSON_[0-9a-f]{16}\] signed the survey\.$/u.test(text)), JSON.stringify(texts));
    const longer = /^(\[PERSON_[0-9a-f]{16}\]) countersigned the log\.$/u.exec(texts.find((text) => text.endsWith(' the log.')) ?? '')?.[1];
    assert.ok(longer !== undefined && longer !== person, JSON.stringify(texts));
    assert.ok(texts.includes(`${longer} countersigned it.`), `the copy within the longer name, its identity as written in clear: ${JSON.stringify(texts)}`);
    for (const value of [PERSON, 'Kessler']) assert.deepEqual(await world.holding(value), [], `${value} nowhere in the core`);
});

// @lesson -- red with the masker's comparison of the payload's tags with the header's (services/masker/src/envelope/admission.ts): it holds
// that the core's reads are for the tags the write holds, none past them.
test('@lesson a payload holding other tags than its header declares is refused by the masker, 400 copies_mismatch: none declared, or one more', WAITS, async (t) => {
    const { world, quay, person, amount, copied } = await withTheQuote(t);
    const agent = await agentOf(world, quay, 'on_request');
    for (const copies of [null, [amount, person, `[AMOUNT_${'e'.repeat(16)}_1]`].sort()]) {
        const refused = await world.ingest(agent, copied, { copies });
        assert.deepEqual([refused.status, refused.body.code], [400, 'copies_mismatch'], JSON.stringify(refused.body));
    }
});

// @lesson -- red with a write's values in clear held to another Space's (services/masker/src/calls/ingestMask.ts): it holds that values
// passed in clear are masked by the Space written in as its own, no copy of another write's named.
test('@lesson values passed in clear are masked as the new Space\'s own: its own tags, no copy of another write named, its header declaring none', WAITS, async (t) => {
    const { world, quay, worker, amount } = await withTheQuote(t);
    const written = await world.ingest(await agentOf(world, quay, 'forbidden'), `Seen in the quay's notes: ${QUOTE}`, { publishToSpace: true });
    assert.equal(written.status, 202, JSON.stringify(written.body));
    await worker.ended(6);
    const [own] = await ownPassages(world);
    assert.ok(!own!.text.includes(PERSON) && !own!.text.includes('4,200.50') && !own!.text.includes(amount), own!.text);
    assert.deepEqual([own!.copied_from, own!.copied_as], [[], []]);
});

// @lesson -- red with a computation reading a tag of a Space its reader may not read (services/core/src/answer/private.ts): it holds that masked
// text copied leaves its tags bound to their Space, a reader of the world's Space alone told the value at its place stands in nothing it may read.
test('@lesson masked text copied into a computation leaves its tags bound to their Space: a reader of the world\'s Space alone is refused the quay\'s amount, which its member computes', WAITS, async (t) => {
    const { world, quay, amount } = await withTheQuote(t);
    const plan = (spaces: readonly string[]) => ({ spaces, steps: [{ op: 'sum', values: [amount, '1'] }] });
    const refused = await planned(world, await world.signIn(READER), plan([SPACE]));
    assert.match(String((refused as { error?: unknown }).error), /^step 1: "values" at place 0, from 0, holds a tag that stands in nothing this reader may read$/u, JSON.stringify(refused));
    const computed = await planned(world, await world.signIn(), plan([quay]));
    assert.ok('steps' in (computed as object), JSON.stringify(computed));
});

/** The jobs the core holds. */
const jobsOf = async (world: SealedWorld) => (await world.h.scratch.sql<Array<{ n: number }>>`SELECT count(*)::int AS n FROM core.ingest_jobs`)[0]!.n;

/** The quote's type declared through the route by the project's owner: its id. */
async function declared(world: SealedWorld): Promise<string> {
    const { bearer } = await world.h.signIn('owner', { use: 'admin' });
    const reply = await world.proven(bearer, `/v1/projects/${PROJECT}/types`, {
        name: 'berth_quote', description: 'A price quoted for a berth.', fields: QUOTE_FIELDS, unitKey: ['berth'], subject: [['berth']], succession: 'state',
    });
    assert.equal(reply.status, 201, reply.text);
    return (JSON.parse(reply.text) as { typeId: string }).typeId;
}

/** A plan sealed for the masker with a new reply key and posted on its route by `asker`: the reply's data, 200 and opened. */
async function planned(world: SealedWorld, asker: Asker, payload: { readonly spaces: readonly string[] }): Promise<unknown> {
    const replyKey = await generateReplyKey();
    const envelope = await world.seal(asker.bearer, payload, {
        operation: 'private' as never, idempotencyKey: undefined, replyKey: replyKey.publicJwk as never, spaces: [payload.spaces[0]!],
    });
    const target = toolTarget('private');
    const proof = await envelopeProof(asker.key, envelope, { origin: ORIGIN, target });
    const answer = await world.post({ bearer: asker.bearer, envelope, proof, target, idempotencyKey: null });
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const opened = await openReply(JSON.stringify(answer.body), { replyKey, operationId: toolOperationId('private'), proof });
    assert.ok(opened.ok, JSON.stringify(opened));
    return (JSON.parse(new TextDecoder().decode(opened.plaintext)) as { data: unknown }).data;
}

/**
 * Her quote, a typed record of a type whose price is the person it names, published in the quay; an agent's copy of its price into the world's
 * Space, a quote of its own, its stages run: what her erasure then meets. The price's tag, its copy's, the copy's type and the agent.
 */
async function withHerCopiedPrice(t: TestContext) {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: PERSON, category: 'person' }] }) });
    const quay = await spaceOf(world, 'quay', [SUBJECT]);
    await rows(world.h).member(PROJECT, SPACE, READER);
    const { bearer } = await world.h.signIn('owner', { use: 'admin' });
    const reply = await world.proven(bearer, `/v1/projects/${PROJECT}/types`, {
        name: 'personal_quote', description: 'A price quoted by a person.', fields: QUOTE_FIELDS, unitKey: ['berth'], subject: [['berth']], succession: 'state',
        personalValues: [{ field: 'price', person: 'quoted_by' }],
    });
    assert.equal(reply.status, 201, reply.text);
    const personal = { id: (JSON.parse(reply.text) as { typeId: string }).typeId, version: 1 };
    const worker = await world.worker(t);
    const quoted = await world.ingest(await world.signIn(), '', { space: quay, publishToSpace: true, typed: { type: personal, records: [{ berth: 'East', price: 'USD 4,200.50', quoted_by: PERSON }] } });
    assert.equal(quoted.status, 202, JSON.stringify(quoted.body));
    await worker.settled();
    const fieldsOf = async (typeId: string) => (await world.h.scratch.sql<Array<{ fields: Record<string, string> }>>`SELECT extracted_fields AS fields FROM core.memories
        WHERE type_id = ${typeId} ORDER BY created_at`).map((r) => r.fields);
    const [source] = await fieldsOf(personal.id);
    const type = { id: await declared(world), version: 1 };
    const agent = await agentOf(world, quay, 'on_request');
    const copying = await world.ingest(agent, '', { publishToSpace: true, typed: { type, records: [{ berth: 'East', price: source!.price! }] } });
    assert.equal(copying.status, 202, JSON.stringify(copying.body));
    // A still world before the acts the lessons time against her erasure: every stage of both writes ended, none due, the runners at rest.
    await worker.settled();
    await worker.atRest();
    const [copy] = await fieldsOf(type.id);
    assert.ok(/^\[AMOUNT_[0-9a-f]{16}_1\]$/u.test(copy!.price!) && copy!.price !== source!.price, JSON.stringify(copy));
    return { world, worker, agent, type, amount: source!.price!, copied: copy!.price!, fieldsOf };
}

/** Every row of the world's Space -- its records, its passages, its documents -- that holds an amount's tag, as text. */
const amountsInSpace = async (world: SealedWorld) => (await world.h.scratch.sql<Array<{ row: string }>>`
    SELECT x::text AS row FROM core.memories x WHERE x.project_id = ${PROJECT} AND x.cluster_id = ${SPACE}
    UNION ALL SELECT p::text FROM core.passages p JOIN core.documents d USING (project_id, document_id) WHERE d.project_id = ${PROJECT} AND d.cluster_id = ${SPACE}
    UNION ALL SELECT d::text FROM core.documents d WHERE d.project_id = ${PROJECT} AND d.cluster_id = ${SPACE}`).map((r) => r.row)
    .filter((row) => /\[AMOUNT_[0-9a-f]{16}_[0-9]+\]/u.test(row));

/** Her erasure's record ended, and what a reader of the world's Space alone reads in clear of its rows at its end: nothing of her price. */
async function endedWithNothingRead(world: SealedWorld) {
    const [record] = await world.h.scratch.sql<Array<{ finished: boolean }>>`SELECT finished_at IS NOT NULL AS finished FROM core.person_erasures`;
    assert.equal(record?.finished, true, 'her erasure ended');
    const { result } = await world.searched(await world.signIn(READER), { question: 'What was quoted for the East and West berths?', spaces: [SPACE], want: 'rows' }, 'clear');
    assert.ok(!JSON.stringify(result).includes('4,200.50'), JSON.stringify(result).slice(0, 600));
    assert.deepEqual(await amountsInSpace(world), [], 'no row of the Space holds an amount\'s tag');
}

// @lesson -- red with a copy's rows taken in its passage alone (services/core/src/repositories/storeErasure.ts, copiesTaken), or a Tier 3 tag
// copied from a writing of its write that holds it no more (copiedMaterial.ts, holderOf): the copy's record kept her value under a tag given
// again, which a reader's model read and copied, and a client that kept the copy's tag copied its value, readable at the erasure's end.
test('@lesson after her erasure\'s stores\' step and before her dictionaries are sealed again, her copied price stands in no row and is given again nowhere: the copy\'s tag a client kept, and its source\'s, are refused, 400 tag_not_readable; at her erasure\'s end nothing of it is read', WAITS, async (t) => {
    const { world, agent, type, amount, copied } = await withHerCopiedPrice(t);
    let met: { readonly amounts: readonly string[]; readonly statuses: readonly unknown[] } | null = null;
    // At the reseal that gives nothing again, after the stores' step: the one inside it gives values again.
    const channel = new Proxy(world.channel, { get(transport, key) {
        if (key !== 'erasureReseal') return Reflect.get(transport, key);
        return async (...args: Parameters<typeof transport.erasureReseal>) => {
            if (met === null && args[0].again.length === 0) {
                const statuses = [];
                for (const [writer, price] of [[await world.signIn(READER), copied], [agent, amount]] as const) {
                    const refused = await world.ingest(writer, '', { publishToSpace: true, typed: { type, records: [{ berth: 'West', price }] } });
                    statuses.push([refused.status, refused.body.code]);
                }
                met = { amounts: await amountsInSpace(world), statuses };
            }
            return transport.erasureReseal(...args);
        };
    } });
    const { runner } = await confirmedErasure(t, { ...world, channel }, [world.identityOfName('PERSON', PERSON)], { callMs: 60_000 });
    assert.equal(await runner.pass(), 1);
    assert.deepEqual(met, { amounts: [], statuses: [[400, 'tag_not_readable'], [400, 'tag_not_readable']] }, 'at the reseal: no amount in the Space, each kept tag refused');
    await endedWithNothingRead(world);
});

// @lesson -- red with a copy written while her erasure is in flight, before its stores' step, left with its record (storeErasure.ts,
// copiesTaken): the chain took its passage, and its record kept her value under a tag given again, readable at the erasure's end.
test('@lesson a copy of her copied price written while her erasure is in flight, before its stores\' step, is taken with the chain: its passage and its record [REDACTED], nothing given again; at her erasure\'s end nothing of it is read', WAITS, async (t) => {
    const { world, worker, type, copied } = await withHerCopiedPrice(t);
    let control: readonly string[] = [];
    const between = async () => {
        if (control.length > 0) return;
        control = await amountsInSpace(world);
        const written = await world.ingest(await world.signIn(READER), '', { publishToSpace: true, typed: { type, records: [{ berth: 'West', price: copied }] } });
        assert.equal(written.status, 202, JSON.stringify(written.body));
        // A still world before the erasure's stores' step: the copy's stages ended, none due, the runners at rest.
        await worker.settled();
        await worker.atRest();
    };
    const { runner } = await confirmedErasure(t, world, [world.identityOfName('PERSON', PERSON)], { between, callMs: 60_000 });
    assert.equal(await runner.pass(), 1);
    assert.ok(control.length > 0, 'the control: the copy still in its rows when the next one is written');
    await endedWithNothingRead(world);
});

// @lesson -- red with a write's mark read apart from its copies' material, or its job enqueued under a mark its erasure moved since (services/core/
// src/repositories/maskedIngest.ts, page_mark; sealedIngestFacts.ts): a copy whose material was read before her erasure would be written after it.
test('@lesson a copy whose first statement read her copied price before her erasure, and whose second comes once her erasure has ended, writes nothing: refused as masked before an erasure, no row of it; nothing of it read', WAITS, async (t) => {
    const { world, type, copied } = await withHerCopiedPrice(t);
    let erased = false;
    world.hooks.afterMask = async () => {
        if (erased) return;
        erased = true;
        const { runner } = await confirmedErasure(t, world, [world.identityOfName('PERSON', PERSON)], { callMs: 60_000 });
        assert.equal(await runner.pass(), 1);
    };
    const late = await world.ingest(await world.signIn(READER), '', { publishToSpace: true, typed: { type, records: [{ berth: 'West', price: copied }] } });
    assert.ok(erased, 'the erasure ran between its two statements');
    // Its own job, by the id its reply gives: its page, refused as masked before her erasure. Its version's first stage, queued beside it to end
    // the version's pages (erasureMarkWriters.test.ts), ends refused too, at the worker's pace: no count of the refused jobs says which is its.
    const { jobId } = late.body as { readonly jobId: string };
    const [own] = await world.h.scratch.sql<Array<{ kind: string; state: string; outcome: unknown }>>`SELECT kind, state, outcome FROM core.ingest_jobs WHERE job_id = ${jobId}`;
    assert.deepEqual([late.status, own], [202, { kind: 'page', state: 'refused', outcome: { reason: 'masked_before_an_erasure' } }], JSON.stringify(late.body));
    await endedWithNothingRead(world);
});
