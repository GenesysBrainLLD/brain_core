// The journey's seventh step: the clear, only where it is asked and allowed. Each reading is held twice: its reply -- every tag beside what
// the run wrote there, or every tag with why it stays one -- and the audit line it leaves, or that it leaves none: the first thing asked in
// clear leaves the first line, so that none of what was read masked before it, here or in a step before, left one. Each page of a thread is
// a reading of its own, and so is each time a question is asked: its line is read before the next is asked.

import { parseTags } from '../../../packages/gbtag/src/index.ts';
import { check, clearHolds, holdsWriting, isOwn, oneLine, pairsOf, restored, sameJson, withheldHolds, type Check, type Conditions } from '../checks.ts';
import { asJson, listOf, type Json } from '../contracts.ts';
import { AMOUNT, ENGLISH, ERASED, GERMAN, SPANISH, type RehearsalDocument } from '../material.ts';
import type { Rehearsal, Step } from '../rehearsal.ts';
import { askedAgain, askedOf, restsHolds } from './answers.ts';
import { LANGUAGES } from './documents.ts';
import { auditHolds, audited, dataOf, leaves, linesOf, ofEvery, openedFor, readerHost, readerKey, threadInClear, tool, type Audited, type Reader } from './readings.ts';

const SEALED = 'app_encrypted.v1';
const AT_EDGE = 'tls_clear';

/** The tags of a row's text, in the order they first stand, each saying that its value is another's to read. */
const notHeld = ({ text }: Json) => [...new Set(parseTags(String(text)).map((t) => String(text).slice(t.start, t.end)))].map((tag) => ({ tag, reason: 'not_held' }));

/** Whether the search found the document that answers the run's question, and each row of the run's documents reads, its values in their places, as its page was written. */
function rowsHold(r: Rehearsal, reply: Json): Conditions {
    const rows = listOf(reply.data);
    const own = rows.flatMap((row) => LANGUAGES.filter(([language]) => r.document(language).documentId === row.documentId).map(([, document]) => [row, document] as const));
    return {
        'the document that answers it found': rows.some((row) => row.documentId === r.document('en').documentId),
        'each row, its values in their places, the words of its page': own.every(([row, document]) => oneLine(document.pages[0] as string).includes(oneLine(restored(row.text, row.values)))),
    };
}

export const CLEAR: Step = {
    name: 'the clear, only where it is asked and allowed, with its audit line',
    async run(r, checks) {
        const alpha = r.need('alpha');
        const her = r.tagOf(ERASED.name);
        const writer = readerKey(r, 'writer');
        const search = async (key: string, more: readonly string[], what: string) => r.ok(await r.key(key, ['search', '--file', '-', '--spaces', alpha, ...more], { stdin: ENGLISH.question }), what);
        const plain = await search('writer', [], "the writer's search, the clear not asked");
        checks.push(check("the writer's search that does not ask the clear gives her by her tag", { 'her there by her tag': listOf(plain.data).some((row) => String(row.text).includes(her)) }, `${listOf(plain.data).length} rows`));

        const given = await search('writer', ['--consent', 'clear'], "the writer's search in clear");
        checks.push(check("the writer's key, which may read alpha in clear, asks it and reads each tag's value", { ...clearHolds(given, SEALED, [her], r.known), ...rowsHold(r, given) }, `${listOf(given.data).length} rows`));
        await leaves(r, checks, "the writer's search in clear, the first thing the run asked so,", { reader: writer, collection: 'search', want: 'rows', rows: listOf(given.data).length, writings: openedFor(listOf(given.data)), results: 0 });

        const withheld = await search('reader', ['--consent', 'clear'], "the reader's search in clear");
        checks.push(check("the reader's key, its clear forbidden on what it reads, asks it and reads tags alone, each saying why", {
            ...withheldHolds(withheld, { requested: SEALED, effective: SEALED }, [her]), 'each tag of a row with its reason': listOf(withheld.data).every((row) => sameJson(row.values, notHeld(row))),
        }, listOf(withheld.data).map((row) => row.values)));
        await leaves(r, checks, "the reader's search in clear, which opened no write,", { reader: readerKey(r, 'reader'), collection: 'search', want: 'rows', rows: listOf(withheld.data).length, writings: 0, results: 0 });

        await throughTheHost(r, checks);

        let left: Audited = { served: [], released: [], kept: null, at: 0 };
        const marked = await askedAgain(async () => {
            const reply = await search('writer', ['--want', 'answer', '--consent', 'clear', '--clear', ERASED.name], 'a search with her name marked');
            left = await audited(r);
            return reply;
        });
        const answer = asJson(marked.answer);
        // The model shown her name may come to no whole answer: the agent then reads on, shown no name, and its answer gives her by her tag.
        const readOn = answer.marksUnused === 1 && answer.reasoned === true;
        const rests = await restsHolds(r, marked, askedOf('en', ENGLISH));
        checks.push(check('a name marked is shown a model: its answer names her in clear, or the agent that reads on from it names her by her tag', {
            ...clearHolds(marked, SEALED, [her], r.known), ...rowsHold(r, marked), 'no mark unused, but where the agent read on': answer.marksUnused === 0 || readOn,
            'her name in its words, or her tag beside it where the agent read on': readOn ? String(answer.text).includes(her) && pairsOf(answer.values).some((pair) => pair.tag === her && isOwn(pair, r.known))
                : ERASED.writings.some((writing) => holdsWriting(String(answer.text), writing)),
        }, answer.text));
        checks.push(check('...and rests on the words of the document that states it', rests.conditions, rests.seen));
        const due = { reader: writer, collection: 'search', want: 'answer', rows: { atLeast: listOf(marked.data).length }, writings: openedFor(listOf(marked.data)), results: 0, released: her } as const;
        const lines = left.served.length === 0 ? [[]] : left.served.map((line) => [line]);
        const { 'one audit line, no other': _one, ...each } = ofEvery(lines.map((served) => auditHolds({ ...left, served }, due, r.project)));
        checks.push(check('the search with her name marked leaves the audit line of what the model shown it read, and that of the agent where it read on', {
            'as many lines as readings, no other': left.served.length === (readOn ? 2 : 1), ...each,
        }, linesOf(left)));

        const plan = { steps: [{ op: 'sum', values: [r.need('amountTag'), String(AMOUNT.added)] }] };
        const computed = await tool(r, 'writer', 'private', plan, ['alpha'], 'a sum over the masked amount', ['--consent', 'clear']);
        const { steps, values } = dataOf(computed);
        const [[step], [value]] = [listOf(steps), listOf(values)];
        const result = asJson(value?.result);
        const sum = AMOUNT.value + AMOUNT.added;
        checks.push(check("the private tool adds to the amount over its tag: the sum, in the amount's unit, beside the very handle its step gave", {
            'one step, of both values': listOf(steps).length === 1 && step?.kind === 'number' && step.of === 2, 'one value, of that handle': listOf(values).length === 1 && value?.tag === step?.result,
            'the sum': result.value === sum && result.unit === AMOUNT.unit, 'as it is written': value?.value === `${sum} ${AMOUNT.unit}`, 'both read': result.unread === 0 && result.all === 2,
        }, { steps, values }));
        await leaves(r, checks, 'the sum', { reader: writer, collection: 'tools', want: 'private', rows: 0, writings: 1, results: 1 });

        await threadRead(r, checks, "the CLI's thread", writer, ENGLISH, async (clear, cursor) => r.ok(await r.key('writer',
            ['chat', 'history', r.need('conversation'), ...(clear ? ['--clear'] : []), ...(cursor === null ? [] : ['--cursor', cursor]), '--space', alpha]), "the CLI's thread"));
        await threadRead(r, checks, "the Python SDK's thread", writer, SPANISH, async (clear, cursor) => r.value(await r.python.call(r.keyFile('writer'), clear ? 'readHistory' : 'readMaskedHistory', {
            project_id: r.project, space_id: alpha, conversation_id: r.need('pyConversation'), ...(clear ? { consent: { mode: 'clear' } } : {}), ...(cursor === null ? {} : { cursor }),
        }), "the Python SDK's thread"));
    },
};

/** The hosted MCP, for the owner: its host not approved yet, masked and saying why; approved by her, in clear. */
async function throughTheHost(r: Rehearsal, checks: Check[]): Promise<void> {
    const ask = async (what: string) => r.value(await r.hosted.tool('genesysbrain_search', { projectId: r.project, question: GERMAN.question, spaces: [r.need('alpha')], consent: { mode: 'clear' } }), what);
    const ilse = r.tagOf(GERMAN.answer);
    const unverified = await ask('the hosted MCP in clear, its host not approved');
    checks.push(check('the hosted MCP, its host not yet approved, asks the clear and reads it masked, the reply saying why', withheldHolds(unverified, { requested: AT_EDGE, effective: 'masked', degradedReason: 'HOST_UNVERIFIED' }, [ilse]),
        JSON.stringify(unverified.presentation).slice(0, 160)));
    await leaves(r, checks, 'the hosted MCP, its host not yet approved,', null);
    const app = r.ok(await r.as(r.owner, ['apps', 'get', r.need('app_host')]), 'the host app');
    const approved = r.ok(await r.admin(r.owner, ['apps', 'update', r.need('app_host'), '--if-match', String(app.revision), '--approval', 'approved']), "the host's approval");
    const given = await ask('the hosted MCP in clear, its host approved');
    const rows = listOf(given.data);
    checks.push(check('the hosted MCP, its host approved by the owner, reads each tag\'s value', {
        'the host approved, the rest of it as it was': sameJson(approved, { ...app, approval: 'approved', revision: approved.revision }), ...clearHolds(given, AT_EDGE, [ilse], r.known), 'the document that answers it found': rows.some((row) => row.documentId === r.document('de').documentId),
    }, `${rows.length} rows`));
    await leaves(r, checks, 'the hosted MCP, its host approved,', { reader: readerHost(r.owner.subject), collection: 'search', want: 'rows', rows: rows.length, writings: openedFor(rows), results: 0 });
}

/** What a rendering put beside the tags of a reply, taken away. */
const withoutValues = (reply: unknown): unknown => JSON.parse(JSON.stringify(reply, (name, held: unknown) => (name === 'values' ? undefined : held)));

/**
 * A thread of the question `asked` answers, read masked and then in clear, every page of it: the same one, each tag of the run's beside its
 * value, its first turn the very words it was sent as; each page presented in clear and leaving its line, one of no name opening no write.
 */
async function threadRead(r: Rehearsal, checks: Check[], what: string, reader: Reader, asked: RehearsalDocument, read: (clear: boolean, cursor: string | null) => Promise<Json>): Promise<void> {
    const masked = await r.pages((cursor) => read(false, cursor));
    const { pages, items: messages, whole } = await threadInClear(r, checks, what, reader, (cursor) => read(true, cursor));
    checks.push(check(`${what} reads again in clear: its turn the words it was sent as, its answer naming whom it asked for`, {
        ...ofEvery(pages.map((page) => clearHolds({ ...page, data: messages }, SEALED, [r.tagOf(asked.answer)], r.known))),
        'as it reads masked, but for its values': whole && masked.whole && sameJson(withoutValues(messages), masked.items),
        'the turn as it was sent': oneLine(restored(messages[0]?.text, messages[0]?.values)) === asked.question, 'whom it asked for in its answer': holdsWriting(restored(messages[1]?.text, [messages[1]?.values, messages[1]?.answer]), asked.answer),
    }, messages.map((m) => String(m.text).slice(0, 120))));
}
