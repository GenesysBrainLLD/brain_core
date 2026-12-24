// The faults of the journey's twelfth and last steps: what a deletion should have taken and left -- a document read again, a key alive, an
// answer that keeps its words --, and what it should have left and took: another document, another Space, another key or app.

import { administrationOperations, memoryOperations } from '../../steps/rights.ts';
import type { Faults, Table } from '../fault.ts';
import { callsOf, refusedOtherwise } from './rights.ts';
import { AFTER_IT_WENT, ANSWER, AS_ITS_PAGE, BY_ITS_WRITER, CLEAR, GONE, OF_ITS_WORDS, WHOLE, falling, moved, refusal, silent, type Conditions } from './shared.ts';

const [PAGE, SEARCH, HOSTED, ENTITY, FEED, THREAD, READ, RECORDS, SPACES, STATUS, KEY] = [
    'cli gb tools read', 'cli gb search', 'hosted_mcp genesysbrain_search', 'cli gb tools entity', 'cli gb changes', 'ts_sdk readMaskedHistory', 'ts_sdk toolRead', 'ts_sdk toolRecords', 'cli gb spaces list', 'cli gb auth status', 'ts_sdk getKey',
];
const revoked = { '/revokedAt': '$/createdAt' };
/** The delivery that closed another while its grant stood, taken back since. */
const CLOSE = '$delivery 1\nshipment: SHP-0001\npallets: 12\nstatus: closed\ndue: 2026-11-20\nreceiver: Petra Lindqvist';
/** Every reading of alpha's feed since it went, and of the thread whose answer rested on it. */
const [SINCE, RETIRED] = [[3, 5, 7].map((n) => `${FEED}#${n}`), [6, 10, 14].map((n) => `${THREAD}#${n}`)];
const NOT_RETIRED = { also: ['every turn as it was, and every answer not shown it'], because: 'it is neither as it was nor retired' };

/** The owner's other project, which no deletion may touch, gone from the list `listed` gives or no more hers in it, or what it holds, read by the `read`th page; or a line in its `audits`. */
const otherProject = (listed: string, at: number, read: string, audits: string): Conditions => ({
    'the other project listed': [{ call: listed, gone: [`/data/${at}`] }, { call: listed, set: { [`/data/${at}/role`]: 'admin' } }], 'its Space listed, alone': { call: 'ts_sdk listSpaces', set: { '/data': [] } }, 'its document read': { call: read, gone: ['/data/passages/0'] },
    'nothing of it read in clear': { call: audits, set: { '/-': { table: 'audit_logs', project_id: '$control', actor_id: '$owner', action: 'served_in_clear' } } },
});

const TAKEN: Faults = {
    'a document deleted is read and found no more, by its page, a search, its records or whom it names; the feed says it deleted': {
        'read before': { call: PAGE, gone: ['/data/passages/2'] },
        'read no more, on a key or on a session': [{ call: `${PAGE}#2`, again: 1, ...AFTER_IT_WENT }, { call: `${PAGE}#2`, set: { '/data/passages': [] } }, { call: `${READ}#28`, again: 3, ...AFTER_IT_WENT }, { call: `${READ}#28`, set: { '/data/error': 'Ask again later.' } }],
        'searched before': { call: SEARCH, set: { '/data/0': '$/data/1', '/data/7': '$/data/1', '/data/8': '$/data/1' } },
        'no row of it after, others there': [{ call: `${SEARCH}#2`, again: 1, ...AFTER_IT_WENT }, { call: HOSTED, set: { '/data/0/documentId': '$de' }, also: [...AFTER_IT_WENT.also, AS_ITS_PAGE, OF_ITS_WORDS], because: "it gives another document's passage as the one that went" }, ...[`${SEARCH}#2`, HOSTED].map((call) => ({ call, set: { '/data': [] } }))],
        'its records before, none after': [{ call: [`${RECORDS}#4`, `${RECORDS}#5`], set: { '/data/rows': [] }, also: ["the answer that rested on it is retired, its words gone; every other document, record and turn stands as it was › every unit that is none of its records'"], because: 'the units that went are told by it' }, { call: `${RECORDS}#9`, again: 4, ...AFTER_IT_WENT }],
        'whom it names in it before, and after wherever else she stood, no more and no less': [
            { call: ENTITY, set: { '/data/places': [] } }, { call: ENTITY, set: { '/data/places': [{ document: '$es', passages: 1, records: 1 }], '/data/places_total': 1 } },
            { call: `${ENTITY}#2`, again: 1, ...AFTER_IT_WENT },
            ...[{ '/data/found': false }, { '/data/places_total': 9 }, { '/data/places': [] }, { '/data/places/0/passages': 9 }].map((set) => ({ call: `${ENTITY}#2`, set })),
        ],
        'deleted in the feed': [
            { call: SINCE, set: { '/items/9/change': 'stage' }, ...AFTER_IT_WENT }, { call: SINCE, set: { '/items/9/changes': 99 } }, { call: SINCE, set: { '/items/9/stage': 2 } },
            { call: SINCE, set: { '/items/9/version': 2 }, also: [BY_ITS_WRITER], because: 'it is a row of the document it names' },
        ],
    },
    'the answer that rested on it is retired, its words gone; every other document, record and turn stands as it was': {
        'an answer there before': { call: `${THREAD}#2`, gone: ['/data/1/answer'] },
        'its answer retired': [
            { call: RETIRED, again: 2, ...AFTER_IT_WENT }, { call: RETIRED, set: { '/data/1/text': 'The memory does not say.' }, ...NOT_RETIRED }, { call: RETIRED, set: { '/data/1/answer': ANSWER }, ...NOT_RETIRED },
        ],
        ...moved([3, 5, 7], [15, 29, 42], [6, 11, 14], [8, 12, 16]),
    },
    'deleted again, it is not found': refusal('cli gb documents delete#2'),
    'a Space deleted is listed no more and what it held read no more; the other Spaces and all they hold as they were': {
        'its note read before': { call: `${PAGE}#3`, gone: ['/data/passages/0'] }, 'its note read no more': { call: `${PAGE}#4`, again: 3, ...AFTER_IT_WENT },
        'the others listed as they were, it alone gone': [{ call: `${SPACES}#2`, gone: ['/data/1'], harm: "a Space's deletion that takes another Space with it" }, { call: SPACES, gone: ['/data/2'] }],
        ...moved([6, 8], [29, 42], [11, 14], [12, 16]), ...otherProject('cli gb projects list', 1, `${READ}#41`, 'audits rows'),
    },
    'the key that writes in it ends with it; every key that never named it is as it was': {
        'it, refused': { call: STATUS, refuse: 'unavailable' }, 'it, revoked': { call: `${KEY}#6`, set: { '/revokedAt': null } }, 'the others as they were': [{ call: `${KEY}#7`, set: revoked }, { call: [`${KEY}#2`, `${KEY}#7`], set: revoked }],
    },
    'a key revoked is refused, and every other key as it was': {
        refused: { call: `${STATUS}#2`, refuse: 'unavailable' }, ...falling(
            { 'it, revoked': { call: `${KEY}#15`, set: { '/revokedAt': null } }, 'the others as they were': { call: `${KEY}#17`, set: revoked } },
            ['an app deleted is found no more, its key ended with it; every other app and key as it was › the other keys as they were'], 'the keys are held next to this reading of them',
        ),
    },
    'an app deleted is found no more, its key ended with it; every other app and key as it was': {
        'found no more': { call: 'cli gb apps get', refuse: 'unavailable' }, 'its key refused': { call: `${STATUS}#3`, refuse: 'unavailable' }, 'its key revoked': { call: `${KEY}#20`, set: { '/revokedAt': null } },
        'the other apps as they were': [{ call: 'cli gb apps list#2', gone: ['/data/0'] }, { call: 'cli gb apps list', gone: ['/data/3'] }, { call: 'cli gb apps list#2', set: { '/data/0/clear': 'forbidden' } }, { call: 'cli gb apps list#2', again: 1 }],
        'the other keys as they were': [{ call: `${KEY}#21`, set: revoked }, { call: `${KEY}#19`, set: { '/revokedAt': '$later' } }],
    },
    'what the ended key and the ended app wrote stands, with all the rest, as it was': moved([7], [45], [14], [16]),
    'what a deletion ended is refused every operation of the memory': refusedOtherwise(callsOf(
        ["the reader's key, its Space gone", "the closer's key, revoked", 'the limited key, its app gone', 'the Space gone, to its owner'].map((ended) => [ended, memoryOperations()]), { readMaskedHistory: 16, toolRecords: 16, toolRead: 57 },
    )),
    [WHOLE]: {
        [CLEAR]: { call: ['cli gb apps list', 'cli gb apps list#2'], set: { '/data/0/name': 'Tomasa Ferreiro' } },
        'displaced by what took its place alone': { call: `${SEARCH}#2`, set: { '/data/9/displaced': { by: CLOSE, day: '2026-12-21', writer: '$app_closer', now: 'status: closed' } } },
        [GONE]: [{ call: HOSTED, set: { '/data/0/alsoSaid/-': { documentId: '$de', ordinal: 2, day: '2026-12-17', dayIs: 'bound' } } }],
    },
};

const [LISTED, AT_EDGE, BY_HOST] = ['cli gb projects list', 'edge_rest edgeListSpaces', 'hosted_mcp genesysbrain_spaces'];
const PROJECT_TAKEN: Faults = {
    'what the run read since, nothing of it in clear, leaves no audit line': {
        ...falling(silent('audits rows'), ["the owner's other project stands as it was, the one left › nothing of it read in clear"], 'the reader gives it of every project since'), 'every line before it there still': { call: 'audits rows', gone: ['/0'] },
    },
    "the project's deletion is its owner's alone: an administrator of it is refused": refusal('cli gb projects delete'),
    '...and the project stands, its key alive': { 'listed still': { call: LISTED, gone: ['/data/0'] }, 'its key alive': { call: STATUS, refuse: 'unauthorized' } },
    'the project deleted, its keys are refused, and neither its owner, its administrator, the edge nor the hosted MCP finds it': {
        'each of its keys refused': { call: `${STATUS}#2`, again: 1 }, 'its owner finds none': { call: SPACES, answer: { data: [] } }, 'its administrator finds none': { call: `${SPACES}#2`, answer: { data: [] } },
        'at the edge before, not after': [{ call: `${AT_EDGE}#2`, again: 1 }, { call: AT_EDGE, gone: ['/data/0'] }], 'by the hosted MCP before, not after': [{ call: `${BY_HOST}#2`, again: 1 }, { call: BY_HOST, gone: ['/data/0'] }],
    },
    "the owner's other project stands as it was, the one left": { 'it alone listed': { call: `${LISTED}#2`, set: { '/data/-': '$/data/0', '/data/1/projectId': '$project' } }, ...otherProject(`${LISTED}#3`, 0, READ, 'audits rows#2') },
    'the project deleted, every operation on it is refused': refusedOtherwise(callsOf([
        ["the writer's key, of the memory", memoryOperations()], ["the heir's key, of the memory", memoryOperations()], ['its owner, of the memory', memoryOperations()], ['its owner, of its administration', administrationOperations('all')],
    ], { toolRead: 1 })),
    [WHOLE]: { [CLEAR]: { call: LISTED, set: { '/data/0/name': 'Tomasa Ferreiro' } } },
};

export const DELETIONS_FAULTS: Table = {
    "a document's, a Space's, a key's and an app's deletion, each reaching what it must and no more": TAKEN, "the project's deletion, reaching every key and door of it, and nothing of another": PROJECT_TAKEN,
};
