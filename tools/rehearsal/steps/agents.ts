// The journey's eighth and ninth steps, what agents hand one another: a type their owner declares and closes, its records written by one
// agent, one of them asked again and written again, and closed by another under the owner's grant, a name copied between Spaces by its
// tag; and the feed they follow, from a cursor, with the notes both MCP servers write, the local MCP's tools giving what the CLI gives.

import { randomUUID } from 'node:crypto';
import { check, oneLine, refusalHolds, restored, sameJson, sameSet, type Behind, type Check, type Conditions } from '../checks.ts';
import { asJson, listOf, texts, type Json } from '../contracts.ts';
import { COPY_QUESTION, ENGLISH, ERASED, GERMAN, NOTES, copiedNote } from '../material.ts';
import type { Own, Rehearsal, Step, Written } from '../rehearsal.ts';
import { SPACES } from './project.ts';
import {
    atRest, catalog, cliFeed, dataOf, feedRead, historyOf, jobEnded, jobHolds, leaves, openedFor, opensAsFound, pageRead, readAs, readOn, readerKey, recordsOf, settled, standsHolds, tool, typeOf, unitsOf,
    type FeedRead, type Poll,
} from './readings.ts';
import { judged } from './replies.ts';

/** The agents' type, as its owner declares it: no common order, so that another agent's close holds by a grant alone. Who receives a delivery is what it holds to mask. */
export const DELIVERY = {
    name: 'delivery', description: 'A delivery of a shipment: how many pallets it holds, when it is due, who receives it, and whether it is still open.',
    fields: [
        { name: 'shipment', type: 'string', description: 'The shipment delivered.', required: true },
        { name: 'pallets', type: 'number', description: 'How many pallets it holds.', required: true },
        { name: 'status', type: 'string', description: 'open or closed.', required: true },
        { name: 'due', type: 'date', description: 'The day it is due.', required: false },
        { name: 'receiver', type: 'entity', description: 'Who receives it.', required: false },
    ],
    unitKey: ['shipment'], subject: [['shipment']], succession: 'state', commonOrder: false,
};
const RECEIVER = ENGLISH.people[1] as string;
const FIRST = { shipment: 'SHP-0001', pallets: 12, status: 'open', due: '2026-11-20', receiver: RECEIVER };
const SECOND = { shipment: 'SHP-0002', pallets: 7, status: 'open', due: '2026-11-27', receiver: RECEIVER };
/** The second delivery as it is written at first, before it is written again under its memory id. */
const EARLIER = { ...SECOND, pallets: 9 };
const FIRST_QUESTION = 'Which delivery holds the shipment SHP-0001?';
type Delivery = typeof FIRST;

/** A delivery as its record states it, each field a line; and as its page reads, its type's name and its place in its write before them. */
const linesOf = (written: Delivery): readonly string[] => Object.entries(written).map(([field, value]) => `${field}: ${value}`);
const wordsOf = (written: Delivery): string => [`${DELIVERY.name} 1`, ...linesOf(written)].join('\n');

/** A delivery as it is read where the clear is not asked: who receives it by her tag. */
const maskedOf = (r: Rehearsal, written: Delivery): Delivery => ({ ...written, receiver: r.tagOf(written.receiver) });

/** Whether a text read masked says what `written` does, each field's line. */
const saysAll = (r: Rehearsal, text: unknown, written: Delivery): boolean => linesOf(maskedOf(r, written)).every((line) => String(text).split('\n').includes(line));

/** A unit's values today, each field's as they are written; and those of a delivery that stands as `written` says, one for each field. */
const frontOf = (row: Json | undefined): Json => Object.fromEntries(Object.entries(asJson(row?.front)).map(([field, held]) => [field, listOf(held).map((v) => v.value)]));
const valuesOf = (r: Rehearsal, written: Delivery): Json => {
    const { shipment: _key, ...values } = maskedOf(r, written);
    return Object.fromEntries(Object.entries(values).map(([field, value]) => [field, [String(value)]]));
};
const standsAs = (r: Rehearsal, row: Json | undefined, written: Delivery): boolean => sameJson(frontOf(row), valuesOf(r, written));

/** Whether `name` stands behind her own tag in a text read masked, held to the words it was written in. */
const standsBehind = (r: Rehearsal, behind: readonly Behind[] | null, name: string): boolean => behind?.some((b) => b.tag === r.tagOf(name) && b.writing === name) === true;

/**
 * A document written since `from`'s head, waited for to its third stage: the feed read on from there tells it alone, to the CLI and to the
 * local MCP, its row the one the feed has from the start, as `more` holds it. What the CLI read, to read on from.
 */
async function toldAlone(r: Rehearsal, checks: Check[], what: string, from: FeedRead, document: Written, more: (item: Json) => Conditions): Promise<FeedRead> {
    const row = (await atRest(r, 'writer', 'alpha', [document])).get(document.documentId);
    const localFeed: Poll = async (cursor) => r.value(await r.local.tool('genesysbrain_changes', { projectId: r.project, spaces: [r.need('alpha')], cursor }), "the local MCP's feed");
    const [delta, byLocal] = [await readOn(r, cliFeed(r, 'writer', 'alpha'), from), await readOn(r, localFeed, from)];
    const item = delta.items.get(document.documentId);
    checks.push(check(`read on from the cursor, the feed gives ${what} alone, to the CLI and to the local MCP`, {
        'that one, no other': sameSet(delta.anew.map((told) => told.documentId), [document.documentId]), 'a document once a page': delta.once && byLocal.once,
        'from the cursor, nothing lost': [delta, byLocal].every(({ first }) => first.fromStart === false && first.truncated === false && first.narrowed === false),
        'the same to both': sameJson(byLocal.anew, delta.anew), 'as the feed from the start has it': sameJson(item, row), ...standsHolds(r, item, document, 'alpha'), 'its last change a stage': item?.change === 'stage', ...more(asJson(item)),
    }, delta.anew));
    return delta;
}

export const AGENTS: readonly Step[] = [
    {
        name: 'the agents: a type declared and closed, typed writes, a handoff, a copy between Spaces',
        async run(r, checks) {
            const alpha = r.need('alpha');
            const { fields, subject, unitKey, commonOrder: _order, ...named } = DELIVERY;
            const declared = r.ok(await r.admin(r.owner, ['types', 'declare', '--name', named.name, '--description', named.description, '--fields', JSON.stringify(fields), '--unit-key', unitKey.join(','),
                '--subject', JSON.stringify(subject), '--succession', named.succession, '--no-common-order']), "the agents' type, declared");
            const typeId = String(declared.typeId);
            r.made.ids.type = typeId;
            const listed = typeOf(await catalog(r), typeId);
            checks.push(check("the owner declares the agents' type through the CLI, and the catalog holds it as she declared it, open", {
                'its contract, whole': Object.entries(DELIVERY).every(([member, given]) => sameJson(declared[member], given)), 'its first version, open, hers': declared.version === 1 && declared.state === 'open' && declared.origin === 'declared' && declared.creator === 'administrator',
                'the same in the catalog': sameJson(listed, declared),
            }, listed));
            const write = (key: string, record: Delivery, more: readonly string[] = []) => r.key(key, ['memories', 'ingest', '--type', `${typeId}@1`, '--records', r.json(`delivery-${record.status}`, [record]), '--publish', '--space', alpha, ...more]);
            /** A typed write that must be taken, the version due of its document: kept, its first stage ended well. */
            const written = async (key: string, record: Delivery, accepted: Json, what: string, { version = 1, replaces = null }: Due = {}): Promise<Written> => {
                const document = r.wrote('alpha', accepted, { app: key, source: 'said', replaces }, wordsOf(record));
                const job = r.ok(await r.key(key, ['jobs', 'get', document.jobId, '--wait']), `${what}'s job`);
                checks.push(check(`${what} has its first stage`, { 'the version due, no repeat': accepted.version === version && accepted.repeated === false, ...jobHolds(job, document) }, job));
                return document;
            };
            /** A memory id of the form a client mints. */
            const memoryId = (): string => `0${randomUUID().replaceAll('-', '').slice(1)}`;
            const reserved = await write('writer', FIRST, ['--memory-id', `8${'0'.repeat(31)}`]);
            const taken = r.ok(await write('writer', FIRST, ['--memory-id', memoryId()]), 'the first delivery');
            r.followed(checks, "a memory id of the form the installation keeps for its own", asJson(reserved.json), 'memory_id_reserved', 'a memory id of the other form: the write is taken', { 'taken, no repeat': taken.repeated === false }, taken);
            const first = await written('writer', FIRST, taken, 'the first delivery');
            const under = { memory: ['--memory-id', memoryId()], key: ['--idempotency-key', randomUUID()] };
            const second = await written('writer', EARLIER, r.ok(await write('writer', EARLIER, [...under.memory, ...under.key]), 'the second delivery'), 'the second delivery');
            const rows = await atRest(r, 'writer', 'alpha', [first, second]);
            checks.push(check('both typed writes stand in the feed, by the app that wrote them, of their type alone', Object.assign({}, ...[first, second].map((d, i) => {
                const item = rows.get(d.documentId);
                const of = ['the first', 'the second'][i] as string;
                return { ...Object.fromEntries(Object.entries(standsHolds(r, item, d, 'alpha')).map(([name, ok]) => [`${of} ${name}`, ok])), [`${of} of its type`]: sameSet(texts(item?.typeIds), [typeId]), [`${of} by its app`]: item?.writer === r.need('app_writer') };
            })), [first, second].map((d) => rows.get(d.documentId))));
            await writtenAgain(r, checks, { write, written, under, first, second });
            await handedOff(r, checks, { typeId, write, written, first });
            await copied(r, checks);
            const closed = r.ok(await r.admin(r.owner, ['types', 'state', typeId, '--type-version', '1', '--state', 'closed']), "the agents' type, closed");
            const shut = typeOf(await catalog(r), typeId);
            checks.push(check('the owner closes the type through the CLI: closed in the catalog, its contract as it was', {
                'closed, as answered': sameJson(closed, { ...declared, state: 'closed' }), 'closed in the catalog, nothing else changed': sameJson(shut, { ...declared, state: 'closed' }),
            }, shut));
            const late = await write('writer', { ...SECOND, shipment: 'SHP-0003' });
            checks.push(refusalHolds('a typed write of the closed type', asJson(late.json), 'type_closed'));
            const after = await unitsOf(r, 'alpha', DELIVERY.name, null, 'every delivery');
            checks.push(check('it wrote nothing: the deliveries are the two', { 'read whole': after.whole, 'the two, no other': sameSet(after.rows.map((row) => asJson(row.unit).shipment), [FIRST.shipment, SECOND.shipment]) }, after.rows.map((row) => row.unit)));
        },
    },
    {
        name: "the feed read from a cursor, and the agents' notes through both MCP servers",
        async run(r, checks) {
            const alpha = r.need('alpha');
            const start = await settled(r, 'writer', 'alpha');
            const rows = [...start.items.values()];
            checks.push(check('the feed from the start holds each document the run wrote in alpha, and no other', {
                'from the start': start.first.fromStart === true, 'each of them, no other': sameSet([...start.items.keys()], r.writtenIn('alpha')), 'a document once a page': start.once, 'each of alpha': rows.every((item) => item.spaceId === alpha),
                'the forgotten fact alone deleted': sameSet(rows.filter((item) => item.change === 'deleted').map((item) => item.documentId), [r.need('fact')]),
            }, rows.map((item) => `${String(item.documentId)} ${String(item.change)}`)));
            const local = r.wrote('alpha', r.value(await r.local.tool('genesysbrain_ingest', { content: NOTES.local }), "the local MCP's note"), { app: 'writer', source: 'said' }, NOTES.local);
            const localJob = async (more: Json = {}) => r.value(await r.local.tool('genesysbrain_get_job', { projectId: r.project, jobId: local.jobId, ...more }), "the local note's job");
            const state = await jobEnded(r, "the local note's job", () => localJob({ fields: 'state' }));
            checks.push(check('a job asked for its state alone gives that, with its id', { 'the two, no more': sameSet(Object.keys(state), ['jobId', 'state']), 'its own, ended well': state.jobId === local.jobId && state.state === 'succeeded' }, state));
            const delta = await toldAlone(r, checks, "the local MCP's note", start, local, (item) => ({ 'by its writer': item.writer === r.need('app_writer') }));
            const still = await readOn(r, cliFeed(r, 'writer', 'alpha'), delta);
            checks.push(check('read on again with nothing written since, the feed tells nothing new', { 'nothing new': still.anew.length === 0, 'from the cursor': still.first.fromStart === false && still.first.truncated === false }, still.head));
            const hosted = r.wrote('alpha', r.value(await r.hosted.tool('genesysbrain_ingest', { projectId: r.project, spaceId: alpha, content: NOTES.hosted, publishToSpace: true }), "the hosted MCP's note"), { app: null, source: 'said' }, NOTES.hosted);
            const hostedJob = await jobEnded(r, "the hosted note's job", async () => r.value(await r.hosted.tool('genesysbrain_get_job', { projectId: r.project, jobId: hosted.jobId }), "the hosted note's job"));
            await toldAlone(r, checks, "the hosted MCP's note", still, hosted, (item) => ({ 'by its writer': /^host_[0-9a-f]{6}$/.test(String(item.writer)) }));
            for (const [what, note, job] of [['the local', local, await localJob()], ['the hosted', hosted, hostedJob]] as const) {
                const read = await pageRead(r, note.documentId, `${what} MCP's note`);
                checks.push(check(`${what} MCP's note is written, its job ended well, and reads back as it was written`, { ...jobHolds(job, note), 'its words': read.behind !== null, 'its first version': note.version === 1 }, read.text));
            }
            const spaces = listOf(r.value(await r.hosted.tool('genesysbrain_spaces', { projectId: r.project }), "the hosted MCP's Spaces").data);
            checks.push(check('the hosted MCP lists the Spaces its person reads, each by its id and name', { 'the three, no other': sameSet(spaces.map((s) => `${String(s.spaceId)} ${String(s.name)}`), SPACES.map((s) => `${r.need(s)} ${s}`)) }, spaces.map((s) => s.name)));
            await localTools(r, checks);
        },
    },
];

/** What is due of a write that is not its document's first, or that names the one it takes the place of. */
type Due = { readonly version?: number; readonly replaces?: string | null };
/** How a step writes deliveries: a write asked for, and one that must be taken (above). */
type Writing = { write(key: string, record: Delivery, more?: readonly string[]): ReturnType<Rehearsal['key']>; written(key: string, record: Delivery, accepted: Json, what: string, due?: Due): Promise<Written> };

/** The two deliveries written, and the names the second was written under: its memory id, its Idempotency-Key. */
type Deliveries = { readonly first: Written; readonly second: Written; readonly under: { readonly memory: readonly string[]; readonly key: readonly string[] } };

/**
 * The second delivery asked again `under` its Idempotency-Key, which writes nothing more; then written again under its memory id, with other
 * values: a version more of its document, read in the place of the one before by every reader of it from then on.
 */
async function writtenAgain(r: Rehearsal, checks: Check[], { write, written, under, first, second }: Writing & Deliveries): Promise<void> {
    const pages = [await pageRead(r, first.documentId, 'the first delivery'), await pageRead(r, second.documentId, 'the second delivery')] as const;
    checks.push(check('each typed write reads back as it was written, who receives it by her tag', { 'the first': standsBehind(r, pages[0].behind, RECEIVER), 'the second': standsBehind(r, pages[1].behind, RECEIVER) }, pages.map((page) => page.text)));
    const feed = cliFeed(r, 'writer', 'alpha');
    const start = await feedRead(feed);
    const again = r.ok(await write('writer', EARLIER, [...under.memory, ...under.key]), 'the second delivery, asked again');
    const still = await readOn(r, feed, start);
    checks.push(check('the second delivery asked again under its Idempotency-Key is the write it was, and no more', {
        'a repeat': again.repeated === true, 'its document, version and job': sameJson([again.documentId, again.version, again.jobId], [second.documentId, second.version, second.jobId]), 'nothing new in the feed': still.anew.length === 0,
    }, again));
    // The replies so far say its first version, which none may once the second is read.
    judged(r);
    const accepted = r.ok(await write('writer', SECOND, under.memory), 'the second delivery, written again');
    const next = await written('writer', SECOND, { ...accepted, documentId: second.documentId }, "the second delivery's second version", { version: 2 });
    const was = start.items.get(second.documentId);
    await toldAlone(r, checks, "the second delivery's second version", still, next, (item) => ({ 'its own writer still': item.writer === was?.writer, 'another event than before': Number(item.changes) > Number(was?.changes) }));
    const page = await pageRead(r, next.documentId, 'the second delivery, written again');
    checks.push(check('a memory written again under its id is a version more of its document, read in its new words alone', {
        'of the same document': accepted.documentId === second.documentId, 'read at that version': page.data.version === next.version, 'in its new words, who receives it by her tag': standsBehind(r, page.behind, RECEIVER),
    }, page.text));
}

/** A close by another agent: without the owner's grant no more than another value, with it the close of the very item it names; the grant taken back, both values again. */
async function handedOff(r: Rehearsal, checks: Check[], of: Writing & { readonly typeId: string; readonly first: Written }): Promise<void> {
    const deliveries = async (what: string, open: boolean) => {
        const read = await unitsOf(r, 'alpha', DELIVERY.name, open ? { field: { status: 'open' } } : null, what);
        return { ...read, names: read.rows.map((row) => asJson(row.unit).shipment), row: (shipment: string) => read.rows.find((row) => asJson(row.unit).shipment === shipment) };
    };
    const before = await deliveries('the open deliveries', true);
    checks.push(check('before the handoff the open deliveries, read whole, are the two, each as it was written', {
        'read whole': before.whole, 'the two, no other': sameSet(before.names, [FIRST.shipment, SECOND.shipment]), 'the first as written': standsAs(r, before.row(FIRST.shipment), FIRST), 'the second as written last': standsAs(r, before.row(SECOND.shipment), SECOND),
    }, before.rows.map((row) => [row.unit, frontOf(row)])));
    const [alpha, closer] = [r.need('alpha'), r.need('app_closer')];
    const writers = [r.need('app_writer'), closer];
    const grant = r.ok(await r.admin(r.owner, ['closing-grants', 'create', '--writers', writers.join(','), '--type-id', of.typeId]), 'a closing grant');
    const grants = () => r.listed(r.owner, ['closing-grants', 'list'], 'the closing grants');
    const listed = await grants();
    checks.push(check('a closing grant, the one there is, names both agents over the type', {
        'the one listed': listed.length === 1 && sameJson(listed[0], grant), 'both agents': sameSet(texts(grant.writers), writers), 'over the type alone': grant.typeId === of.typeId && grant.spaceId === null, 'given by the owner': grant.grantedBy === r.owner.subject,
    }, listed));
    const closing = { ...FIRST, status: 'closed' };
    const accepted = r.ok(await of.write('closer', closing, ['--replaces', JSON.stringify({ document: of.first.documentId, version: of.first.version, because: 'changed' })]), 'the handoff: another agent closes the first delivery');
    const close = await of.written('closer', closing, accepted, 'the close', { replaces: of.first.documentId });
    const feed = await atRest(r, 'writer', 'alpha', [close]);
    const [open, all] = [await deliveries('the open deliveries after the handoff', true), await deliveries('every delivery after the handoff', false)];
    const front = all.row(FIRST.shipment);
    checks.push(check('the close binds to the item it names, a document of its own', {
        bound: accepted.replacement === 'bound', 'another document': close.documentId !== of.first.documentId, 'in its place in the feed': feed.get(close.documentId)?.replaces === of.first.documentId,
    }, accepted));
    checks.push(check('the handoff holds: the open deliveries, read whole, are the second alone; the first is closed, by the other agent', {
        'read whole': open.whole && all.whole, 'the second alone open': sameSet(open.names, [SECOND.shipment]), 'both among all': sameSet(all.names, [FIRST.shipment, SECOND.shipment]), 'the first closed': standsAs(r, front, closing),
        'said by the closer': listOf(asJson(front?.front).status).every((v) => listOf(v.said_by).length === 1 && listOf(v.said_by)[0]?.app === closer), 'the second as it was': standsAs(r, all.row(SECOND.shipment), SECOND),
    }, all.rows.map((row) => [row.unit, frontOf(row)])));
    const history = await historyOf(r, 'alpha', recordsOf(asJson(front?.front).status)[0], "the first delivery's history");
    const [was, now] = [of.first, close].map(({ documentId }) => history.rows.find((row) => row.document === documentId));
    checks.push(check('its history keeps both: the open one earlier, closed by the close, the closed one in front', {
        'of the first delivery, whole': history.whole && history.replies.every((reply) => asJson(dataOf(reply).unit).shipment === FIRST.shipment), 'the two, no other': history.rows.length === 2,
        'each of alpha': history.rows.every((row) => texts(row.id)[0] === alpha), 'each as it was written': saysAll(r, was?.statement, FIRST) && saysAll(r, now?.statement, closing),
        'the open one closed by the close, its day': was?.standing === 'earlier' && sameJson([asJson(was.closed_by).document, asJson(was.closed_by).day], [close.documentId, now?.day]), 'the close in front': now?.standing === 'front',
        'the open one behind the unit': sameJson(front?.earlier, { count: 1, newest: [was?.id] }),
    }, history.rows.map((row) => `${String(row.document)} ${String(row.standing)}`)));
    const found = listOf(r.ok(await r.key('writer', ['search', '--file', '-', '--spaces', alpha], { stdin: FIRST_QUESTION }), 'a search for the first delivery').data);
    const displaced = asJson(found.find((row) => row.documentId === of.first.documentId)?.displaced);
    checks.push(check('a search that finds the first delivery as it was says what took its place', {
        'the close, by the closer, from its day': sameJson([displaced.by, displaced.writer, displaced.day], [close.documentId, closer, now?.day]), 'what it says now': saysAll(r, displaced.now, closing),
    }, displaced));
    // The replies so far say the first delivery displaced by the close, which none may once the grant it closed by is gone.
    judged(r);
    r.ok(await r.admin(r.owner, ['closing-grants', 'delete', String(grant.grantId)]), 'the closing grant, deleted');
    Object.assign((r.made.own[close.documentId] as Own).replaces ?? {}, { holds: false });
    const [none, again] = [await grants(), await deliveries('every delivery, the grant taken back', false)];
    const both = again.row(FIRST.shipment);
    checks.push(check('the grant taken back, the close holds no more by it: the first delivery shows both values, undecided, the second as it was', {
        'no grant listed': none.length === 0, 'both values': sameSet(texts(frontOf(both).status), [FIRST.status, closing.status]) && sameSet(texts(both?.undecided), ['status']),
        'its other values as they were': sameJson({ ...frontOf(both), status: [FIRST.status] }, valuesOf(r, FIRST)), 'the second as it was': standsAs(r, again.row(SECOND.shipment), SECOND),
    }, again.rows.map((row) => [row.unit, frontOf(row)])));
}

/** A person's tag copied out of a masked read into another Space: read there as hers; refused to a writer who may not read it, who writes the name itself. */
async function copied(r: Rehearsal, checks: Check[]): Promise<void> {
    const name = RECEIVER;
    const tag = r.tagOf(name);
    const copy = r.wrote('beta', r.ok(await r.key('writer', ['memories', 'ingest', '--file', r.text('copy.txt', copiedNote(tag)), '--publish', '--space', r.need('beta')]), 'a copy of a tag into beta'), { app: 'writer' }, copiedNote(name));
    const item = (await atRest(r, 'writer', 'beta', [copy])).get(copy.documentId);
    const masked = await tool(r, 'writer', 'entity', { tag: name, list: 'passages' }, ['beta'], 'her passages in beta');
    const inClear = r.ok(await r.key('writer', ['search', '--file', '-', '--consent', 'clear', '--spaces', r.need('beta')], { stdin: COPY_QUESTION }), 'the copy read in clear in beta');
    await leaves(r, checks, 'the copy read in clear', { reader: readerKey(r, 'writer'), collection: 'search', want: 'rows', rows: listOf(inClear.data).length, writings: openedFor(listOf(inClear.data)), results: 0 });
    const row = listOf(inClear.data).find((x) => x.documentId === copy.documentId);
    /** Whether a reading of her passages finds her by her tag, in one document alone; and whether that holds the note's words, her tag in her place. */
    const alone = (data: Json, { documentId }: Written): boolean => data.tag === tag && sameSet(listOf(data.passages).map((p) => p.document), [documentId]);
    const inPlace = (data: Json): boolean => standsBehind(r, readAs(r, listOf(data.passages)[0]?.text, copiedNote(name)), name);
    checks.push(check("a person's tag copied into beta is hers there too: found by her name, behind a tag masked, the words with her name in clear", {
        ...standsHolds(r, item, copy, 'beta'), 'found by her name, alone': alone(dataOf(masked), copy), 'her tag in its place, masked': inPlace(dataOf(masked)),
        'her name in its place, in clear': oneLine(restored(row?.text, row?.values)) === copiedNote(name),
    }, { masked: dataOf(masked).passages, row }));
    const refused = await r.key('reader', ['memories', 'ingest', '--file', r.text('copy.txt', copiedNote(tag)), '--publish', '--space', r.need('gamma')]);
    const empty = await feedRead(cliFeed(r, 'reader', 'gamma'));
    const anew = r.wrote('gamma', r.ok(await r.key('reader', ['memories', 'ingest', '--file', r.text('named.txt', copiedNote(name)), '--publish', '--space', r.need('gamma')]), 'the name itself, written in gamma'), { app: 'reader' }, copiedNote(name));
    r.made.ids.gammaNote = anew.documentId;
    const job = r.ok(await r.key('reader', ['jobs', 'get', anew.jobId, '--wait']), "the note's job");
    const hers = dataOf(await tool(r, 'reader', 'entity', { tag: name, list: 'passages' }, ['gamma'], 'her passages in gamma'));
    r.followed(checks, 'a tag its writer reads in clear nowhere, copied into gamma', asJson(refused.json), 'tag_not_readable', 'the value itself in its place: the note is written, hers', {
        'nothing written by the refused one': empty.items.size === 0, ...jobHolds(job, anew), 'the note found by her name, alone': alone(hers, anew), 'its words, her tag in her place': inPlace(hers),
    }, hers.passages);
}

/** The local MCP's other tools, each giving what the CLI's command of the same operation gives on the same key. */
async function localTools(r: Rehearsal, checks: Check[]): Promise<void> {
    const alpha = r.need('alpha');
    const local = async (name: string, args: Json) => r.value(await r.local.tool(`genesysbrain_${name}`, args), `the local MCP's ${name}`);
    const spaces = listOf((await local('spaces', {})).data);
    checks.push(check("the local MCP lists the Spaces its key reads or writes, each by its id and name", { 'the two, no other': sameSet(spaces.map((s) => `${String(s.spaceId)} ${String(s.name)}`), ['alpha', 'beta'].map((s) => `${r.need(s)} ${s}`)) }, spaces.map((s) => s.name)));
    const types = await r.pages(async (cursor) => local('types', cursor === null ? {} : { cursor }));
    const byCli = await catalog(r);
    checks.push(check("the local MCP lists the catalog, the CLI's, the agents' type closed in it", {
        'every page': types.whole, 'the same types': sameJson(types.items, byCli), "the agents' type closed": types.items.some((t) => t.typeId === r.need('type') && t.state === 'closed'),
    }, types.items.map((t) => `${String(t.name)} ${String(t.state)}`)));
    const [record] = recordsOf((await unitsOf(r, 'alpha', DELIVERY.name, { field: { shipment: SECOND.shipment } }, 'the second delivery')).rows[0]);
    const alike: ReadonlyArray<readonly [string, string, Json, string, (data: Json) => boolean]> = [
        ['read', 'read', { doc: r.document('en').documentId, page: 1 }, 'the English page, as it was written', (d) => readAs(r, listOf(d.passages).map((p) => String(p.text)).join('\n'), ENGLISH.pages[0] as string) !== null],
        ['entity', 'entity', { tag: ERASED.name }, 'her tag, by her name', (d) => d.tag === r.tagOf(ERASED.name) && d.found === true && listOf(d.places).some((place) => place.document === r.document('en').documentId)],
        ['records', 'records', { type: DELIVERY.name }, 'both deliveries, whole', (d) => d.complete === true && sameSet(listOf(d.rows).map((row) => asJson(row.unit).shipment), [FIRST.shipment, SECOND.shipment])],
        ['unit_history', 'unit-history', { record }, "the second delivery's history, its one write", (d) => listOf(d.rows).length === 1 && saysAll(r, listOf(d.rows)[0]?.statement, SECOND) && sameJson(listOf(d.rows)[0]?.id, record)],
    ];
    for (const [name, command, call, gives, holds] of alike) {
        const [mine, its] = [await local(name, { projectId: r.project, spaces: [alpha], ...call }), await tool(r, 'writer', command, call, ['alpha'], `the CLI's ${command}`)];
        checks.push(check(`the local MCP's ${name} gives ${gives}, as the CLI does`, { 'what was asked': holds(dataOf(mine)), 'as the CLI gives it': sameJson(dataOf(mine), dataOf(its)) }, JSON.stringify(dataOf(mine)).slice(0, 200)));
    }
    const found = await local('record_search', { projectId: r.project, spaces: [alpha], query: GERMAN.question });
    const records = listOf(dataOf(found).records);
    checks.push(check("the local MCP's record_search finds the records nearest a question, the German document's among them", {
        'of the document that answers it': records.some((x) => x.document === r.document('de').documentId), 'none of another document': records.every((x) => r.writtenIn('alpha').includes(String(x.document))), 'each of alpha': records.every((x) => texts(x.id)[0] === alpha),
        'the nearest opens by its id, as it was found': await opensAsFound(r, 'alpha', records[0]),
    }, records.map((x) => `${String(x.type)} of ${String(x.document)}`)));
    const larger = await local('private', { projectId: r.project, spaces: [alpha], steps: [{ op: 'max', rows: [{ id: 'a', label: 'a', value: '1' }, { id: 'b', label: 'b', value: '2' }] }] });
    checks.push(check("the local MCP's private gives the larger of two plain numbers, a public result", { 'one step': listOf(dataOf(larger).steps).length === 1, 'the larger': listOf(dataOf(larger).steps)[0]?.value === 2, public: listOf(dataOf(larger).steps)[0]?.public === true }, dataOf(larger).steps));
}
