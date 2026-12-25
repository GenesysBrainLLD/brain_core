// The faults of the journey's eighth and ninth steps: a type that is not as its owner declared it, a delivery another than was written, one
// asked again that is written twice, one written again that reads as before, a close that is no one's or of another item, a name copied as
// another's; and a feed that gives more or less than was written since its cursor.

import type { Fault, Faults, Table } from '../fault.ts';
import { AFTER_IT_WENT, AS_ITS_PAGE, BY_ITS_WRITER, CLEAR, ELSEWHERE, NOT_THE_RUNS, OF_THE_RUN, WHOLE, audited, inClear, job, oneMore, refusal, standing, stranger, type Conditions } from './shared.ts';

const [PAGE, NO_ONES] = ['/data/passages/0/text', '[PERSON_00000000000000aa]'];
const NAMED = { also: [`${WHOLE} › ${CLEAR}`], because: 'no reply names her where the clear was not asked' };
/** A delivery more among those read; and one another than was written, in its pallets, in who receives it, or with her named in clear. */
const another = (past: number, shipment: string) => oneMore('/data/rows', past, '/unit/shipment', shipment);
const otherwise = (call: string, row: number): readonly Fault[] => {
    const front = `/data/rows/${row}/front`;
    return [{ call, set: { [`${front}/pallets/0/value`]: '13' } }, { call, set: { [`${front}/receiver/0/value`]: NO_ONES } }, { call, set: { [`${front}/receiver/0/value`]: 'Petra Lindqvist' }, ...NAMED }];
};
/** The same of a text that says a delivery. */
const saidOtherwise = (call: string, at: string, pallets: number): readonly Fault[] =>
    [{ call, words: { [at]: [`pallets: ${pallets}`, 'pallets: 13'] } }, { call, words: { [at]: ['$Petra Lindqvist', NO_ONES] } }, { call, words: { [at]: ['$Petra Lindqvist', 'Petra Lindqvist'] }, ...NAMED }];
/** The same of a page. One read in its words but for her tag is kept as its document's, of which no passage read after it is then a part. */
const pageOtherwise = (call: string, pallets: number): readonly Fault[] => {
    const [words, ...kept] = saidOtherwise(call, PAGE, pallets) as [Fault, ...Fault[]];
    return [words, ...kept.map((fault) => ({ ...fault, also: [...(fault.also ?? []), AS_ITS_PAGE], because: 'the page is kept as it was read' }))];
};

/** A document of the run's told, to the key that wrote it, in a state it was never in. */
const CHANGED = { documentId: '$en', spaceId: '$alpha', version: 1, stage: 3, change: 'erased', changes: 99, writer: '$app_writer', source: 'document', written: '2026-12-21T09:00:00.000000Z', typeIds: [], replaces: null };

const [DECLARED, FEED, GRANT, GRANTS] = ['cli gb types declare', 'cli gb changes#3', 'cli gb closing-grants create', 'cli gb closing-grants list'];
const [BEFORE, OPEN, ALL, WITHOUT_IT, LATER] = [1, 2, 3, 4, 5].map((nth) => `cli gb tools records#${nth}`) as [string, string, string, string, string];
const [SECOND, AGAIN, ANEW, CLOSE] = [3, 4, 5, 6].map((nth) => `cli gb memories ingest#${nth}`) as [string, string, string, string];
const [HISTORY, COPIED] = ['cli gb tools unit-history', 'cli gb tools entity'];
const IN_FEED = 'both typed writes stand in the feed, by the app that wrote them, of their type alone';
const [RESERVED, UNREADABLE] = ['a memory id of the form the installation keeps for its own', 'a tag its writer reads in clear nowhere, copied into gamma'];
const [IN_CATALOG, SHUT] = ['the same in the catalog', 'the owner closes the type through the CLI: closed in the catalog, its contract as it was'];
const [KEPT, FOUND] = ['its history keeps both: the open one earlier, closed by the close, the closed one in front', 'a search that finds the first delivery as it was says what took its place'];
const ofDeclared = { also: [IN_CATALOG, `${SHUT} › closed, as answered`, `${SHUT} › closed in the catalog, nothing else changed`], because: 'the catalog, and what closes the type, are held to what the declaration answered' };
const ofGranted = { also: ['the one listed'], because: 'the list is held to what its making answered' };

const [IN_ITS_PLACE, AS_ITS_READER] = [`${WHOLE} › displaced by what took its place alone`, `${WHOLE} › each row said its reader's own where it is, and the instant it was written to its writer alone`];
/** Who says the first delivery closed, in its unit's row. */
const SAID_BY = '/data/rows/0/front/status/0/said_by';

/** The first delivery, the refused one's next step, said to be one written before. */
const TAKEN = `${RESERVED}: its next step, a memory id of the other form: the write is taken`;
/** Her passages read otherwise: another text, a tag no one's in her place, her tag over more than her name. */
const misread = (call: string): readonly Fault[] => ([['was asked', 'was told'], ['$Petra Lindqvist', NO_ONES], [' was asked to report', '']] as const).map((words) => ({ call, words: { [PAGE]: words } }));
const foundOtherwise = (call: string): readonly Fault[] => [stranger(call, '/data/passages', 1, 'document'), { call, set: { '/data/tag': NO_ONES } }];
const retaken = (other: string): Fault => ({ call: 'cli gb memories ingest#2', set: { '/repeated': true }, also: [other], because: 'the two read one answer' });

const readOn = (what: string): string => `read on from the cursor, the feed gives ${what} alone, to the CLI and to the local MCP`;
/** A document written since a cursor: the feed waited for, its row there at `at`, and what each client reads on from the cursor; what `more` says of the row, each condition by a member of it another's. */
type Told = { readonly what: string; readonly waited: string; readonly at: number; readonly onward: string; readonly byLocal: string; readonly more: Readonly<Record<string, Readonly<Record<string, unknown>>>> };
const told = ({ what, waited, at, onward, byLocal, more }: Told): Faults => {
    const bothSay = (...others: readonly string[]) => ({ also: ['the same to both', 'as the feed from the start has it', ...others], because: 'the local MCP, and the feed from the start, say it as it is' });
    return { [readOn(what)]: {
        'that one, no other': [{ ...stranger(onward, '/items', 1, 'documentId'), also: ['the same to both', OF_THE_RUN], because: 'the run wrote no such document, and the local MCP tells none' },
            { call: onward, set: { '/items/-': CHANGED }, also: ['the same to both'], because: 'the local MCP tells none' }],
        'a document once a page': [onward, byLocal].map((call) => ({ call, set: { '/items/-': '$/items/0' } })),
        'from the cursor, nothing lost': [{ call: onward, set: { '/truncated': true } }, { call: onward, set: { '/fromStart': true } }, { call: byLocal, set: { '/narrowed': true } }], 'the same to both': { call: byLocal, set: { '/items/0/typeIds/-': '$type' } },
        'as the feed from the start has it': { call: waited, set: { [`/items/${at}/writer`]: '$app_reader' } }, 'its last change a stage': { call: onward, set: { '/items/0/change': 'version' }, ...bothSay() },
        'in its Space': { call: onward, set: { '/items/0/spaceId': '$kept' }, ...bothSay(OF_THE_RUN) },
        'at its third stage': { call: onward, set: { '/items/0/stage': 2 }, ...bothSay() }, 'not deleted': { call: onward, set: { '/items/0/change': 'deleted' }, ...bothSay('its last change a stage') },
        'at the version written': { call: onward, set: { '/items/0/version': 7 }, ...bothSay(BY_ITS_WRITER) },
        ...Object.fromEntries(Object.entries(more).map(([name, other]) => [name, { call: onward, set: Object.fromEntries(Object.entries(other).map(([member, value]) => [`/items/0${member}`, value])), ...bothSay() }])),
    } };
};
const REWRITTEN = { what: "the second delivery's second version", waited: 'cli gb changes#8', at: 6, onward: 'cli gb changes#9', byLocal: 'local_mcp genesysbrain_changes' } as const;
const [REPEATED, READ_ANEW] = ['the second delivery asked again under its Idempotency-Key is the write it was, and no more', 'a memory written again under its id is a version more of its document, read in its new words alone'];
/** What falls with a write that says the version the document has already: it is taken for a part of that one, in its words. */
const [OF_ITS_WORDS, HELD_TO] = [[`${READ_ANEW} › in its new words, who receives it by her tag`, AS_ITS_PAGE], 'the write is held, wherever it is read, to the version it said, and that version to the words it was first written in'] as const;

const HANDED_ON: Faults = {
    "the owner declares the agents' type through the CLI, and the catalog holds it as she declared it, open": {
        'its contract, whole': { call: DECLARED, set: { '/fields/2/required': false }, ...ofDeclared },
        'its first version, open, hers': [
            ...[{ '/origin': 'standard' }, { '/version': 2 }, { '/creator': 'model' }].map((set) => ({ call: DECLARED, set, ...ofDeclared })), { call: DECLARED, set: { '/state': 'closed' }, also: [IN_CATALOG], because: 'the catalog has it open' },
        ],
        [IN_CATALOG]: { call: 'cli gb types list', set: { '/data/2/fields/2/required': false } },
    },
    [RESERVED]: refusal('cli gb memories ingest'), [TAKEN]: { 'taken, no repeat': retaken('the first delivery has its first stage › the version due, no repeat') },
    'the first delivery has its first stage': { 'the version due, no repeat': retaken(`${TAKEN} › taken, no repeat`), ...job('cli gb jobs get') },
    'the second delivery has its first stage': { 'the version due, no repeat': [{ call: SECOND, set: { '/repeated': true } }, {
        call: SECOND, set: { '/version': 2 }, also: ['of the document it wrote, at its version', `${IN_FEED} › the second at the version written`, `${REPEATED} › its document, version and job`, BY_ITS_WRITER, ...OF_ITS_WORDS],
        because: HELD_TO,
    }], ...job('cli gb jobs get#2') },
    'the close has its first stage': { 'the version due, no repeat': { call: CLOSE, set: { '/repeated': true } }, ...job('cli gb jobs get#4') },
    [IN_FEED]: Object.assign({}, ...['the first', 'the second'].map((which, i) => ({
        ...standing(FEED, `/items/${5 + i}`, `${which} `), [`${which} of its type`]: { call: FEED, set: { [`/items/${5 + i}/typeIds`]: [] } }, [`${which} by its app`]: { call: FEED, set: { [`/items/${5 + i}/writer`]: '$app_closer' } },
    })), {
        'the second at its third stage': { call: FEED, onward: true, set: { '/items/6/stage': 2 }, also: [`${readOn(REWRITTEN.what)} › as the feed from the start has it`], because: 'every poll says it from then on' },
    }),
    'each typed write reads back as it was written, who receives it by her tag': { 'the first': pageOtherwise('cli gb tools read', 12), 'the second': saidOtherwise('cli gb tools read#2', PAGE, 9) },
    [REPEATED]: {
        'a repeat': { call: AGAIN, set: { '/repeated': false } }, 'its document, version and job': [{ call: AGAIN, set: { '/documentId': '$none' }, ...NOT_THE_RUNS }, { call: AGAIN, set: { '/version': 2 } }, { call: AGAIN, set: { '/jobId': '$none' } }],
        'nothing new in the feed': { call: 'cli gb changes#5', set: { '/items/-': CHANGED } },
    },
    "the second delivery's second version has its first stage": { 'the version due, no repeat': [{ call: ANEW, set: { '/repeated': true } }, {
        call: ANEW, set: { '/version': 1 }, also: ['of the document it wrote, at its version', `${readOn(REWRITTEN.what)} › at the version written`, `${READ_ANEW} › read at that version`, BY_ITS_WRITER, ...OF_ITS_WORDS],
        because: HELD_TO,
    }], ...job('cli gb jobs get#3') },
    ...told({ ...REWRITTEN, more: { 'its own writer still': { '/writer': '$app_reader' }, 'another event than before': { '/changes': 3 } } }),
    [READ_ANEW]: {
        'of the same document': { call: ANEW, set: { '/documentId': '$none' }, ...NOT_THE_RUNS }, 'read at that version': { call: 'cli gb tools read#3', set: { '/data/version': 1 }, also: [BY_ITS_WRITER], because: 'the reply says its writing' },
        'in its new words, who receives it by her tag': [{ call: 'cli gb tools read#3', words: { [PAGE]: ['pallets: 7', 'pallets: 9'] } }, ...pageOtherwise('cli gb tools read#3', 7)],
    },
    'before the handoff the open deliveries, read whole, are the two, each as it was written': {
        'read whole': { call: BEFORE, set: { '/data/complete': false } }, 'the two, no other': { call: BEFORE, set: another(2, 'SHP-0009') },
        'the first as written': otherwise(BEFORE, 0), 'the second as written last': otherwise(BEFORE, 1),
    },
    'a closing grant, the one there is, names both agents over the type': {
        'the one listed': { call: GRANTS, set: { '/data/-': '$/data/0' } }, 'both agents': { call: GRANT, set: { '/writers/1': '$app_reader' }, ...ofGranted },
        'over the type alone': [{ '/spaceId': '$alpha' }, { '/typeId': '$none' }].map((set) => ({ call: GRANT, set, ...ofGranted })),
        'given by the owner': { call: GRANT, set: { '/grantedBy': '$member' }, ...ofGranted },
    },
    'the close binds to the item it names, a document of its own': { bound: { call: CLOSE, set: { '/replacement': 'unbound' } }, 'another document': {
        call: CLOSE, again: 2, because: "it is then the first delivery's own write, which closes nothing",
        also: ['bound', 'in its place in the feed', ...['each as it was written', 'the open one closed by the close, its day', 'the close in front'].map((x) => `${KEPT} › ${x}`), `${FOUND} › the close, by the closer, from its day`, OF_THE_RUN, IN_ITS_PLACE, AS_ITS_READER],
    }, 'in its place in the feed': { call: 'cli gb changes#12', set: { '/items/7/replaces': null } } },
    'the handoff holds: the open deliveries, read whole, are the second alone; the first is closed, by the other agent': {
        'read whole': [OPEN, ALL].map((call) => ({ call, set: { '/data/complete': false } })), 'the second alone open': { call: OPEN, set: another(1, 'SHP-0001') }, 'both among all': { call: ALL, set: another(2, 'SHP-0009') },
        'the first closed': [{ call: ALL, set: { '/data/rows/0/front/status/0/value': 'open' } }, ...otherwise(ALL, 0)],
        'said by the closer': [{ call: ALL, set: { [`${SAID_BY}/0/app`]: '$app_writer' }, also: [BY_ITS_WRITER], because: 'the statement names its document' }, { call: ALL, set: { [`${SAID_BY}/1`]: `$${SAID_BY}/0` } }],
        'the second as it was': otherwise(ALL, 1),
    },
    [KEPT]: {
        'the two, no other': stranger(HISTORY, '/data/rows', 2, 'document'),
        'of the first delivery, whole': [{ '/data/complete': false }, { '/data/unit/shipment': 'SHP-0002' }].map((set) => ({ call: HISTORY, set })),
        'each of alpha': { call: HISTORY, set: { '/data/rows/0/id/0': '$kept' }, ...ELSEWHERE }, 'each as it was written': [0, 1].flatMap((row) => saidOtherwise(HISTORY, `/data/rows/${row}/statement`, 12)),
        'the open one closed by the close, its day': [
            { call: HISTORY, set: { '/data/rows/1/closed_by/document': '$none' }, ...NOT_THE_RUNS }, { call: HISTORY, set: { '/data/rows/1/closed_by/day': '$later' } }, { call: HISTORY, set: { '/data/rows/1/standing': 'front' } },
        ],
        'the close in front': { call: HISTORY, set: { '/data/rows/0/standing': 'earlier' } }, 'the open one behind the unit': [{ '/data/rows/0/earlier/count': 2 }, { '/data/rows/0/earlier/newest': [] }].map((set) => ({ call: ALL, set })),
    },
    [FOUND]: {
        'the close, by the closer, from its day': [
            { call: 'cli gb search', set: { '/data/0/displaced/by': '$none' }, also: [IN_ITS_PLACE], because: 'no other document took its place' },
            ...[{ '/data/0/displaced/writer': '$app_writer' }, { '/data/0/displaced/day': '$later' }].map((set) => ({ call: 'cli gb search', set })),
        ],
        'what it says now': [{ call: 'cli gb search', words: { '/data/0/displaced/now': ['closed', 'open'] } }, ...saidOtherwise('cli gb search', '/data/0/displaced/now', 12)],
    },
    'the grant taken back, the close holds no more by it: the first delivery shows both values, undecided, the second as it was': {
        'no grant listed': { call: `${GRANTS}#2`, again: 1 }, 'both values': [{ call: WITHOUT_IT, set: { '/data/rows/0/undecided': [] } }, { call: WITHOUT_IT, set: { '/data/rows/0/undecided/-': 'due' } }, { call: WITHOUT_IT, gone: ['/data/rows/0/front/status/0'] }],
        'its other values as they were': otherwise(WITHOUT_IT, 0), 'the second as it was': otherwise(WITHOUT_IT, 1),
    },
    'the copy read in clear leaves its audit line, one': audited('audits rows', 8, { rows: 1, writings: 2, results: 0 }),
    "a person's tag copied into beta is hers there too: found by her name, behind a tag masked, the words with her name in clear": {
        ...standing('cli gb changes#16', '/items/0'), 'found by her name, alone': foundOtherwise(COPIED), 'her tag in its place, masked': misread(COPIED),
        'her name in its place, in clear': { call: 'cli gb search#2', set: { '/data/0/values/0': { tag: '$Petra Lindqvist', reason: 'not_held' } } },
    },
    [UNREADABLE]: refusal('cli gb memories ingest#8'),
    [`${UNREADABLE}: its next step, the value itself in its place: the note is written, hers`]: {
        'nothing written by the refused one': { call: 'cli gb changes#17', set: { '/items/-': { ...CHANGED, documentId: '$gammaNote', spaceId: '$gamma', writer: '$app_reader' } } }, ...job('cli gb jobs get#5'), 'the note found by her name, alone': foundOtherwise(`${COPIED}#2`), 'its words, her tag in her place': misread(`${COPIED}#2`),
    },
    [SHUT]: {
        'closed, as answered': [{ '/state': 'open' }, { '/typeId': '$none' }, { '/fields/2/required': false }].map((set) => ({ call: 'cli gb types state', set })), 'closed in the catalog, nothing else changed': { call: 'cli gb types list#2', set: { '/data/2/state': 'open' } },
    },
    'a typed write of the closed type': refusal('cli gb memories ingest#10'),
    'it wrote nothing: the deliveries are the two': { 'read whole': { call: LATER, set: { '/data/complete': false } }, 'the two, no other': { call: LATER, set: another(2, 'SHP-0003') } },
    [WHOLE]: { ...inClear(HISTORY, '/data/note'), [AS_ITS_PAGE.slice(WHOLE.length + 3)]: { call: 'cli gb search', words: { '/data/2/text': ['pallets: 7', 'pallets: 9'] } } },
};

const asWritten = (what: string): string => `${what} is written, its job ended well, and reads back as it was written`;

/** A note written through an MCP server: its write, its job and its page, and what the feed tells of it. */
type Note = Omit<Told, 'more'> & { readonly write: string; readonly ended: string; readonly page: string };
const noteOf = ({ write, ended, page, ...of }: Note): Faults => {
    const { what } = of;
    return {
        ...told({ ...of, more: { 'by its writer': { '/writer': '$app_reader' } } }),
        [asWritten(what)]: {
            ...job(ended), 'its words': { call: page, gone: ['/data/passages/0'] },
            'its first version': {
                call: write, set: { '/version': 2 }, also: ['of the document it wrote, at its version', `${readOn(what)} › at the version written`, BY_ITS_WRITER],
                because: 'the note is held, wherever it is read, to the version its write said',
            },
        },
    };
};

const [START, STILL, TYPES, SEARCH, PRIVATE] = ['cli gb changes', 'cli gb changes#6', 'local_mcp genesysbrain_types', 'local_mcp genesysbrain_record_search', 'local_mcp genesysbrain_private'];
/** A tool of the local MCP's and the CLI's command of the same operation: its own answer wrong, then the CLI's. */
const alike = (tool: string, mine: ReadonlyArray<Readonly<Record<string, unknown>>>, its: string, theirs: Readonly<Record<string, unknown>>): Conditions => ({
    'what was asked': mine.map((set) => ({ call: `local_mcp genesysbrain_${tool}`, set, also: ['as the CLI gives it'], because: 'the CLI gives it as it is' })), 'as the CLI gives it': { call: its, set: theirs },
});

const FOLLOWED: Faults = {
    'the feed from the start holds each document the run wrote in alpha, and no other': {
        'from the start': { call: START, set: { '/fromStart': false } }, 'each of them, no other': stranger(START, '/items', 8, 'documentId'), 'a document once a page': { call: START, set: { '/items/-': '$/items/0' } },
        'each of alpha': { call: START, set: { '/items/0/spaceId': '$kept' }, ...NOT_THE_RUNS }, 'the forgotten fact alone deleted': { call: START, set: { '/items/4/change': 'stage' }, ...AFTER_IT_WENT },
    },
    'a job asked for its state alone gives that, with its id': {
        'the two, no more': { call: 'local_mcp genesysbrain_get_job#2', set: { '/attempts': 1 } }, 'its own, ended well': [{ '/state': 'failed' }, { '/jobId': '$none' }].map((set) => ({ call: 'local_mcp genesysbrain_get_job#2', set })),
    },
    ...noteOf({
        what: "the local MCP's note", write: 'local_mcp genesysbrain_ingest', ended: 'local_mcp genesysbrain_get_job#3',
        page: 'cli gb tools read', waited: 'cli gb changes#4', at: 8, onward: 'cli gb changes#5', byLocal: 'local_mcp genesysbrain_changes',
    }),
    ...noteOf({
        what: "the hosted MCP's note", write: 'hosted_mcp genesysbrain_ingest', ended: 'hosted_mcp genesysbrain_get_job#2',
        page: 'cli gb tools read#2', waited: 'cli gb changes#9', at: 9, onward: 'cli gb changes#10', byLocal: 'local_mcp genesysbrain_changes#2',
    }),
    'read on again with nothing written since, the feed tells nothing new': { 'nothing new': { call: STILL, set: { '/items/-': CHANGED } }, 'from the cursor': [{ '/truncated': true }, { '/fromStart': true }].map((set) => ({ call: STILL, set })) },
    'the hosted MCP lists the Spaces its person reads, each by its id and name': { 'the three, no other': { call: 'hosted_mcp genesysbrain_spaces', gone: ['/data/2'] } },
    'the local MCP lists the Spaces its key reads or writes, each by its id and name': {
        'the two, no other': { call: 'local_mcp genesysbrain_spaces', set: { ...oneMore('/data', 2, '/spaceId', '$gamma'), '/data/2/name': 'gamma' } },
    },
    "the local MCP lists the catalog, the CLI's, the agents' type closed in it": {
        'every page': { call: TYPES, onward: true, set: { '/nextCursor': 'again' }, also: ['the same types'], because: 'a list whose pages do not end is not read whole' },
        'the same types': { call: TYPES, set: { '/data/2/fields/2/required': false } },
        "the agents' type closed": { call: [TYPES, 'cli gb types list'], set: { '/data/0/state': 'closed', '/data/2/state': 'open' } },
    },
    "the local MCP's read gives the English page, as it was written, as the CLI does": alike('read', [{ '/data/passages/3/text': '' }], 'cli gb tools read#3', { '/data/last_page': 2 }),
    "the local MCP's entity gives her tag, by her name, as the CLI does": alike('entity', [{ '/data/found': false }, { '/data/tag': '$Petra Lindqvist' }, { '/data/places': [] }], 'cli gb tools entity', { '/data/places_total': 9 }),
    "the local MCP's records gives both deliveries, whole, as the CLI does": alike('records', [{ '/data/complete': false }, { '/data/rows/1': '$/data/rows/0' }], 'cli gb tools records#2', { '/data/complete': false }),
    "the local MCP's unit_history gives the second delivery's history, its one write, as the CLI does": alike('unit_history', [{ '/data/rows/-': '$/data/rows/0' }, { '/data/rows/0/statement': 'shipment: SHP-0002' }, { '/data/rows/0/id/1': '$/data/rows/0/document' }], 'cli gb tools unit-history', { '/data/total': 2 }),
    "the local MCP's record_search finds the records nearest a question, the German document's among them": {
        'of the document that answers it': { call: SEARCH, set: { '/data/records/2': '$/data/records/0', '/data/records/3': '$/data/records/0' } }, 'none of another document': { call: SEARCH, set: { '/data/records/5/document': '$none' }, ...NOT_THE_RUNS }, 'each of alpha': { call: SEARCH, set: { '/data/records/5/id/0': '$kept' }, ...ELSEWHERE },
        'the nearest opens by its id, as it was found': [
            ...[{ '/data/records/0/id': '$/data/records/1/id' }, { '/data/records/0/statement': '$/data/records/1/statement' }].map((set) => ({ call: SEARCH, set })),
            { call: SEARCH, set: { '/data/records': [] }, also: ['of the document that answers it'], because: 'it finds none' },
        ],
    },
    "the local MCP's private gives the larger of two plain numbers, a public result": {
        'one step': { call: PRIVATE, set: { '/data/steps/-': '$/data/steps/0' } }, 'the larger': { call: PRIVATE, set: { '/data/steps/0/value': 1 } }, public: { call: PRIVATE, set: { '/data/steps/0/public': false } },
    },
    [WHOLE]: inClear(SEARCH, '/data/note'),
};

export const AGENTS_FAULTS: Table = {
    'the agents: a type declared and closed, typed writes, a handoff, a copy between Spaces': HANDED_ON, "the feed read from a cursor, and the agents' notes through both MCP servers": FOLLOWED,
};
