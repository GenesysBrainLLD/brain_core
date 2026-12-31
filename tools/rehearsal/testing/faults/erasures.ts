// The faults of the journey's thirteenth and fourteenth steps: an erasure that says it is whole and is not, or takes what was another's; the
// person erased read again at each door that gave her, by her name or by her tag; and an account's writings that stay, or go with more.

import { ENGLISH, ERASED, NOTES, SPANISH } from '../../material.ts';
import { memoryOperations } from '../../steps/rights.ts';
import type { Fault, Faults, Table } from '../fault.ts';
import { callsOf, refusedOtherwise } from './rights.ts';
import { AFTER_IT_WENT, ANSWER, AS_ITS_PAGE, BY_ITS_WRITER, BY_ONE_BRIEF, CLEAR, MASKED, NOT_HER, OF_ITS_WORDS, WHOLE, audited, job, moved, refusal, type Conditions } from './shared.ts';

/** An answer of the memory's, kept where it is a fault's. */
const UNSAID = 'The memory does not say.';
const [HER, PETRA] = [`$${ERASED.name}`, `$${ENGLISH.people[1]}`];
const [ENDED, LISTED, FEED, PAGE, ENTITY, IDENTITIES, SEARCH, THREAD, AUDITS, READ, KEPT, HOSTED] = [
    'cli gb erasures get <erasureId>', 'cli gb erasures list', 'cli gb changes', 'cli gb tools read', 'cli gb tools entity', 'cli gb identities list', 'cli gb search', 'cli gb chat history', 'audits rows', 'ts_sdk toolRead', 'ts_sdk readMaskedHistory',
    'hosted_mcp genesysbrain_search',
];
const HERS = `${WHOLE} › ${NOT_HER}`;
const IN_THE_LIST = 'her erasure is listed among those that ended, by its id and its instants alone, and none is left unfinished';

/** An erasure as it is read until its end, which each poll says as wrong as the last. */
const ended: Conditions = {
    'that erasure, ended': [{ call: ENDED, onward: true, set: { '/erasureId': '$none' } }, { call: ENDED, onward: true, set: { '/finishedAt': null } }],
    'each step done, in its order': [{ call: ENDED, onward: true, set: { '/steps/0/name': 'stores', '/steps/1/name': 'handles' } }, { call: ENDED, onward: true, set: { '/steps/8/done': false } }],
    'no failure left': { call: ENDED, onward: true, set: { '/lastFailure': 'requests_in_flight' } },
};
const outcome = (member: string, value: number) => ({ call: ENDED, onward: true, set: { [`/outcome/${member}`]: value } } as const);

/** The English page after it, which every later passage of it is held to. */
const page = (passage: number, from: string, to: string, ...more: readonly string[]) => ({ call: PAGE, words: { [`/data/passages/${passage}/text`]: [from, to] }, also: [...more, AS_ITS_PAGE], because: 'every other reply gives the page as it is' } as const);

/** The thread that asked of her after it, as the SDK gives it and as the CLI does, masked and in clear; and a last answer of it that is neither as it was nor retired. */
const EACH = [`${KEPT}#5`, THREAD, `${THREAD} --clear`];
const NOT_RETIRED = { also: ['every turn as it was, and every answer not shown it'], because: 'it is neither as it was nor retired' };

/** Another document's row in the place of each of the English one's, in every search. */
const WITHOUT_ITS = Object.fromEntries([0, 3, 4, 5].map((row) => [`/data/${row}`, '$/data/1']));
const beside = [{ tag: HER, value: ERASED.name }];
const ANSWERED = { ...ANSWER, text: HER, stated: true, from: 'memory', restsOn: [{ documentId: '$en', ordinal: 2 }] };

const PERSON: Faults = {
    "her erasure is proposed with her own identity, none of it another person's": {
        'her identity asked': { call: 'cli gb erasures propose <identity>', set: { '/identity': '$none' } }, 'the whole of it': { call: 'cli gb erasures propose <identity>', set: { '/truncated': true } },
        'no other person in her class': { call: 'cli gb erasures propose <identity>', set: { '/candidates/-': '$/candidates/0', '/candidates/1/identity': `$the identity of ${ENGLISH.people[1]}` } },
    },
    'her erasure ends, every step done, every identity confirmed gone': {
        ...ended,
        'that erasure, ended': [{ call: ENDED, onward: true, set: { '/erasureId': '$none' } }, { call: ENDED, onward: true, set: { '/finishedAt': null }, also: [`${IN_THE_LIST} › hers, as it is read by its id`], because: 'the list says when it ended' }],
        'as many as confirmed': outcome('identities', 2), 'each passage that named her rewritten': outcome('rewritten/passages', 1),
    },
    [IN_THE_LIST]: {
        'hers, as it is read by its id': [{ '/data': [] }, { '/data/0/confirmedAt': '2026-12-20T00:00:00.000Z' }, { '/data/0/account': '$member' }].map((set) => ({ call: LISTED, set })),
        'none unfinished': { call: `${LISTED}#2`, set: { '/data': [{ erasureId: `era_${'0'.repeat(32)}`, state: 'erasing', confirmedAt: '2026-12-20T00:00:00.000Z', finishedAt: null }] } },
    },
    'whom her name was shown is listed, each destination by its day, as the audits kept the releases of the run': {
        "that erasure's": { call: 'cli gb erasures recipients <erasureId>', set: { '/erasureId': '$none' } }, 'each, no other': [{ '/recipients/0/releases': 2 }, { '/recipients/0/day': '2026-12-20' }, { '/recipients/0/destination': 'another-model' }].map((set) => ({ call: 'cli gb erasures recipients <erasureId>', set })),
    },
    'asked again, her identity is none the project knows': refusal('cli gb erasures propose <identity>#2'),
    'her name is struck out of the English page wherever it stood, and only what was hers with it: every other word and every other tag as they were': {
        'the page as it was written, but for what is struck': page(1, 'presented', 'showed', 'her name wherever it stood', 'every other tag in its place'),
        'her name wherever it stood': page(2, '[REDACTED]', HER, HERS), 'nothing else but the amount her passage holds': page(0, '$Rotterdam', '[REDACTED]'),
        'every other tag in its place': [page(2, PETRA, '[PERSON_00000000000000aa]'), page(2, 'the depot manager, ', '')],
    },
    'the feed says it erased, and the answer shown her words is retired; every other document, record and turn stands as it was, in both Spaces': {
        'the feed says it erased': [{ call: `${FEED}#3`, set: { '/items/9/change': 'stage' } }, { call: `${FEED}#3`, set: { '/items/9/changes': 99 } }], 'an answer there before': { call: KEPT, gone: ['/data/7/answer'] },
        'its answer retired': [{ call: EACH, set: { '/data/7/text': 'The memory does not say.' }, ...NOT_RETIRED }, { call: EACH, set: { '/data/7/answer': ANSWER }, ...NOT_RETIRED }], ...moved([3], [15], [8], [8]),
    },
    'her tag stands nowhere, where it stood; the other person stands where she did, in both Spaces': {
        'her passages before': { call: ENTITY, set: { '/data/passages': [] } }, 'found no more, nowhere and in no role, no other tag said hers': [
            { '/data/found': true }, { '/data/roles': [{ role: 'signer', records: 1 }], '/data/roles_total': 1 }, { '/data/places': [{ document: '$en', passages: 1, records: 0 }], '/data/places_total': 1 },
            { '/data/likely_same_entity': [{ tag: '$Petra Lindqvist', shares: 'TEST', passages: 1, records: 0 }] },
        ].map((set) => ({ call: `${ENTITY}#4`, set })),
        "the other's as they were": [{ call: `${ENTITY}#5`, set: { '/data/passages': [] } }, { call: [`${ENTITY}#2`, `${ENTITY}#5`], set: { '/data/passages': [] } }, { call: `${ENTITY}#5`, words: { '/data/passages/0/text': [PETRA, '[REDACTED]'] }, also: [AS_ITS_PAGE], because: 'the page still names the other person' }],
        'her copy as it was': [{ call: `${ENTITY}#6`, set: { '/data/passages': [] } }, { call: [`${ENTITY}#3`, `${ENTITY}#6`], set: { '/data/passages': [] } }],
    },
    "her identities are listed no more, everyone else's still": {
        'hers before': { call: IDENTITIES, gone: ['/data/5'] },
        'hers no more, every other in its class': [{ call: `${IDENTITIES}#2`, again: 1, also: [HERS], because: 'her tag is among them' }, { call: `${IDENTITIES}#2`, gone: ['/data/1'] }, { call: `${IDENTITIES}#2`, set: { '/data/1/root': '$none' } }],
    },
    'the search for her in clear leaves its audit line, one': audited(AUDITS, 11, { rows: 10, writings: 18, results: 0 }),
    'the answer about her in clear leaves its audit line, one': audited(`${AUDITS}#2`, 12, { rows: 10, writings: 18, results: 0 }),
    'that thread read in clear leaves its audit line, one a page': audited(`${AUDITS}#3`, 13, { rows: 8, writings: 8, results: 0 }),
    'what was asked of her in clear is presented so': Object.fromEntries([['the search', `${SEARCH}#2`], ['the answer', `${SEARCH}#3`], ['the thread', `${THREAD} --clear`]].map(([what, call]) => [what, { call, set: { '/presentation': MASKED } }])),
    "the owner's list of the identities in clear leaves its audit line, one": audited(`${AUDITS}#4`, 14, { rows: 17, writings: 17, results: 0 }),
    'the identities are listed in clear, the other people beside their own tags': {
        'presented in clear, as asked': { call: `${IDENTITIES}#3`, set: { '/presentation': MASKED } },
        ...Object.fromEntries([[SPANISH.people[0], 16], [SPANISH.people[1], 2], [ENGLISH.people[1], 1]].map(([name, at]) => [`${name} beside its own tag`, { call: `${IDENTITIES}#3`, set: { [`/data/${at}/values`]: [] } }])),
    },
    'what stood beside her is still found, at every door: the English document in every search, its records by their types, an answer or why none came': {
        'its rows, masked and in clear': [{ call: SEARCH, set: WITHOUT_ITS }, { call: `${SEARCH}#2`, set: WITHOUT_ITS }], 'its rows beside an answer': [{ call: `${SEARCH}#3`, set: WITHOUT_ITS }, { call: `${SEARCH}#3`, gone: ['/answer'] }],
        "its rows on a person's session": { call: 'ts_sdk search', set: WITHOUT_ITS }, 'its rows by the hosted MCP': { call: HOSTED, set: WITHOUT_ITS }, "the other person's passages on a session": { call: 'ts_sdk toolEntity', gone: ['/data/passages/0'] },
        'its records nearest the question': { call: 'cli gb tools record-search', set: { '/data/records/0': '$/data/records/1' } },
        'its records by their types, each with its history': [
            { call: 'cli gb tools records', set: { '/data/complete': false } }, { call: 'cli gb tools records', set: { '/data/rows': [] } }, { call: `${FEED}#3`, set: { '/items/9/typeIds': [] } },
            { call: 'cli gb tools unit-history', set: { '/data/complete': false } }, { call: 'cli gb tools unit-history', set: { '/data/rows': [] } },
        ],
        'the identities at the edge, as at the core': [{ call: 'edge_rest edgeListIdentities', gone: ['/data/1'] }, { call: 'edge_rest edgeListIdentities', set: { '/data/1/root': '$none' } }],
    },
    'the thread that asked of her keeps its turns, masked and in clear, as the SDK reads it': {
        'as the SDK reads it': { call: [THREAD, `${THREAD} --clear`], set: { '/data/1/text': 'The memory does not say.' } }, 'the same in clear': [{ call: `${THREAD} --clear`, set: { '/data/1/text': 'The memory does not say.' } }, { call: `${THREAD} --clear`, set: { '/data/1/position': 3 } }],
        'read whole': [THREAD, `${THREAD} --clear`].map((call) => ({ call: [call, `${call}#2`], set: { '/nextCursor': '8' } })),
    },
    [WHOLE]: {
        [NOT_HER]: [
            { call: `${READ}#14`, set: { '/data/note': HER } }, { call: 'ts_sdk toolRecords#6', set: { '/data/rows/0/front/signatory/0/value': HER } }, { call: [`${ENTITY}#3`, `${ENTITY}#6`], set: { '/data/note': HER } }, { call: `cli gb types list#2`, set: { '/data/0/description': HER } },
            ...[SEARCH, 'ts_sdk search', HOSTED].map((call) => ({ call, set: { '/data/0/brief/summary': HER }, also: [BY_ONE_BRIEF], because: "another row of the document's says its brief" })),
            { call: SEARCH, set: { '/data/0/brief/summary': `signed by ${ERASED.name}` }, also: [BY_ONE_BRIEF, `${WHOLE} › ${CLEAR}`], because: "another row of the document's says its brief, and a masked search gives no name" },
            { call: `${SEARCH}#2`, set: { '/data/0/nowValues': beside }, harm: 'the person erased, among the values that stand now' }, { call: `${SEARCH}#3`, set: { '/answer/values': beside } },
            { call: `${THREAD} --clear`, set: { '/data/1/answer': ANSWERED }, harm: 'the person erased, in the answer a thread keeps' }, { call: 'ts_sdk toolEntity', set: { '/data/note': HER } },
            { call: 'cli gb tools record-search', set: { '/data/records/0/fields/signatory': HER } }, { call: 'cli gb tools records', set: { '/data/rows/0/front/signatory/0/value': HER } }, { call: 'cli gb tools unit-history', set: { '/data/rows/0/statement': HER } },
            { call: `${IDENTITIES}#3`, set: { '/data/1/values/-': { tag: HER, reason: 'not_held' } } },
            { call: 'edge_rest edgeListIdentities', set: { '/data/1/tag': HER }, also: ['what stood beside her is still found, at every door: the English document in every search, its records by their types, an answer or why none came › the identities at the edge, as at the core'], because: 'it is another tag than the core gives' },
        ],
        [CLEAR]: { call: 'cli gb types list', set: { '/data/0/description': ERASED.name } },
    },
};

const HER_NOTE = `$${NOTES.member}`;
const ACCOUNT: Faults = {
    "the member's note has its first stage": job('cli gb jobs get'),
    "her account's erasure ends, every step done, the one document she wrote counted": { ...ended, 'her one document': outcome('accountDocuments', 2) },
    'what she wrote is gone: her thread, and her note, deleted in the feed, read and found no more': {
        'her thread before': { call: THREAD, set: { '/data': [] } }, 'her thread no more': { call: `${THREAD}#2`, again: 1 },
        'her note before, as she wrote it': { call: PAGE, gone: ['/data/passages/0'] }, 'her note no more': [{ call: `${PAGE}#2`, again: 1, ...AFTER_IT_WENT }, { call: `${PAGE}#2`, set: { '/data/passages': [] } }],
        'found before': { call: 'cli gb chat send', gone: ['/data/0'] }, 'found no more, others there': [{ call: 'ts_sdk search', set: { '/data': [] } }, { call: 'ts_sdk search', set: { '/data/0/documentId': HER_NOTE }, also: [...AFTER_IT_WENT.also, AS_ITS_PAGE, BY_ITS_WRITER, OF_ITS_WORDS], because: "it gives another document's passage as hers, which went" }],
        'its records no more': { call: [`${FEED}#5`, 'ts_sdk toolRecords#7'], onward: true, set: { '/items/10/typeIds': '$/items/1/typeIds', '/data/rows': [{ unit: { event: 'night shift' } }] } },
        'deleted in the feed': [{ call: `${FEED}#5`, set: { '/items/10/change': 'stage' }, ...AFTER_IT_WENT }, { call: `${FEED}#5`, set: { '/items/10/changes': 99 } }],
    },
    'every other document, record and turn, whoever wrote it, stands as it was': {
        ...moved([5], [17], [4], [8]),
        // Every answer of alpha's threads went before this step: one held to be there before, retired after, is one the note's erasure took.
        'every turn as it was, and every answer not shown it': [moved([], [], [], [8])['every turn as it was, and every answer not shown it'] as Fault, {
            call: 'ts_sdk readMaskedHistory#1', set: { '/data/7/text': UNSAID, '/data/7/answer': {
                want: 'answer', complete: false, partialReads: [{ step: 0, tool: 'search', why: 'ranked' }], reasoned: false, steps: 0, handles: [], stated: false, from: 'unknown', restsOn: [], text: UNSAID,
            }, '/data/7/memory': { offered: true, remembered: [] } },
            harm: 'a deletion that retires the answers it has no part in',
        }],
    },
    "her request stood for the administrators, hers before and no one's after, and is closed": {
        'asked, of her account': [{ call: 'cli gb requests erasure <identity>', set: { '/state': 'done' } }, { call: 'cli gb requests erasure <identity>', set: { '/kind': 'erasure' } }],
        'hers before': { call: 'cli gb requests list', set: { '/data/0/askedBy/id': '$owner' } }, "no one's after": [{ call: 'cli gb requests list#2', set: { '/data/0/askedBy/id': '$member' } }, { call: 'cli gb requests list#2', set: { '/data/0/kind': 'erasure' } }],
        closed: [{ call: 'cli gb requests close <requestId>', set: { '/state': 'refused' } }, { call: 'cli gb requests close <requestId>', set: { '/requestId': '$none' } }], 'none open': { call: 'cli gb requests list#3', again: 2 },
    },
    'her rights stay until the owner takes them back: a member who reads, then none, refused': {
        'still a member': { call: 'cli gb members list', set: { '/data': [] } }, 'who reads': { call: `${FEED}#7`, set: { '/items': [] } }, removed: { call: 'cli gb members remove <subject>', set: { '/removed': false } },
        'a member no more': { call: 'cli gb members list#2', again: 1 }, 'refused then': { call: `${FEED}#8`, again: 7 },
    },
    'a member removed is refused every operation': refusedOtherwise(callsOf([['of the memory, in the Space she was of', memoryOperations()]], { readMaskedHistory: 8, search: 1, toolRecords: 6 })),
    [WHOLE]: {
        [CLEAR]: { call: 'cli gb types list', set: { '/data/0/description': ENGLISH.people[1] } },
        "each row said its reader's own where it is, and the instant it was written to its writer alone": { call: `${FEED}#7`, set: { '/items/9/written': '2026-12-21T10:00:00.000000Z' } },
    },
};

export const ERASURES_FAULTS: Table = {
    "a person's erasure: after it, no answer, record or search holds her": PERSON, "an account's erasure: what she wrote goes, her rights stay": ACCOUNT,
};
