// The journey's thirteenth and fourteenth steps: a person's erasure, asked by the administrators, and an account's. After the first, every
// door and every depth that gave her is asked again, and no reply of any from then on may hold her, by her name or by her tag
// (replies.ts); the destinations her name was let out to are listed as the audits kept them. After the second, what she wrote is gone and
// her rights stay. Past each, all that was not hers stands as it was (standing.ts).

import { randomUUID } from 'node:crypto';
import { REDACTED } from '../../../packages/gbtag/src/index.ts';
import { ERASURE_STEPS } from '../../../services/core/src/repositories/erasureInventory.ts';
import { check, clearHolds, refusalHolds, sameJson, sameSet, type Behind, type Check } from '../checks.ts';
import { asJson, listOf, texts, type Json } from '../contracts.ts';
import { credentialOf } from '../doors.ts';
import { AMOUNT, COPY_QUESTION, ENGLISH, ERASED, NOTES, NOTE_QUESTION, PEOPLE, SPANISH } from '../material.ts';
import { ERASURE_MS, type Own, type Rehearsal, type Step } from '../rehearsal.ts';
import { asks, changedTo, searchedByHost } from './deletions.ts';
import { edgeIdentities, edgeToken, identitiesInClear, identitiesOf, told } from './identities.ts';
import { catalog, dataOf, historyOf, identityOf, jobHolds, leaves, openedFor, pageRead, readerKey, readsNone, recordsOf, struckInAudits, threadInClear, tool, typeOf, unitsOf } from './readings.ts';
import { judged, went } from './replies.ts';
import { keptOut, memoryCalls } from './rights.ts';
import { lastRetired, standing, standsPast, type Standing } from './standing.ts';

/** An erasure followed to its end, as the owner reads it. */
const erased = (r: Rehearsal, erasure: string, what: string): Promise<Json> => r.until(what, async () => {
    const read = r.ok(await r.as(r.owner, ['erasures', 'get', erasure]), what);
    return read.state === 'erased' ? read : null;
}, ERASURE_MS);

const endedWhole = (ended: Json, erasure: string) => ({
    'that erasure, ended': ended.erasureId === erasure && typeof ended.finishedAt === 'string', 'each step done, in its order': sameJson(listOf(ended.steps).map((s) => [s.name, s.done]), ERASURE_STEPS.map((name) => [name, true])), 'no failure left': ended.lastFailure === null,
});

/** The identities an administrator confirms after reading whom a proposal finds: her own forms and those the installation's step found hers, never `another` person's the run knows. */
export const hersAmong = (candidates: readonly Json[], another: readonly string[]): readonly string[] =>
    candidates.filter((c) => c.type === 'PERSON' && ['class', 'step'].includes(String(c.relation)) && !another.includes(String(c.identity))).map((c) => String(c.identity));

/** Where a name stands among the passages of a reply. */
const placesOf = (data: Json): readonly string[] => listOf(data.passages).map((p) => `${String(p.document)} ${String(p.passage)}`);

/** She is gone: the replies before it are held to what stood then, any after it to hold nothing of her; of her page only what its other tags stand for is known, its words to be read anew. What stood behind each of its tags. */
function sheWent(r: Rehearsal, her: string, english: string): readonly Behind[] {
    judged(r);
    r.made.erased.push(...ERASED.writings, identityOf(her));
    struckInAudits(r, her);
    const { pages } = r.made.own[english] as Own;
    const behind = pages.at(-1)?.behind ?? [];
    pages.splice(0, pages.length, { page: 1, passages: [], text: '', behind: behind.filter((b) => b.tag !== her) });
    return behind;
}

export const PERSON_ERASURE: Step = {
    name: "a person's erasure: after it, no answer, record or search holds her",
    async run(r, checks) {
        const english = r.document('en').documentId;
        const [her, petra] = [r.tagOf(ERASED.name), r.tagOf(ENGLISH.people[1] as string)];
        const passagesOf = async (name: string, space = 'alpha') => dataOf(await tool(r, 'writer', 'entity', { tag: name, list: 'passages' }, [space], `${name}'s passages`));
        // The thread's answers went with the German document, where each was shown it: one given anew is what her erasure has to retire.
        await asks(r, 'conversation', 'alpha', ENGLISH.question);
        const [before, people, hers, petras, copied] = [await standing(r, english), (await identitiesOf(r)).rows, await passagesOf(ERASED.name), await passagesOf(petra), await passagesOf(petra, 'beta')];

        const proposal = r.ok(await r.as(r.owner, ['erasures', 'propose', identityOf(her)]), 'her erasure proposed');
        const candidates = listOf(proposal.candidates);
        const another = PEOPLE.filter((name) => name !== ERASED.name).map((name) => identityOf(r.tagOf(name)));
        const own = hersAmong(candidates, another);
        checks.push(check('her erasure is proposed with her own identity, none of it another person\'s', {
            'her identity asked': proposal.identity === identityOf(her), 'no other person in her class': !candidates.some((c) => c.relation === 'class' && another.includes(String(c.identity))), 'the whole of it': proposal.truncated === false,
        }, candidates.map((c) => `${String(c.type)} ${String(c.relation)}`)));
        const confirmed = r.ok(await r.admin(r.owner, ['erasures', 'confirm', identityOf(her), '--generation', String(proposal.generation), '--identities', own.join(','), '--idempotency-key', randomUUID()]), 'her erasure confirmed');
        const erasure = String(confirmed.erasureId);
        const ended = await erased(r, erasure, 'her erasure');
        checks.push(check('her erasure ends, every step done, every identity confirmed gone', {
            ...endedWhole(ended, erasure), 'as many as confirmed': asJson(ended.outcome).identities === own.length, 'each passage that named her rewritten': Number(asJson(asJson(ended.outcome).rewritten).passages) >= placesOf(hers).length,
        }, ended.outcome));
        const inState = (state: string) => r.listed(r.owner, ['erasures', 'list', '--state', state], `the erasures ${state}`);
        const [over, left] = [await inState('erased'), await inState('confirmed,erasing')];
        checks.push(check('her erasure is listed among those that ended, by its id and its instants alone, and none is left unfinished', {
            'hers, as it is read by its id': over.some((one) => sameJson(one, { erasureId: erasure, state: 'erased', confirmedAt: ended.confirmedAt, finishedAt: ended.finishedAt })), 'none unfinished': left.length === 0,
        }, { ended: over.length, unfinished: left.length }));
        const recipients = r.ok(await r.as(r.owner, ['erasures', 'recipients', erasure]), 'whom her names were shown');
        const shown = r.made.releases.filter((x) => x.tags.includes(her)).map(({ destination, day }) => `${destination} ${day}`);
        checks.push(check('whom her name was shown is listed, each destination by its day, as the audits kept the releases of the run', {
            'that erasure\'s': recipients.erasureId === erasure, 'each, no other': sameSet(listOf(recipients.recipients).map((x) => `${String(x.destination)} ${String(x.day)} ${String(x.releases)}`), [...new Set(shown)].map((where) => `${where} ${shown.filter((x) => x === where).length}`)),
        }, recipients.recipients));
        const again = await r.as(r.owner, ['erasures', 'propose', identityOf(her)]);
        checks.push(refusalHolds('asked again, her identity is none the project knows', asJson(again.json), 'identity_not_found'));
        const gone = dataOf(await tool(r, 'writer', 'entity', { tag: her }, ['alpha'], 'her tag, asked again'));
        const was = sheWent(r, her, english);

        const held = (await pageRead(r, english, 'the English page')).behind;
        const struck = (held ?? []).filter((b) => b.tag === REDACTED).map((b) => b.writing);
        const written = (ENGLISH.pages[0] as string).replace(/\s+/g, ' ').split(ERASED.name).length - 1;
        checks.push(check('her name is struck out of the English page wherever it stood, and only what was hers with it: every other word and every other tag as they were', {
            'the page as it was written, but for what is struck': held !== null, 'her name wherever it stood': struck.filter((writing) => writing === ERASED.name).length === written, 'nothing else but the amount her passage holds': struck.every((writing) => writing === ERASED.name || writing.includes(AMOUNT.writing)),
            'every other tag in its place': held?.length === was.length && held.every((b, i) => b.tag === REDACTED || sameJson(b, was[i])),
        }, held?.filter((b) => b.tag === REDACTED)));
        const after = await standing(r, english);
        checks.push(check('the feed says it erased, and the answer shown her words is retired; every other document, record and turn stands as it was, in both Spaces', {
            'the feed says it erased': changedTo('erased', before.feed.get(english), after.feed.get(english)), ...lastRetired(before, after, 'conversation', 'erased'), ...standsPast(before, after, { document: english, because: 'erased' }),
        }, { row: after.feed.get(english), units: before.units.size, pages: before.pages.size }));
        const [petrasAfter, copiedAfter] = [await passagesOf(petra), await passagesOf(petra, 'beta')];
        checks.push(check('her tag stands nowhere, where it stood; the other person stands where she did, in both Spaces', {
            'her passages before': placesOf(hers).length > 0,
            'found no more, nowhere and in no role, no other tag said hers': gone.found === false && sameJson([gone.places_total, listOf(gone.places), gone.roles_total, listOf(gone.roles)], [0, [], 0, []])
                && ['written_as_one_with', 'likely_same_entity', 'shares_one_word'].every((name) => gone[name] === undefined), 'the other\'s as they were': placesOf(petras).length > 0 && sameSet(placesOf(petrasAfter), placesOf(petras)) && listOf(petrasAfter.passages).every((p) => String(p.text).includes(petra)),
            'her copy as it was': placesOf(copied).length > 0 && sameJson(copiedAfter, copied),
        }, { before: placesOf(hers), gone, petra: placesOf(petrasAfter) }));
        const listed = (await identitiesOf(r)).rows;
        const others = people.filter((row) => !own.includes(String(row.identity))).map(told);
        checks.push(check('her identities are listed no more, everyone else\'s still', {
            'hers before': own.every((id) => people.some((row) => row.identity === id)), 'hers no more, every other in its class': others.length > 0 && sameSet(listed.map(told), others),
        }, listed.length));
        await readForHer(r, checks, after);
    },
};

/** Every reading of the customer's that gave her before, asked again at every depth and at every door, masked and in clear: the document that named her still answers each. `now` is what stands since. */
async function readForHer(r: Rehearsal, checks: Check[], now: Standing): Promise<void> {
    const alpha = r.need('alpha');
    const english = r.document('en').documentId;
    const petra = r.tagOf(ENGLISH.people[1] as string);
    const writer = readerKey(r, 'writer');
    const clear = ['--consent', 'clear'];
    const search = async (more: readonly string[], what: string, question: string = ENGLISH.question) => r.ok(await r.key('writer', ['search', '--file', '-', '--spaces', alpha, ...more], { stdin: question }), what);
    const thread = async (cursor: string | null, more: readonly string[] = []) => r.ok(await r.key('writer', ['chat', 'history', r.need('conversation'), '--space', alpha, ...more, ...(cursor === null ? [] : ['--cursor', cursor])]), 'the thread that asked of her');
    // What beta's copy answers too, of the same page: a door that gives more than the Space asked gives that copy first.
    const masked = await search([], 'a search for her', COPY_QUESTION);
    const inClear = await search(clear, 'a search for her, in clear');
    await leaves(r, checks, 'the search for her in clear', { reader: writer, collection: 'search', want: 'rows', rows: listOf(inClear.data).length, writings: openedFor(listOf(inClear.data)), results: 0 });
    const answered = await search(['--want', 'answer', ...clear], 'an answer about her, in clear');
    await leaves(r, checks, 'the answer about her in clear', { reader: writer, collection: 'search', want: 'answer', rows: { atLeast: listOf(answered.data).length }, writings: openedFor(listOf(answered.data)), results: 0 });
    const [read, readClear] = [await r.pages((cursor) => thread(cursor)), await threadInClear(r, checks, 'that thread', writer, (cursor) => thread(cursor, ['--clear']))];
    const onSession = [await r.owned('search', { question: COPY_QUESTION, spaces: [alpha] }), await r.owned('toolEntity', { tag: petra, list: 'passages', spaces: [alpha] })] as const;
    const byHost = await searchedByHost(r, COPY_QUESTION);
    const found = await tool(r, 'writer', 'record-search', { query: ENGLISH.question }, ['alpha'], 'the records found');
    const types = await catalog(r);
    const records = [];
    for (const typeId of texts(now.feed.get(english)?.typeIds).map(String)) {
        const type = String(typeOf(types, typeId)?.name);
        const { rows, whole } = await unitsOf(r, 'alpha', type, { doc: english }, `the English document's records of ${type}`);
        const histories = [];
        for (const row of rows) histories.push(await historyOf(r, 'alpha', recordsOf(row)[0], `the history of a unit of ${type}`));
        records.push({ type, rows, whole, histories });
    }
    const inItsClear = (reply: Json): boolean => clearHolds(reply, 'app_encrypted.v1', [], r.known)['presented in clear, as asked'] === true;
    checks.push(check('what was asked of her in clear is presented so', { 'the search': inItsClear(inClear), 'the answer': inItsClear(answered), 'the thread': readClear.pages.every(inItsClear) }));
    const identities = await identitiesInClear(r, checks);
    // A name whose one document is deleted is listed by its tag alone, no value of it left to read: the German document's.
    const { 'each tag it shows beside what it stands for': _whole, ...named } = clearHolds(identities, 'app_encrypted.v1', [...SPANISH.people, ENGLISH.people[1] as string].map((name) => r.tagOf(name)), r.known);
    checks.push(check('the identities are listed in clear, the other people beside their own tags', named, `${listOf(identities.data).length} listed`));
    const authorization = await edgeToken(r);
    const atEdge = await edgeIdentities(r, authorization);
    const holds = (reply: Json) => listOf(reply.data).some((row) => row.documentId === english);
    checks.push(check('what stood beside her is still found, at every door: the English document in every search, its records by their types, an answer or why none came', {
        'its rows, masked and in clear': holds(masked) && holds(inClear), 'its rows beside an answer': holds(answered) && typeof asJson(answered.answer).text === 'string', 'its rows on a person\'s session': holds(onSession[0]), 'its rows by the hosted MCP': byHost.includes(english),
        'the other person\'s passages on a session': listOf(dataOf(onSession[1]).passages).some((p) => p.document === english), 'its records nearest the question': listOf(dataOf(found).records).some((x) => x.document === english),
        'its records by their types, each with its history': records.length > 0 && records.every((t) => t.whole && t.rows.length > 0 && t.histories.every((h) => h.whole && h.rows.some((row) => row.document === english))),
        'the identities at the edge, as at the core': sameSet(listOf(asJson(atEdge.value).data).map(told), listOf(identities.data).map(told)),
    }, { answer: asJson(answered.answer).text, records: records.map((t) => `${t.rows.length} of ${t.type}`) }));
    const messages = read.items;
    checks.push(check('the thread that asked of her keeps its turns, masked and in clear, as the SDK reads it', {
        'as the SDK reads it': messages.length > 1 && sameJson(messages, now.threads.get('conversation')), 'the same in clear': sameJson(readClear.items.map(({ position, text }) => [position, text]), messages.map(({ position, text }) => [position, text])),
        'read whole': read.whole && readClear.whole,
    }, messages.map((m) => String(m.text).slice(0, 80))));
}

export const ACCOUNT_ERASURE: Step = {
    name: "an account's erasure: what she wrote goes, her rights stay",
    async run(r, checks) {
        const alpha = r.need('alpha');
        const note = r.wrote('alpha', r.ok(await r.as(r.member, ['memories', 'ingest', '--file', r.text('member.txt', NOTES.member), '--publish', '--space', alpha]), "the member's note"), { app: null, person: 'member' }, NOTES.member);
        const { documentId } = note;
        const job = r.ok(await r.as(r.member, ['jobs', 'get', note.jobId, '--wait']), "the note's job");
        checks.push(check("the member's note has its first stage", jobHolds(job, note), job));
        const conversation = String(r.ok(await r.as(r.member, ['chat', 'new', '--space', alpha]), "the member's conversation").conversationId);
        const turn = r.ok(await r.as(r.member, ['chat', 'send', conversation, '--file', '-', '--want', 'rows', '--space', alpha], { stdin: NOTE_QUESTION }), "the member's turn");
        const hers = () => r.as(r.member, ['chat', 'history', conversation, '--space', alpha]);
        const readNote = () => pageRead(r, documentId, "the member's note");
        const asked = r.ok(await r.as(r.member, ['requests', 'erasure', '--account']), "her account's erasure, asked");
        const request = String(asked.requestId);
        const open = () => r.listed(r.owner, ['requests', 'list'], 'the open requests');
        const [before, thread, text, listed] = [await standing(r, documentId), r.ok(await hers(), 'her thread'), await readNote(), await open()];
        const confirmed = r.ok(await r.admin(r.owner, ['erasures', 'confirm', '--account', r.member.subject, '--idempotency-key', randomUUID()]), 'her account erased');
        const ended = await erased(r, String(confirmed.erasureId), "her account's erasure");
        went(r, documentId);
        // What an erased account wrote is no one's from then on: the row that says it deleted tells her the day, as it tells anyone.
        (r.made.own[documentId] as Own).person = null;
        checks.push(check("her account's erasure ends, every step done, the one document she wrote counted", { ...endedWhole(ended, String(confirmed.erasureId)), 'her one document': asJson(ended.outcome).accountDocuments === 1 }, ended.outcome));
        const [after, gone, left, found] = [await standing(r, documentId), await hers(), await readNote(), listOf((await r.owned('search', { question: NOTE_QUESTION, spaces: [alpha] })).data)];
        checks.push(check('what she wrote is gone: her thread, and her note, deleted in the feed, read and found no more', {
            'her thread before': listOf(thread.data).length === 1, 'her thread no more': asJson(gone.json).code === 'conversation_not_found', 'her note before, as she wrote it': text.behind !== null, 'her note no more': readsNone(left.data),
            'found before': listOf(turn.data).some((row) => row.documentId === documentId), 'found no more, others there': found.length > 0 && found.every((row) => row.documentId !== documentId), 'its records no more': after.its.length === 0,
            'deleted in the feed': changedTo('deleted', before.feed.get(documentId), after.feed.get(documentId)),
        }, { thread: asJson(gone.json).code, note: left.data.error, row: after.feed.get(documentId) }));
        // Her note came after every turn of the writer's threads: no answer of theirs was shown it, and none goes with it.
        checks.push(check('every other document, record and turn, whoever wrote it, stands as it was', standsPast(before, after, { document: documentId, because: 'deleted' }, []), { units: before.units.size, pages: before.pages.size }));
        const kept = (await open()).find((x) => x.requestId === request);
        const closed = r.ok(await r.admin(r.owner, ['requests', 'close', request, '--outcome', 'done']), 'her request closed');
        checks.push(check('her request stood for the administrators, hers before and no one\'s after, and is closed', {
            'asked, of her account': asked.kind === 'account' && asked.state === 'open', 'hers before': asJson(listed.find((x) => x.requestId === request)?.askedBy).id === r.member.subject, 'no one\'s after': kept?.kind === 'account' && asJson(kept.askedBy).id === null,
            closed: closed.requestId === request && closed.state === 'done', 'none open': (await open()).length === 0,
        }, { before: listed.length, after: kept }));
        const members = async () => (await r.listed(r.owner, ['members', 'list', '--space', alpha], 'the members')).map((m) => m.subject);
        const still = await members();
        const reading = await r.as(r.member, ['changes', '--spaces', alpha]);
        const removal = r.ok(await r.admin(r.owner, ['members', 'remove', r.member.subject, '--space', alpha]), 'the member removed');
        const [none, refused] = [await members(), await r.as(r.member, ['changes', '--spaces', alpha])];
        checks.push(check('her rights stay until the owner takes them back: a member who reads, then none, refused', {
            'still a member': sameSet(still, [r.member.subject]), 'who reads': listOf(asJson(reading.json).items).length > 0, removed: removal.removed === true, 'a member no more': none.length === 0, 'refused then': asJson(refused.json).code === 'not_a_member',
        }, { still: still.length, then: none.length, code: asJson(refused.json).code }));
        await keptOut(r, checks, 'a member removed is refused every operation', [['of the memory, in the Space she was of', await credentialOf(r.sessionFile(r.member)), memoryCalls(r), 'not_a_member']]);
    },
};
