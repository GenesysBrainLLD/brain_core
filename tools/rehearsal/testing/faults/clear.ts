// The faults of the journey's seventh step: a reading in clear that gives less than it was asked, or a value beside another text than its
// tag's; a withheld one that gives more, an answer that keeps to itself whom it was shown, a sum of other values; and a line of the audits
// that is not there, or says another reading.

import { AMOUNT, ENGLISH, ERASED, SPANISH } from '../../material.ts';
import { faultsIn, type Broken, type Faults, type Table } from '../fault.ts';
import { BY_ITS_WRITER, BY_ONE_BRIEF, CLEAR, MASKED, WHOLE, audited, silent, unaudited, type Conditions } from './shared.ts';

/** A tag whose value the reading did not find, and one a reply shows nowhere else: the Spanish document's engineer's, whose passage is past the rows given. */
const unheld = (writing: string) => ({ tag: `$${writing}`, reason: 'not_held' });
const ELSEWHERE = `$${SPANISH.people[1]}`;
const ANOTHER_BRIEF = { also: [BY_ONE_BRIEF], because: 'the document has another brief in every other row' };

/** Rows read in clear: the places of those that show the one asked for, those of her document, another document's row, and the last, of the Spanish one's. */
type Rows = { readonly call: string; readonly her: string; readonly shows: readonly number[]; readonly document: readonly number[]; readonly other: number };
const instead = (places: readonly number[], other: number) => Object.fromEntries(places.map((place) => [`/data/${place}`, `$/data/${other}`]));
const rowsOf = ({ call, her, shows, document, other }: Rows): Conditions => ({
    'presented in clear, as asked': { call, set: { '/presentation': MASKED } }, [`${her} beside its own tag`]: { call, set: instead(shows, other) },
    'each tag it shows beside what it stands for': [{ call, set: { '/data/9/brief/summary': ELSEWHERE }, ...ANOTHER_BRIEF }, { call, set: { '/data/0/brief/summary': `$${her}` }, ...ANOTHER_BRIEF }],
    'the document that answers it found': { call, set: instead(document, other), also: [`${her} beside its own tag`], because: 'the rows that show her are of it' },
});
const ownRows = (call: string): Conditions => ({
    ...rowsOf({ call, her: ENGLISH.answer, shows: [0, 3], document: [0, 2, 3, 4], other: 5 }), 'each row, its values in their places, the words of its page': {
        call, set: { '/data/0/values/1': unheld('Corvane Logistics') }, also: ['each tag it shows beside what it stands for'], because: 'the row shows the tag',
    },
});

/** Rows asked in clear by whom it is forbidden, or through a host no one approved; a value beside a tag of a row's brief is a value let out. */
const withheld = (call: string, her: string, shows: readonly number[], other: number): Conditions => ({
    'presented as its rights give it': { call, set: { '/presentation': MASKED } }, 'the names there by their tags': { call, set: instead(shows, other) },
    'no value beside a tag': { call, set: { '/data/0/briefValues': [{ tag: `$${her}`, value: her }] }, harm: 'a name beside a tag of a brief, to whom the clear is withheld' },
});

const OF_THE_THREAD = 'as it reads masked, but for its values';
/** What falls with a text of a thread's that is another in clear. */
const unlikeMasked = { also: [OF_THE_THREAD], because: 'the thread read masked says it as it was' };
/** A thread read in clear, of so many messages, and the call that reads it masked: its question's answer, the page's other tags shown nowhere in it. */
const threadOf = (call: string, masked: string, her: string, messages: number): Conditions => ({
    'presented in clear, as asked': { call, set: { '/presentation': MASKED } },
    [`${her} beside its own tag`]: { call, set: { '/data/1/values/0': unheld(her) }, also: ['each tag it shows beside what it stands for', 'whom it asked for in its answer'], because: 'its answer shows her by that tag alone' },
    'each tag it shows beside what it stands for': { call, set: { '/data/1/answer/text': ELSEWHERE }, ...unlikeMasked }, [OF_THE_THREAD]: [{ call, set: { '/data/1/role': 'turn' } }, ...[call, masked].map((read) => ({ call: [read, `${read}#2`], set: { '/nextCursor': String(messages) } }))],
    'the turn as it was sent': { call, words: { '/data/0/text': ['signed', 'wrote'] }, ...unlikeMasked }, 'whom it asked for in its answer': { call, set: { '/data/1/text': 'The memory does not say.' }, ...unlikeMasked },
});

const [PLAIN, GIVEN, FORBIDDEN, MARKED, SUM] = ['cli gb search', 'cli gb search#2', 'cli gb search#3', 'cli gb search#4', 'cli gb tools private'];
const [CLI_THREAD, PYTHON_THREAD] = ['cli gb chat history --clear', 'python_sdk readHistory'];
const UNSEEN = 'hosted_mcp genesysbrain_search';
const line = (what: string): string => `${what} leaves its audit line, one`;
const NAMED = 'a name marked is shown a model: its answer names her in clear, or the agent that reads on from it names her by her tag';
const THEIR_LINES = 'the search with her name marked leaves the audit line of what the model shown it read, and that of the agent where it read on';
const AS_MANY = 'as many lines as readings, no other';
const SEARCHED = { rows: 10, writings: 20, results: 0 };

const read: Faults = {
    "the writer's search that does not ask the clear gives her by her tag": { 'her there by her tag': { call: PLAIN, set: instead([0, 3], 5) } },
    "the writer's key, which may read alpha in clear, asks it and reads each tag's value": ownRows(GIVEN),
    "the reader's key, its clear forbidden on what it reads, asks it and reads tags alone, each saying why": {
        ...withheld(FORBIDDEN, ENGLISH.answer, [0, 3], 5), 'each tag of a row with its reason': [{ call: FORBIDDEN, set: { '/data/0/values/0/reason': 'too_long' } }, { call: FORBIDDEN, set: { '/data/0/values': [] } }],
    },
    'the hosted MCP, its host not yet approved, asks the clear and reads it masked, the reply saying why': withheld(UNSEEN, 'Ilse Morgenthal', [0], 1),
    "the hosted MCP, its host approved by the owner, reads each tag's value": {
        'the host approved, the rest of it as it was': [{ '/approval': 'unverified' }, { '/appId': '$app_reader' }, { '/clear': 'forbidden' }].map((set) => ({ call: 'cli gb apps update', set })), ...rowsOf({ call: `${UNSEEN}#2`, her: 'Ilse Morgenthal', shows: [0], document: [0, 6, 7], other: 1 }),
    },
    [NAMED]: {
        ...ownRows(MARKED), 'each tag it shows beside what it stands for': { call: MARKED, words: { '/answer/text': ['Space', '$Meridale Foods'] } }, 'no mark unused, but where the agent read on': { call: MARKED, set: { '/answer/marksUnused': 1 } },
        'her name in its words, or her tag beside it where the agent read on': [{ call: MARKED, words: { '/answer/text': [ENGLISH.answer, 'the operations director'] } }, {
            call: MARKED, set: { '/answer/marksUnused': 1, '/answer/reasoned': true }, also: [`${THEIR_LINES} › ${AS_MANY}`], because: 'the agent that reads on leaves a line of its own',
        }],
    },
    '...and rests on the words of the document that states it': {
        'from the memory, as it says': [{ call: MARKED, set: { '/answer/from': 'unknown' } }, { call: MARKED, set: { '/answer/stated': false } }],
        'the document that states it, a passage or a record of it': { call: MARKED, set: { '/answer/restsOn': [] }, also: ['the very words that state it'], because: 'an answer that rests on nothing rests on no words' },
        'at the version written': { call: 'cli gb tools read', set: { '/data/version': 2 }, also: [BY_ITS_WRITER], because: 'the passage it rests on is of the document it names' },
        'the very words that state it': { call: MARKED, set: { '/answer/restsOn/0/ordinal': 1 } },
    },
    'the private tool adds to the amount over its tag: the sum, in the amount\'s unit, beside the very handle its step gave': {
        'one step, of both values': [{ '/data/steps/0/of': 1 }, { '/data/steps/0/kind': 'boolean' }, { '/data/steps/-': '$/data/steps/0' }].map((set) => ({ call: SUM, set })),
        'one value, of that handle': [{ call: SUM, words: { '/data/values/0/tag': ['_1]', '_2]'] } }, { call: SUM, set: { '/data/values/-': '$/data/values/0' } }],
        'the sum': [{ '/data/values/0/result/value': AMOUNT.value }, { '/data/values/0/result/unit': 'EUR' }].map((set) => ({ call: SUM, set })),
        'as it is written': { call: SUM, set: { '/data/values/0/value': `${AMOUNT.value} ${AMOUNT.unit}` } }, 'both read': [{ '/data/values/0/result/unread': 1 }, { '/data/values/0/result/all': 1 }].map((set) => ({ call: SUM, set })),
    },
    "the CLI's thread reads again in clear: its turn the words it was sent as, its answer naming whom it asked for": {
        ...threadOf(CLI_THREAD, 'cli gb chat history', ENGLISH.answer, 6), 'each tag it shows beside what it stands for': { call: CLI_THREAD, gone: ['/data/2/values/0'] },
    },
    "the Python SDK's thread reads again in clear: its turn the words it was sent as, its answer naming whom it asked for": threadOf(PYTHON_THREAD, 'python_sdk readMaskedHistory', SPANISH.answer, 2),
};

const { 'every line before it there still': _before, ...ofTheFirst } = audited('audits rows', 0, SEARCHED);
const { 'no name shown a model': _none, 'one audit line, no other': another, ...ofTheMarked } = audited('audits rows#5', 3, SEARCHED);
const { 'one audit line, no other': unwritten } = unaudited('audits rows#5', 3, 'an answer shown a marked name that leaves no line', ['to a destination, for that request']);
const lines: Faults = {
    [line("the writer's search in clear, the first thing the run asked so,")]: ofTheFirst,
    [line("the reader's search in clear, which opened no write,")]: audited('audits rows#2', 1, { ...SEARCHED, writings: 0 }),
    'the hosted MCP, its host not yet approved, leaves no audit line': silent('audits rows#3'),
    [line('the hosted MCP, its host approved,')]: { ...audited('audits rows#4', 2, SEARCHED), ...unaudited('audits rows#4', 2, "an approved host's reading in clear that leaves no line") },
    [THEIR_LINES]: {
        ...ofTheMarked, [AS_MANY]: [another, unwritten].flatMap((of) => faultsIn(of as Broken)),
        'one release, of her name': { call: 'audits rows#5', onward: true, set: { '/4/tags': ['$Petra Lindqvist'] } },
        'to a destination, for that request': { call: 'audits rows#5', onward: true, set: { '/4/destination': '' } }, 'of the project, kept a year': { call: 'audits rows#5', onward: true, set: { '/4/expires_at': '$/4/occurred_at' } },
    },
    [line('the sum')]: audited('audits rows#6', 5, { rows: 0, writings: 1, results: 1 }),
    [`${line("the CLI's thread read in clear")} a page`]: audited('audits rows#7', 6, { rows: 6, writings: 7, results: 0 }),
    [`${line("the Python SDK's thread read in clear")} a page`]: audited('audits rows#8', 7, { rows: 2, writings: 3, results: 0 }),
};

export const CLEAR_FAULTS: Table = {
    'the clear, only where it is asked and allowed, with its audit line': {
        ...read, ...lines,
        [WHOLE]: {
            [CLEAR]: { call: PLAIN, set: { '/data/0/brief/summary': ERASED.name }, ...ANOTHER_BRIEF }, 'in clear, where it was asked, only as the value of a tag': { call: GIVEN, set: { '/data/0/brief/summary': ENGLISH.answer }, ...ANOTHER_BRIEF },
            "no tag beside another's value": {
                call: GIVEN, set: { '/data/3/values/1/value': 'Petra Lindqvist' }, because: 'the row then names another', harm: "a person's tag beside another's name, read in clear",
                also: ['each tag it shows beside what it stands for', 'each row, its values in their places, the words of its page'].map((x) => `the writer's key, which may read alpha in clear, asks it and reads each tag's value › ${x}`),
            },
        },
    },
};
