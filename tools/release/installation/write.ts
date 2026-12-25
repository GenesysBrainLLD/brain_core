// What the program writes in an installation, by its public doors alone, as a customer's comes to hold it: people and their roles, one whose
// were taken away; a project, its Spaces, apps and keys, its masking profile and policy changed; a value of each kind; documents in three
// languages; memories, a type in two versions, its records and a handoff; two chats, a private one among them; links and requests between
// people; deletions, two erasures and a reading in clear; a follower of the feed stopped half way, an MCP host signed in. Every id is kept
// by its name (Made), so that all of it is read again (readings.ts). And what is written later on: a little beside the rest, what is taken
// away, and what is asked for and left under way. What it does not make: a fact published out of a private one, a conversation off the
// record, an unmerge, a link across two types, an adopted key, a type with a period, with a field that names another record or with a
// person's values.

import { randomBytes, randomUUID } from 'node:crypto';
import { asJson, listOf, type Json } from '../../rehearsal/contracts.ts';
import { ERASURE_MS, STAGES_MS } from '../../rehearsal/rehearsal.ts';
import { DELETION_KEPT_MS } from '../../../services/core/src/repositories/deletions.ts';
import { END_USER_KEPT_MS } from '../../../services/core/src/worker/deletionRunner.ts';
import { taken, type Held } from './clients.ts';
import type { Made } from './kept.ts';
import * as material from './material.ts';
import { PEOPLE, type Askers, type Label } from './people.ts';
import { FOLLOWER, inItsTurn, type By } from './readings.ts';

/** How often a wait asks again. */
const ASK_EVERY_MS = 2_000;
const FINISHED = ['succeeded', 'refused', 'failed', 'abandoned'];

/** A memory id of the form a client mints, a document's of the CLI's form. */
const newMemoryId = (): string => `0${randomBytes(16).toString('hex').slice(1)}`;
const newDocument = (): string => `pdf_${randomBytes(8).toString('hex')}`;

export class Writer {
    readonly askers: Askers;
    readonly made: Made;
    readonly say: (line: string) => void;
    /** The MCP host's client document's address, the id of its app. */
    readonly mcpClient: string;
    constructor(askers: Askers, made: Made, mcpClient: string, say: (line: string) => void) { [this.askers, this.made, this.mcpClient, this.say] = [askers, made, mcpClient, say]; }

    id(name: string): string {
        const held = this.made.ids[name];
        if (held === undefined) throw new Error(`nothing of the name ${name} was made`);
        return held;
    }

    /** A call that must be taken, by a person's session, `administrator`'s included, or on a key: what it returned. */
    async must(by: By, operation: string, input: Json, what: string): Promise<Json> {
        const { askers } = this;
        const held = async (): Promise<Held> => {
            if (by.startsWith('key ')) return askers.kept.key(by.slice(4));
            const [label, use = 'data'] = by.split(' ') as [Label, string?];
            return askers.session(await askers.person(label, String(this.made.people[`${label} name`]), this.made.people[label]), use === 'administrator' ? 'admin' : 'data');
        };
        const [credential, whole] = [await held(), { ...(operation === 'createProject' ? {} : { projectId: this.id('project') }), ...input }];
        return taken(await inItsTurn(askers, () => askers.clients.call(credential, operation, whole)), what);
    }
    admin(operation: string, input: Json, what: string): Promise<Json> { return this.must('owner administrator', operation, input, what); }
    /** A call of the administrator's under an Idempotency-Key kept with it, to be asked again later: the answer it had, and nothing made again. */
    again(what: string, operation: string, input: Json): Promise<Json> {
        const asked = { ...input, idempotencyKey: randomUUID() };
        this.made.asked[what] = { by: 'owner administrator', operation, input: { ...(operation === 'createProject' ? {} : { projectId: this.id('project') }), ...asked } };
        return this.admin(operation, asked, what);
    }

    async until<T>(what: string, probe: () => Promise<T | null>, ms: number): Promise<T> {
        const { clock } = this.askers;
        for (const end = clock.now() + ms; ;) {
            const held = await probe();
            if (held !== null) return held;
            if (clock.now() > end) throw new Error(`waited ${Math.round(ms / 1000)} s for ${what}`);
            await clock.sleep(ASK_EVERY_MS);
        }
    }

    /** A job followed to its end by whoever may read it, which must be a good one: what it says of itself then. */
    async succeeded(what: string, read: () => Promise<Json>): Promise<Json> {
        const job = await this.until(what, async () => { const held = await read(); return FINISHED.includes(String(held.state)) ? held : null; }, STAGES_MS);
        if (job.state !== 'succeeded') throw new Error(`${what} ended ${String(job.state)}`);
        return job;
    }

    /** A write's job followed to its end: its document kept by its name, with its Space and its pages. */
    async written(name: string, by: By, { jobId }: Json, { space = 'alpha', pages = 1 } = {}): Promise<{ readonly documentId: string; readonly version: number }> {
        const job = await this.succeeded(`the job of ${name}`, () => this.must(by, 'getJob', { jobId }, `the job of ${name}`));
        Object.assign(this.made.ids, { [`document ${name}`]: String(job.documentId), [`where ${name}`]: `${space} ${pages}` });
        return { documentId: String(job.documentId), version: Number(job.version) };
    }

    /** A memory or a page written and followed, asked under keys of its own. */
    async writes(name: string, by: By, input: Json, options: { readonly space?: string; readonly pages?: number } = {}): Promise<{ readonly documentId: string; readonly version: number; readonly asked: Json }> {
        const asked = { spaceId: this.id(options.space ?? 'alpha'), publishToSpace: true, memoryId: newMemoryId(), idempotencyKey: randomUUID(), ...input };
        return { ...(await this.written(name, by, await this.must(by, 'ingestMemory', asked, name), options)), asked };
    }

    /** Every document of the Spaces at its last stage, and the identities' classes published no more between two looks: what the worker does after an answer is done. */
    async rested(): Promise<void> {
        for (const [space, by] of [['alpha', 'key writer'], ['beta', 'owner']] as const) {
            await this.until(`every document of ${space} at its last stage`, async () => {
                for (let cursor: unknown; ;) {
                    const page = await this.must(by, 'readChanges', { spaces: [this.id(space)], ...(cursor === undefined ? {} : { cursor }) }, `the feed of ${space}`);
                    if (!listOf(page.items).every((item) => item.stage === 3 || item.change === 'deleted')) return null;
                    if (page.nextPollMs !== 0) return page;
                    cursor = page.cursor;
                }
            }, STAGES_MS);
        }
        let known: unknown;
        await this.until('the identities at rest', async () => {
            const { generation } = await this.must('owner', 'listIdentities', { limit: 1 }, 'the generation of the identities');
            const still = generation === known;
            known = generation;
            return still ? true : null;
        }, STAGES_MS);
    }

    /** A page of a document as it is stored, masked. */
    async page(name: string, page = 1): Promise<string> {
        const [space] = String(this.made.ids[`where ${name}`]).split(' ');
        const read = await this.must('owner', 'toolRead', { spaces: [this.id(space!)], doc: this.id(`document ${name}`), page }, name);
        return listOf(asJson(read.data).passages).map((passage) => String(passage.text)).join('\n');
    }
}

type Step = readonly [string, (w: Writer) => Promise<void>];

/** A key of an app's: made for a client key of its own, both kept in a file. */
async function key(w: Writer, name: string, input: Json): Promise<void> {
    const { sdk } = w.askers.clients;
    const clientKey = await sdk.generateClientKey({ extractable: true });
    const created = await w.admin('createKey', { clientKey, name, ...input }, `the key ${name}`);
    w.askers.kept.keepKey(name, { kind: 'apiKey', bearer: (created.apiKey as { reveal(): string }).reveal(), clientKey: await sdk.exportClientKey(clientKey) });
    w.made.ids[`key ${name}`] = String(created.keyId);
}

/** The identity a name's own tag gives it, as the owner reads the project's identities in clear. */
async function identities(w: Writer): Promise<ReadonlyMap<string, { readonly identity: string; readonly tag: string }>> {
    const found = new Map<string, { readonly identity: string; readonly tag: string }>();
    for (let cursor: unknown; ;) {
        const page = await w.must('owner', 'listIdentities', { consent: { mode: 'clear' }, limit: 100, ...(cursor === undefined ? {} : { cursor }) }, 'the identities, in clear');
        for (const row of listOf(page.data)) {
            const [value] = listOf(row.values);
            if (typeof value?.value === 'string') found.set(value.value, { identity: String(row.identity), tag: String(value.tag) });
        }
        if (typeof page.nextCursor !== 'string') return found;
        cursor = page.nextCursor;
    }
}

/** An erasure confirmed, followed to its end. */
async function erased(w: Writer, name: string, input: Json): Promise<void> {
    const confirmed = await w.admin('confirmErasure', { idempotencyKey: randomUUID(), ...input }, `the erasure ${name}`);
    const erasureId = String(confirmed.erasureId);
    w.made.ids[`erasure ${name}`] = erasureId;
    await w.until(`the erasure ${name}`, async () => ((await w.must('owner', 'getErasure', { erasureId }, `the erasure ${name}`)).state === 'erased' ? true : null), ERASURE_MS);
}
/** A person's erasure by one of her names: what is proposed as hers, by her class or by the installation's own step, confirmed. */
async function erasedByName(w: Writer, name: string): Promise<void> {
    const identity = (await identities(w)).get(name)?.identity;
    if (identity === undefined) throw new Error(`the project has no identity of ${name}`);
    const proposal = await w.must('owner', 'proposeErasure', { identity }, `the erasure of ${name}, proposed`);
    const hers = listOf(proposal.candidates).filter((c) => c.type === 'PERSON' && ['class', 'step'].includes(String(c.relation))).map((c) => String(c.identity));
    await erased(w, `of ${name}`, { identity, generation: proposal.generation, identities: [...new Set([identity, ...hers])] });
}

/** An end user of the writer's app, and a memory its agent keeps for her: her id. */
async function endUserWithMemory(w: Writer): Promise<string> {
    const endUser = String((await w.must('key writer', 'createEndUser', {}, 'an end user')).endUserId);
    const accepted = await w.must('key writer', 'ingestMemory', { spaceId: w.id('alpha'), endUser, content: material.FOR_THE_END_USER, source: 'said', memoryId: newMemoryId(), idempotencyKey: randomUUID() }, 'a memory of hers');
    await w.succeeded('the job of a memory of an end user', () => w.must('key writer', 'getJob', { jobId: accepted.jobId }, 'its job'));
    return endUser;
}

/** A turn of a conversation of alpha's, by its author, its answer waited for. */
const said = (w: Writer, by: By, conversationId: string, text: string, more: Json = {}): Promise<Json> =>
    w.must(by, 'sendMessage', { spaceId: w.id('alpha'), conversationId, text, want: 'answer', message: newMemoryId(), idempotencyKey: randomUUID(), ...more }, `a turn: ${text}`);

const ALL = ['ingest', 'search', 'chat', 'history'];

/** What fills an installation, in its order: each step a line of the program's. */
export const WRITE: readonly Step[] = [
    ['the people, the project, its Spaces and its members', async (w) => {
        const run = randomBytes(4).toString('hex');
        for (const label of PEOPLE) {
            const username = `installation-${run}-${label}`;
            Object.assign(w.made.people, { [label]: (await w.askers.person(label, username)).subject, [`${label} name`]: username });
        }
        w.made.ids.project = String((await w.again('the creation of the project', 'createProject', { name: `installation-${run}` })).projectId);
        w.made.ids.alpha = String((await w.again('the creation of a Space', 'createSpace', { name: 'alpha', description: 'The harbour office.' })).spaceId);
        w.made.ids.beta = String((await w.admin('createSpace', { name: 'beta' }, 'the Space beta')).spaceId);
        w.made.ids.gone = String((await w.again('the creation of the Space deleted', 'createSpace', { name: 'gone' })).spaceId);
        for (const label of ['member', 'leaver'] as const) await w.admin('addMember', { spaceId: w.id('alpha'), subject: w.made.people[label] }, `${label}, a member of alpha`);
        await w.admin('addAdministrator', { subject: w.made.people.deputy }, 'the deputy, an administrator');
        // Taken away again: the member is no longer of beta, and administers no more.
        const member = { subject: w.made.people.member };
        for (const [operation, input] of [['addMember', { spaceId: w.id('beta'), ...member }], ['removeMember', { spaceId: w.id('beta'), ...member }], ['addAdministrator', member], ['removeAdministrator', member]] as const) {
            await w.admin(operation, input, `the member: ${operation}`);
        }
        // One who fears a theft ends every session of hers as she signs in again.
        await w.askers.signIn(await w.askers.person('member', String(w.made.people['member name']), w.made.people.member), 'data');
        await w.askers.signIn(await w.askers.person('member', String(w.made.people['member name']), w.made.people.member), 'data', true);
    }],
    ['the apps, the keys, the type of the agents and the policy', async (w) => {
        for (const app of ['writer', 'reader', 'closer']) w.made.ids[`app ${app}`] = String((await w.admin('createApp', { name: app, kind: 'agent' }, `the app ${app}`)).appId);
        const host = await w.admin('createApp', { name: 'host', kind: 'mcp_client', mcpClientId: w.mcpClient }, 'the app of the MCP host');
        w.made.ids['app host'] = String(host.appId);
        await w.admin('updateApp', { appId: host.appId, ifMatch: String(host.revision), approval: 'approved', limits: { requestsPerMinute: 600 } }, "the MCP host's approval");
        const [alpha, beta] = [w.id('alpha'), w.id('beta')];
        await key(w, 'writer', { appId: w.id('app writer'), spaces: [alpha, beta], readSpaces: [alpha, beta], operations: ALL });
        await key(w, 'reader', { appId: w.id('app reader'), spaces: [beta], readSpaces: [alpha], operations: ['search'], readClear: 'forbidden' });
        await key(w, 'closer', { appId: w.id('app closer'), spaces: [alpha], readSpaces: [alpha], operations: ['ingest', 'search'] });
        await key(w, 'before the rotation', { appId: w.id('app reader'), spaces: [alpha], operations: ['search'] });
        await key(w, 'rotated', { appId: w.id('app reader'), spaces: [alpha], operations: ['search'], replaces: w.id('key before the rotation'), overlapSeconds: 0 });
        await key(w, 'revoked', { appId: w.id('app reader'), spaces: [alpha], operations: ['search'] });
        await w.admin('revokeKey', { keyId: w.id('key revoked') }, 'a key revoked');
        w.made.ids['app removed'] = String((await w.admin('createApp', { name: 'removed', kind: 'agent' }, 'an app')).appId);
        await key(w, 'of the app removed', { appId: w.id('app removed'), spaces: [alpha], operations: ['search'] });
        await w.admin('deleteApp', { appId: w.id('app removed') }, 'that app removed');
        w.made.ids.type = String((await w.admin('declareType', { ...material.INSPECTION }, 'the type of the agents')).typeId);
        w.made.ids['closing grant'] = String((await w.admin('createClosingGrant', { writers: [w.id('app writer'), w.id('app closer')], typeId: w.id('type') }, 'a closing grant')).grantId);
        await w.admin('putPolicy', { families: { CARD: 'forbidden' }, release: { PERSON: 'on_request' } }, 'the policy');
    }],
    ['a value of each kind while all are masked; a note while names are left in clear, the masking profile, and a Space that will be deleted', async (w) => {
        await w.writes('the contact sheet', 'owner', { content: material.VALUES });
        await w.admin('updateProject', { masking: { off: ['person'] } }, "the masking profile, people's names left in clear");
        await w.writes('the open note', 'owner', { content: material.IN_CLEAR });
        // The next change withholds it, and a version withheld goes to no stage after the one it is at: it would never be at its last.
        await w.rested();
        await w.admin('updateProject', { masking: { off: ['phone'] } }, 'the masking profile, telephone numbers left in clear');
        await w.writes('the note of the Space deleted', 'owner', { content: material.IN_THE_SPACE_DELETED }, { space: 'gone' });
        for (const name of ['document the note of the Space deleted', 'where the note of the Space deleted']) delete w.made.ids[name];
    }],
    ['documents in three languages, whole and page by page, one written again', async (w) => {
        const [alpha, beta] = [w.id('alpha'), w.id('beta')];
        const whole = taken(await w.askers.clients.document(w.askers.kept.key('writer'), { projectId: w.id('project'), spaceId: alpha, pages: material.ENGLISH, publishToSpace: true }), 'the English document');
        w.made.ids['job the English document'] = String(listOf(whole.pages).at(-1)?.jobId);
        await w.written('the English document', 'key writer', listOf(whole.pages).at(-1) as Json, { pages: material.ENGLISH.length });
        const page = (sourceDoc: string, n: number): Json => ({ source: 'document', provenance: { docType: 'pdf', sourceDoc, pageNumber: String(n) } });
        const german = newDocument();
        for (const [i, content] of material.GERMAN.entries()) await w.writes('the German document', 'key writer', { content, ...page(german, i + 1) }, { pages: i + 1 });
        await w.writes('the Spanish document', 'owner', { content: material.SPANISH, ...page(newDocument(), 1), spaceId: beta }, { space: 'beta' });
        const tides = page(newDocument(), 1);
        await w.writes('the document written again', 'key writer', { content: material.REPLACED.before, ...tides });
        // Where the follower of the feed stops: past these, before all that comes after.
        await w.rested();
        w.made.ids[FOLLOWER] = String((await w.must('key writer', 'readChanges', { spaces: [alpha] }, 'the feed of alpha')).cursor);
        await w.writes('the document written again', 'key writer', { content: material.REPLACED.after, ...tides });
        await w.writes('the document deleted', 'owner', { content: material.DELETED, ...page(newDocument(), 1) });
        await w.writes('the note of the person erased', 'owner', { content: material.ERASED.note });
    }],
    ['memories said, typed records and a handoff, an end user', async (w) => {
        const said = await w.writes('the note of an agent', 'key writer', { content: material.SAID, source: 'said', speaker: 'agent' });
        w.made.asked['a memory'] = { by: 'key writer', operation: 'ingestMemory', input: { projectId: w.id('project'), content: material.SAID, source: 'said', speaker: 'agent', ...said.asked } };
        await w.writes("the leaver's own note", 'leaver', { content: material.BY_THE_LEAVER, source: 'said' });
        const typed = (record: Json, version = 1): Json => ({ type: { id: w.id('type'), version }, records: [record], source: 'said' });
        await w.writes('the first inspection', 'key writer', typed(material.INSPECTED.first));
        const second = await w.writes('the second inspection', 'key writer', typed(material.INSPECTED.second));
        await w.writes('the handoff of the second inspection', 'key closer', { ...typed(material.INSPECTED.handedOver), replaces: { document: second.documentId, version: second.version, because: 'changed' } });
        // The type's next version, a record under it, and the first one closed.
        await w.admin('declareType', { ...material.INSPECTION, name: undefined, typeId: w.id('type'), fields: [...material.INSPECTION.fields, material.NOTE] }, "the type's second version");
        await w.writes('the inspection under the second version', 'key writer', typed(material.INSPECTED.noted, 2));
        await w.admin('closeType', { typeId: w.id('type'), version: 1, state: 'closed' }, "the type's first version closed");
        for (const name of ['endUser', 'the end user deleted']) w.made.ids[name] = await endUserWithMemory(w);
    }],
    ['a chat, a fact kept and one forgotten, a turn deleted', async (w) => {
        const alpha = w.id('alpha');
        const turn = (by: By, conversationId: string, text: string, more: Json = {}): Promise<Json> => said(w, by, conversationId, text, more);
        w.made.ids['conversation of the owner'] = String((await w.must('owner', 'createConversation', { spaceId: alpha }, 'a conversation')).conversationId);
        const conversationId = w.id('conversation of the owner');
        await turn('owner', conversationId, material.CHAT.asks);
        for (const text of [material.CHAT.keeps, material.CHAT.forgets]) {
            if (listOf(asJson((await turn('owner', conversationId, text)).memory).remembered).length === 0) throw new Error(`the chat kept no fact of the turn that asks to keep one: ${text}`);
        }
        const asked = await turn('owner', conversationId, material.CHAT.forget);
        const proposed = listOf(asJson(asked.memory).forget).filter((fact) => String(fact.text).includes(material.CHAT.forgotten)).map((fact) => String(fact.id));
        if (proposed.length === 0) throw new Error(`the chat proposed nothing forgotten, asked to forget a fact: ${JSON.stringify(asked.memory)}`);
        await w.must('owner', 'forgetFacts', { spaceId: alpha, conversationId, messageId: String(asked.message), ids: proposed }, 'a fact forgotten');
        const deleted = await turn('owner', conversationId, material.CHAT.deleted);
        await w.must('owner', 'deleteMessage', { spaceId: alpha, conversationId, messageId: String(deleted.message) }, 'a turn deleted');
        w.made.ids['conversation of the end user'] = String((await w.must('key writer', 'createConversation', { spaceId: alpha, endUser: w.id('endUser') }, "the end user's conversation")).conversationId);
        await turn('key writer', w.id('conversation of the end user'), material.QUESTIONS.endUser, { endUser: w.id('endUser') });
    }],
    ["the identities linked and kept apart, and what people ask of theirs", async (w) => {
        await w.rested();
        const known = await w.until('the names of the documents among the identities', async () => {
            const found = await identities(w);
            return ['Ida Rowntree', 'Owen Strand', 'Tarnwick Marine', 'Clara Feldmann', 'Matthias Oberlin', 'Lucía Bermejo', 'Tomás Arrieta'].every((name) => found.has(name)) ? found : null;
        }, STAGES_MS);
        const of = (name: string) => known.get(name)!;
        Object.assign(w.made.ids, { 'identity of the deputy': of('Owen Strand').identity, 'identity of the one linked': of('Matthias Oberlin').identity, 'tag of the harbour master': of('Ida Rowntree').tag, 'tag of the harbour company': of('Tarnwick Marine').tag });
        const amount = /\[AMOUNT_[0-9a-f]{16}(?:_\d+)?\]/.exec(JSON.stringify(await w.must('owner', 'toolRead', { spaces: [w.id('alpha')], doc: w.id('document the English document'), page: 1 }, 'the English document')))?.[0];
        if (amount !== undefined) w.made.ids['tag of an amount'] = amount;
        await w.again('two identities linked', 'linkIdentities', { identity: of('Matthias Oberlin').identity, other: of('Tomás Arrieta').identity });
        await w.again('two identities kept apart', 'vetoIdentities', { identity: of('Clara Feldmann').identity, other: of('Lucía Bermejo').identity });
        const ask = async (name: string, operation: string, input: Json) => { w.made.ids[`request ${name}`] = String((await w.must('member', operation, input, `a request ${name}`)).requestId); };
        await ask('of an erasure', 'askErasure', { identity: of('Owen Strand').identity });
        await ask('of a veto, closed', 'askVeto', { identity: of('Owen Strand').identity, other: of('Ida Rowntree').identity });
        await w.admin('closePersonRequest', { requestId: w.id('request of a veto, closed'), outcome: 'refused' }, 'a request closed');
        const inspections = await w.must('owner', 'toolRecords', { spaces: [w.id('alpha')], type: material.INSPECTION.name }, 'the inspections');
        const record = /\["space_[0-9a-f]{24}","([^"]+)"\]/.exec(JSON.stringify(listOf(asJson(inspections.data).rows).find((row) => asJson(row.unit).berth === material.INSPECTED.second.berth)))?.[1];
        if (record === undefined) throw new Error('no record of the unit handed over');
        w.made.ids['record handed over'] = record;
    }],
    ['a reading in clear, a name shown to a model, and an MCP host signed in', async (w) => {
        await w.must('owner', 'search', { spaces: [w.id('alpha')], question: material.QUESTIONS.english, want: 'answer', clear: ['Ida Rowntree', material.ERASED.name], consent: { mode: 'clear' } }, 'a search in clear, a name marked');
        await w.askers.hostSignsIn(await w.askers.person('owner', String(w.made.people['owner name']), w.made.people.owner));
        const note = taken(await w.askers.tool('genesysbrain_ingest', { projectId: w.id('project'), spaceId: w.id('alpha'), content: material.BY_THE_HOST, publishToSpace: true }), "the MCP host's note");
        const job = await w.succeeded("the job of the MCP host's note", async () => taken(await w.askers.tool('genesysbrain_get_job', { projectId: w.id('project'), jobId: note.jobId }), 'its job'));
        Object.assign(w.made.ids, { "document the MCP host's note": String(job.documentId), "where the MCP host's note": 'alpha 1' });
    }],
    ['a document, a Space and an end user deleted, a person erased by her names and one by her account', async (w) => {
        await w.rested();
        await w.admin('deleteDocument', { spaceId: w.id('alpha'), documentId: w.id('document the document deleted') }, 'a document deleted');
        await w.admin('deleteSpace', { spaceId: w.id('gone') }, 'a Space deleted');
        await w.must('key writer', 'deleteEndUser', { endUserId: w.id('the end user deleted') }, 'an end user deleted');
        // The time what is deleted is kept, and the worker's pass after it: past it, what it held is gone before anything is read as it stands.
        const gone = w.askers.clock.now() + Math.max(DELETION_KEPT_MS, END_USER_KEPT_MS) + 30_000;
        await erasedByName(w, material.ERASED.name);
        await w.must('leaver', 'askErasure', { account: true }, 'the leaver asks for her erasure');
        await erased(w, 'by account', { account: w.made.people.leaver });
        await w.askers.clock.sleep(Math.max(0, gone - w.askers.clock.now()));
        await w.rested();
    }],
    ['a private conversation after them all, its answers standing on what is left, one of a name shown to a model', async (w) => {
        const conversationId = String((await w.must('owner', 'createConversation', { spaceId: w.id('alpha'), private: true }, 'a private conversation')).conversationId);
        w.made.ids['conversation kept private'] = conversationId;
        for (const [text, more] of [[material.CHAT.asks, {}], [material.CHAT.shows, { clear: ['Owen Strand'], consent: { mode: 'clear' } }], [material.CHAT.keepsPrivate, {}]] as const) await said(w, 'owner', conversationId, text, more);
        await w.rested();
    }],
];

/**
 * What is written later on, beside the rest: a document, a turn of the chat that asks of it. `n` tells one such writing from another. A person
 * and a value of the texts before it are named in it again, and must be given the tags they have there: whatever makes a name's stored form
 * otherwise, with no bridge from the one before, gives her a second identity.
 */
export async function add(w: Writer, n: number): Promise<void> {
    const name = `the document added ${n}`;
    await w.writes(name, 'key writer', { content: material.ADDED.document(n), source: 'document', provenance: { docType: 'pdf', sourceDoc: newDocument(), pageNumber: '1' } });
    await w.must('owner', 'sendMessage', { spaceId: w.id('alpha'), conversationId: w.id('conversation of the owner'), text: material.ADDED.turn(n), want: 'answer', message: newMemoryId(), idempotencyKey: randomUUID() }, 'a turn added');
    await w.rested();
    const [page, mail] = [await w.page(name), /\[EMAIL_[0-9a-f]{16}\]/.exec(await w.page('the contact sheet'))?.[0]];
    for (const [what, tag] of [['Ida Rowntree', w.id('tag of the harbour master')], ['the mail of the quay', mail]] as const) {
        if (tag === undefined || !page.includes(tag)) throw new Error(`${name} names ${what} by another tag than the texts before it: ${String(tag)} is not in ${JSON.stringify(page)}`);
    }
}

/** What was taken away: what no reading may hold any more; the readings it has refused, each by its name with the code; and what else it moves, by the ids that name it, the key that the revoked one replaced among them. */
export type Taken = { readonly gone: readonly string[]; readonly refused: Readonly<Record<string, string>>; readonly touched: readonly string[] };

/** What is taken away later on: a document deleted, a person erased, a key revoked -- the three a copy of before brings back. */
export async function take(w: Writer): Promise<Taken> {
    const document = w.id('document the Spanish document');
    await w.admin('deleteDocument', { spaceId: w.id('beta'), documentId: document }, 'the Spanish document deleted');
    const hers = (await identities(w)).get(material.TAKEN.person)?.identity;
    await erasedByName(w, material.TAKEN.person);
    await w.admin('revokeKey', { keyId: w.id('key rotated') }, 'the rotated key revoked');
    await w.rested();
    return {
        gone: [material.TAKEN.person, String(hers), material.TAKEN.word], touched: [document, w.id('key rotated'), w.id('key before the rotation')],
        // The veto asked again names her: an identity the project has no more.
        refused: { 'the Spanish document, page 1': 'tool_error', 'what the key rotated says of itself': 'unauthorized', 'two identities kept apart, asked again': 'identity_not_found' },
    };
}

/**
 * What a document and a deletion left under way need, made before everything is read: a Space of the document's own, which no other reading
 * reads, and an end user with a memory of hers, whom no operation lists -- so that once both have ended the rest still answers as it did.
 */
export async function readyToAsk(w: Writer): Promise<void> {
    w.made.ids.apart ??= String((await w.admin('createSpace', { name: 'apart' }, 'a Space apart')).spaceId);
    w.made.ids['the end user to delete'] = await endUserWithMemory(w);
    await w.rested();
}

/**
 * The two asked for and left under way, as just before a stop. The document's end is waited for by the next command; the deletion's no
 * operation shows, and an operator reads it by the query of the tables (tables.ts), which counts what is under way.
 */
export async function ask(w: Writer): Promise<void> {
    await w.must('key writer', 'deleteEndUser', { endUserId: w.id('the end user to delete') }, 'an end user deleted');
    const accepted = await w.must('owner', 'ingestMemory', { spaceId: w.id('apart'), content: material.UNDER_WAY.text, publishToSpace: true, memoryId: newMemoryId(), idempotencyKey: randomUUID() }, 'a document left under way');
    w.made.underWay = [{ name: 'the document asked for before the stop', accepted }];
}

/** The document left under way waited for to its last stage, and held to have been done once: one version, each of its three stages told once, its words in one passage. */
export async function ended(w: Writer): Promise<void> {
    for (const { name, accepted } of w.made.underWay) {
        const { documentId, version } = asJson(accepted);
        const spaces = [w.id('apart')];
        const item = await w.until(`${String(name)} at its last stage`, async () => {
            const page = await w.must('owner', 'readChanges', { spaces }, 'the feed of the Space apart');
            return listOf(page.items).find((held) => held.documentId === documentId && held.stage === 3) ?? null;
        }, STAGES_MS);
        const page = asJson((await w.must('owner', 'toolRead', { spaces, doc: documentId, page: 1 }, String(name))).data);
        const texts = listOf(page.passages).map((passage) => passage.text);
        if (version !== 1 || item.version !== 1 || item.changes !== 3 || texts.length !== 1 || !material.UNDER_WAY.read.test(String(texts[0]))) {
            throw new Error(`${String(name)} was not done once: ${JSON.stringify({ version, item, passages: texts.length })}`);
        }
        w.say(`ended, once: ${String(name)}`);
    }
}
