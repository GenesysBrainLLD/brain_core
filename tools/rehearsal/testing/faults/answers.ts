// The faults of the journey's sixth step: an answer that rests on words that do not state it, or gives another's tag; a thread that reads
// otherwise than its turn went; a fact kept, proposed and forgotten as another, or still there once it is forgotten; and what a deletion
// leaves of a thread, or takes of another.

import { RETIRED_NOTES } from '../../../../services/core/src/repositories/derivedAnswers.ts';
import { ENGLISH, GERMAN, SPANISH } from '../../material.ts';
import type { Faults, Table } from '../fault.ts';
import { AFTER_IT_WENT, ANSWER, AS_ITS_PAGE, BY_ITS_WRITER, CLEAR, NOT_THE_RUNS, OF_THE_RUN, WHOLE, stranger, type Conditions } from './shared.ts';

/** An answer of the run's, by the client and the call that asked it: what it answers, another writing of the run's of the same kind, and the words that state it, made others. */
type Of = { readonly by: string; readonly asked: 'search' | 'turn'; readonly call: string; readonly answer: string; readonly other: string; readonly unsaid: readonly [string, string] };
const HERS = { answer: ENGLISH.answer, other: 'Petra Lindqvist', unsaid: ['signed the renewal', 'declined the renewal'] } as const;
const ILSE = { answer: GERMAN.answer, other: ENGLISH.answer, unsaid: ['unterschrieb den Vertrag', 'las den Vertrag'] } as const;
const TOMASA = { answer: SPANISH.answer, other: ENGLISH.answer, unsaid: ['firmó el contrato', 'leyó el contrato'] } as const;
const ASKED: readonly Of[] = [
    { by: 'the CLI', asked: 'search', call: 'cli gb search', ...HERS }, { by: 'the TypeScript SDK', asked: 'search', call: 'ts_sdk search', ...ILSE }, { by: 'the Python SDK', asked: 'search', call: 'python_sdk search', ...TOMASA },
    { by: 'the local MCP', asked: 'search', call: 'local_mcp genesysbrain_search', answer: '£48,250', other: '312.000 Euro', unsaid: ['was renewed for', 'was offered for'] }, { by: 'the hosted MCP', asked: 'search', call: 'hosted_mcp genesysbrain_search', ...ILSE },
    { by: 'the CLI', asked: 'turn', call: 'cli gb chat send', ...HERS }, { by: 'the TypeScript SDK', asked: 'turn', call: 'ts_sdk sendMessage', ...ILSE }, { by: 'the Python SDK', asked: 'turn', call: 'python_sdk sendMessage', ...TOMASA },
];

/** The threads read again: by whom, the call that reads it, a search of the same question, what its answer gives, and whom its question names. */
const THREADS = [
    { by: 'the CLI', read: 'cli gb chat history', search: 'cli gb search', ...HERS, named: 'Meridale Foods' }, { by: 'the TypeScript SDK', read: 'ts_sdk readMaskedHistory', search: 'ts_sdk search', ...ILSE, named: 'Elsterbrücke' },
    { by: 'the Python SDK', read: 'python_sdk readMaskedHistory', search: 'python_sdk search', ...TOMASA, named: 'Navieras Ortega' },
];
const thread = (by: string): string => `${by}'s thread reads again, masked, as its turn went`;
const AS_GIVEN = 'the answer, and what it remembered, as its turn gave them';
const LIST = 'cli gb chat list';
const [LISTED, AS_MADE] = ["the writer's own conversations are listed, each as it was made, with no word of their threads", 'the three, each as its creation answered it and the place of its last message alone'];
/** What falls with a conversation's creation answered otherwise: the list, which is held to it. */
const asMade = { also: [`${LISTED} › ${AS_MADE}`], because: 'the list gives it as it was made' };

const [EXPORTED, TAKEN] = ['gb export runs whole on a key: its folder is a finished export, and its manifest says what it holds', "it holds what the writer's key reads, whole and masked: its Spaces, its documents, their records and its own threads"];

const THREADS_TAKEN = 'its conversations as they are listed, each thread as it was read again';
/** What falls with the writer's list or a thread read otherwise: the export, which is held to both. */
const TAKEN_SO = { also: [`${TAKEN} › ${THREADS_TAKEN}`], because: 'the export is held to what the run read of them' };

const answerOf = ({ by, asked, call, answer, other, unsaid }: Of, nth: number): Faults => {
    const [rests, gives] = [`${by}'s ${asked}: its answer rests on the words of the document that states it`, `${by}'s ${asked}: its answer gives ${answer} by the tag, beside rows of the Space asked`];
    /** What falls with a turn's answer: its thread, which says it again. */
    const again = asked === 'turn' ? { also: [`${thread(by)} › ${AS_GIVEN}`], because: 'its thread says the answer again' } : {};
    const of: Conditions = {
        'from the memory, as it says': [{ call, set: { '/answer/from': 'unknown' }, ...again }, { call, set: { '/answer/stated': false }, ...again }],
        'the document that states it, a passage or a record of it': {
            call, set: { '/answer/restsOn': [] }, also: ['the very words that state it', ...(again.also ?? [])], because: 'an answer that rests on nothing rests on no words',
        },
        'at the version written': { call: `cli gb tools read#${nth + 1}`, set: { '/data/version': 2 }, also: [BY_ITS_WRITER], because: 'the passage it rests on is of the document it names' },
        'the very words that state it': [
            { call, set: { '/answer/restsOn/0/ordinal': 1 }, ...again, harm: 'an answer that rests on a passage of its document that does not state it' },
            { call: `cli gb tools read#${nth + 1}`, words: { '/data/passages/1/text': unsaid }, also: [AS_ITS_PAGE], because: 'the passage reads otherwise than its page' },
        ],
    };
    return {
        [rests]: of,
        [gives]: { 'the tag in its text': { call, words: { '/answer/text': [`$${answer}`, `$${other}`] }, ...again }, 'its rows of the Space asked': [{ call, set: { '/data/1/spaceId': '$kept' }, ...NOT_THE_RUNS }, { call, set: { '/data': [] } }] },
    };
};

const [KEPT, PROPOSED, ROWS] = ['cli gb chat send#2', 'cli gb chat send#3', 'cli gb chat send#4'];
/** The feed as the fact's memory stands in it, the feed of statements, and the feed once the fact is forgotten. */
const [ADDED, SAID, AFTER] = ['cli gb changes#5', 'cli gb changes#6', 'cli gb changes#7'];
/** The thread that kept the fact, as it stands once it is forgotten, wherever the step reads it; and the passages that name whom the fact is of, then. */
const [STANDS, NAMED] = [['cli gb chat history#3', 'cli gb chat history#7'], 'cli gb tools entity#2'];
const FORGOTTEN = 'the fact is found no more, nor listed where it was kept, and each answer shown it is retired; what was said and answered before it stands';
const ASKED_AGAIN = 'asked what the fact said, a search gives no row of it, and those of the document that says another day';
const [FOUND, FOUND_NO_MORE] = ['found by a name it says, before', 'no more since, the other passages as they were'];
const [UP_TO_IT, AS_SAID, RETIRED] = ['the thread up to the turn that kept it as it was, the fact no more in its list', 'the turn that asked to forget it as it was said', 'its answer retired'];
/** What falls with the words a fact is said to be kept in: its proposal, which says them again. */
const asKept = { also: ['a turn that asks to forget it proposes it, by its id, for its speaker to confirm › the fact among them, as it was kept'], because: 'it is proposed in the words it was kept in' };

export const ANSWERS_FAULTS: Table = {
    'searches and turns, through every door, their answers resting on their sources': {
        ...Object.assign({}, ...ASKED.map(answerOf)),
        'the hosted MCP, its host let in by the owner through the issuer and her consent, says its protocol and its tools': {
            'the protocol it speaks': { call: 'hosted_mcp server/discover', set: { '/supportedVersions': ['2025-11-25'] } }, 'that it has tools': { call: 'hosted_mcp server/discover', gone: ['/capabilities/tools'] },
            'its tools by their names, no other': [{ call: 'hosted_mcp tools/list', gone: ['/tools/1'] }, { call: 'hosted_mcp tools/list', set: { '/tools/1/name': 'genesysbrain_other' } }],
            'each as it is declared: what it is for, what it takes and gives, and what it may do': ['description', 'inputSchema', 'outputSchema', 'annotations'].map((member) => ({ call: 'hosted_mcp tools/list', set: { [`/tools/1/${member}`]: `$/tools/0/${member}` } })),
        },
        'each turn is of its own conversation': {
            'each in the Space asked, neither private nor off the record': [
                { call: 'cli gb chat new', set: { '/spaceId': '$kept' }, ...asMade }, { call: 'ts_sdk createConversation', set: { '/private': true }, ...asMade },
                { call: 'python_sdk createConversation', set: { '/offRecord': true }, ...asMade },
            ],
            "the CLI's": { call: 'cli gb chat send', set: { '/conversationId': '$none' } }, "the TypeScript SDK's": { call: 'ts_sdk sendMessage', set: { '/conversationId': '$conversation' } },
            "the Python SDK's": { call: 'python_sdk sendMessage', set: { '/conversationId': '$conversation' } },
            'three conversations': {
                call: 'ts_sdk createConversation', set: { '/conversationId': '$conversation' }, because: "two turns are then said in one thread, the first of them the CLI's",
                also: [
                    ...asMade.also,
                    `${thread('the CLI')} › a turn and its answer, in their places`,
                    ...['a turn and its answer, in their places', 'the turn as it was said', AS_GIVEN].map((x) => `${thread('the TypeScript SDK')} › ${x}`),
                ],
            },
            'three turns': { call: 'ts_sdk sendMessage', set: { '/message': '$turn' } },
        },
        [LISTED]: {
            [AS_MADE]: [
                { call: LIST, gone: ['/data/0'], ...TAKEN_SO }, { call: LIST, set: { '/data/0/lastPosition': 0 }, ...TAKEN_SO },
                ...[{ '/data/0/spaceId': '$kept' }, { '/data/0/private': true }, { '/data/0/offRecord': true }, { '/data/0/createdAt': '2026-12-20T00:00:00.000Z' }].map((set) => ({ call: LIST, set, ...TAKEN_SO })),
                { call: LIST, set: { '/data/0/text': 'Who signed it?' }, ...TAKEN_SO },
            ],
        },
        ...Object.fromEntries(THREADS.map(({ by, read: call, answer, other }) => [thread(by), {
            'a turn and its answer, in their places': [{ call, set: { '/data/1/role': 'turn' }, ...TAKEN_SO }, { call: [call, `${call}#2`], set: { '/nextCursor': '2' } }], 'the turn as it was said': { call, words: { '/data/0/text': ['signed', 'wrote'] }, ...TAKEN_SO },
            [AS_GIVEN]: [{ words: { '/data/1/text': [`$${answer}`, `$${other}`] } }, { set: { '/data/1/answer/restsOn/0/ordinal': 1 } }, { set: { '/data/1/memory/offered': false } }].map((wrong) => ({ call, ...wrong, ...TAKEN_SO })),
        }])),
        [EXPORTED]: { 'settled, each file counted and digested, no other there, and printed so': [{ '/settled': false }, { '/documents': 9 }, { '/files': 1 }].map((set) => ({ call: 'cli gb export', set })) },
        [TAKEN]: {
            'the Spaces it reads': { call: 'export listSpaces', gone: ['/data/1'] },
            'each document that stands there, every page read of it': [{ call: 'export readChanges', gone: ['/items/1'], harm: 'an export that leaves a document out and says nothing of it' }, { call: 'export toolRead#2', gone: ['/data/passages/1'] }],
            'units of its types, each value read from one of those documents': [{ call: 'export toolRecords', onward: true, set: { '/data/rows': [] } }, { call: 'export toolRecords', set: { '/data/rows/0/front/party/0/said_by/0/document': '$none' }, ...NOT_THE_RUNS }],
            [THREADS_TAKEN]: [{ call: 'export listConversations', gone: ['/data/0'] }, { call: 'export listConversations', set: { '/data/0/private': true } }, { call: 'export readMaskedHistory', gone: ['/data/1'] }],
        },
        'a turn that asks to keep a fact keeps it, one, with the day it says, for the Space to read': {
            'one fact': { call: KEPT, set: { '/memory/remembered/-': '$/memory/remembered/0' } },
            'the day it says': { call: KEPT, words: { '/memory/remembered/0/text': ['9 February', '2 February'] }, ...asKept }, 'no tag but of the words said': { call: KEPT, words: { '/memory/remembered/0/text': ['$Corvane Logistics', '$Petra Lindqvist'] }, ...asKept },
            "the Space's to read": [{ call: KEPT, set: { '/memory/remembered/0/published': false } }, { call: KEPT, set: { '/memory/remembered/0/readers': 'you' } }],
        },
        "its memory is the one document the turn added, a statement of the app's, the only one the feed of statements holds": {
            'one document more': [stranger(ADDED, '/items', 5, 'documentId'), {
                call: ADDED, onward: true, gone: ['/items/4'], because: 'a fact that never comes is nothing of what it should be, and no one sees it go',
                also: ['a statement', "of the writer's app", 'alone among the statements', "read back: the fact's memory is deleted, every other document as it was › the fact deleted", ...[FOUND, FOUND_NO_MORE].map((x) => `${FORGOTTEN} › ${x}`), OF_THE_RUN],
            }], 'a statement': { call: ADDED, set: { '/items/4/source': 'document' }, also: [BY_ITS_WRITER], because: 'the run wrote it as one' },
            "of the writer's app": { call: ADDED, set: { '/items/4/writer': '$app_reader' } },
            'alone among the statements': stranger(SAID, '/items', 1, 'documentId'),
        },
        'a turn that asks to forget it proposes it, by its id, for its speaker to confirm': {
            'the fact among them, as it was kept': [{ call: PROPOSED, set: { '/memory/forget/0/id': '$none' } }, { call: PROPOSED, words: { '/memory/forget/0/text': ['9 February', '2 February'] } }, { call: PROPOSED, set: { '/memory/forget/0/forgetBy': 'its_author_or_an_administrator' } }],
        },
        'the confirmation of that id forgets it, and it alone': {
            'the fact': { call: 'cli gb chat forget', set: { '/forgotten': [] } }, 'nothing left undone': { call: 'cli gb chat forget', set: { '/notForgotten/-': { id: '$none', why: 'not_permitted' } } },
        },
        "read back: the fact's memory is deleted, every other document as it was": {
            'the fact deleted': { call: AFTER, onward: true, set: { '/items/4/change': 'stage' } }, 'the others as they were': { call: AFTER, set: { '/items/1/typeIds': [] } }, 'no other document': stranger(AFTER, '/items', 5, 'documentId'),
        },
        [FORGOTTEN]: {
            [FOUND]: { call: 'cli gb tools entity', gone: ['/data/passages/2'] }, [FOUND_NO_MORE]: [{ call: NAMED, again: 1, ...AFTER_IT_WENT }, { call: NAMED, gone: ['/data/passages/0'] }],
            [UP_TO_IT]: [{ '/data/3/memory/remembered/-': { memoryId: 'a'.repeat(32), text: 'It moves to 9 February 2027.', published: true, readers: 'members' } }, { '/data/1/text': RETIRED_NOTES.deleted }].map((set) => ({ call: STANDS, set })),
            [AS_SAID]: [{ call: STANDS, words: { '/data/4/text': ['Forget', 'Keep'] } }, { call: STANDS, gone: ['/data/4'] }],
            [RETIRED]: [...[{ '/data/5/text': 'It moves, as you said.' }, { '/data/5/answer': ANSWER }, { '/data/5/memory': { offered: true, remembered: [] } }].map((set) => ({ call: STANDS, set })), { call: STANDS, gone: ['/data/5'] }],
        },
        [ASKED_AGAIN]: {
            'none of the fact': { call: ROWS, set: { '/data/1/documentId': '$fact', '/data/1/source': 'said', '/data/1/text': 'It moves to 9 February 2027.' }, ...AFTER_IT_WENT },
            "the document's": { call: ROWS, gone: ['/data/3', '/data/2', '/data/1', '/data/0'] },
        },
        'a turn deleted goes from its thread; the conversation deleted is found no more, the other one stands': {
            'the rows alone, no answer': [{ call: ROWS, set: { '/data': [] }, also: [`${ASKED_AGAIN} › the document's`], because: 'no row is none of it' }, { call: ROWS, set: { '/answer': ANSWER } }], 'a turn there before': { call: 'cli gb chat history#4', set: { '/data': [] } }, 'none after': { call: 'cli gb chat history#5', again: 4 },
            'the conversation found no more': { call: 'cli gb chat history#6', answer: { data: [], nextCursor: null } },
            'the other one as it was': [{ call: 'cli gb chat history#7', gone: ['/data/0'] }, { call: STANDS, set: { '/data': [] }, also: [UP_TO_IT, AS_SAID, RETIRED].map((x) => `${FORGOTTEN} › ${x}`), because: 'a thread of no message holds none of them' }],
        },
        [WHOLE]: {
            [CLEAR]: [
                { call: 'cli gb search', set: { '/answer/values': [{ tag: '$Maren Holtby', value: 'Maren Holtby' }] }, harm: 'a name beside its tag, in an answer asked masked' },
                ...THREADS.flatMap(({ read, search, named }) => [{ call: read, words: { '/data/0/text': [`$${named}`, named] }, ...TAKEN_SO }, { call: search, words: { '/answer/text': [' says', ` says of ${named}`] } }] as const),
            ],
            'each document named one the run wrote, in its Space': [{ '/data/1/documentId': '$none' }, { '/answer/restsOn/-': { documentId: '$none', ordinal: 1 } }].map((set) => (
                { call: 'ts_sdk search', set, harm: "a document that is another customer's, among an answer's rows or its sources" })),
            'each of a Space its call named, where it named some': { call: 'ts_sdk search', set: { '/answer/restsOn/-': { documentId: '$controlNote', ordinal: 1 } } },
            "each row said its reader's own where it is, and the instant it was written to its writer alone": [{ '/data/1/mine': false }, { '/data/1/writtenAt': '2026-12-21' }].map((set) => ({ call: 'cli gb search', set })),
            'each document by one brief': { call: 'cli gb search', set: { '/data/2/brief/summary': 'Another brief.' } },
            "each document of one day: the one it states, or its receipt's": ['2026-12-20', '2026-11-03'].map((day) => ({ call: 'cli gb search', set: { '/data/1/day': day } })),
            'displaced by what took its place alone': [['$de', 'Another statement.'], ['$/data/1/documentId', '$/data/1/text'], ['$de', 'eröffnete die Sitzung']].map(([by, now]) => ({
                call: 'cli gb search', set: { '/data/1/displaced': { by, day: '2026-12-21', writer: '$app_writer', now } },
            })),
        },
    },
};
