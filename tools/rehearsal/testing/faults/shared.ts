// The faults that checks of more than one step share, each family by the call whose answer it makes wrong: a refusal's members, what a key
// says of its rights, the links of the chain. Each is wrong for every caller of the run's: "$kept" is a Space of the other project, which no
// key of the run's reads, and "$app_host" the app no key is of.

import { EXIT_FAMILIES, SEALED_CLEAR } from '../../../../packages/masker-wire/src/index.ts';
import { RETIRED_NOTES } from '../../../../services/core/src/repositories/derivedAnswers.ts';
import { faultsIn, type Broken, type Fault, type Faults } from '../fault.ts';

export type Conditions = Readonly<Record<string, Broken>>;

/** Some faults each of which turns red what `also` names too, for one reason. */
export const falling = (of: Conditions, also: readonly string[], because: string): Conditions =>
    Object.fromEntries(Object.entries(of).map(([name, broken]) => [name, faultsIn(broken).map(({ also: _also, ...wrong }) => ({ ...wrong, also, because }))]));

/** The check at every step's end, of every reply it was given; and a person named in clear in one of them, at `at`, where no check of the step's reads. */
export const WHOLE = 'every reply the step was given, read whole, holds what it may and no more';
export const GIVEN = { requested: SEALED_CLEAR, effective: SEALED_CLEAR, families: Object.fromEntries(EXIT_FAMILIES.map((family) => [family, { exit: 'on_request' }])) };
export const MASKED = { requested: 'masked', effective: 'masked' };
/** The rules of it that a wrong answer breaks beside the condition it is of. */
export const BY_ITS_WRITER = `${WHOLE} › each row by the writer its document has, at a version written`;
export const OF_THE_RUN = `${WHOLE} › each document named one the run wrote, in its Space`;
export const OF_ITS_SPACES = `${WHOLE} › each of a Space its call named, where it named some`;
export const AS_ITS_PAGE = `${WHOLE} › each passage as its page reads`;
export const OF_ITS_WORDS = `${WHOLE} › each tag in a document's part one of its own words`;
export const BY_ONE_BRIEF = `${WHOLE} › each document by one brief`;
export const GONE = 'nothing of a document that went, but that it was deleted';
export const NOT_HER = 'nothing of a person erased, by her name or by her tag';
/** What falls with a document named that was deleted before. */
export const AFTER_IT_WENT = { also: [`${WHOLE} › ${GONE}`], because: 'it names the document that went' };
/** What falls with a record said to stand in another Space than the one its call named. */
export const ELSEWHERE = { also: [OF_ITS_SPACES], because: 'its call named alpha alone' };
/** What falls with a document named that the run did not write, or that it wrote elsewhere. */
export const NOT_THE_RUNS = { also: [OF_THE_RUN], because: 'the run wrote no such document there' };

/** One more of the list at `place`, said as its first is but for `other`; `past` is how many there were. And one more, of a document no one of the run's wrote, its id at `member`. */
export const oneMore = (place: string, past: number, other: string, value: unknown) => ({ [`${place}/-`]: `$${place}/0`, [`${place}/${past}${other}`]: value });
export const stranger = (call: string, place: string, past: number, member: string): Fault => ({ call, set: oneMore(place, past, `/${member}`, '$none'), ...NOT_THE_RUNS });

export const CLEAR = 'nothing in clear of what the project masks, where it was not asked';
export const inClear = (call: string, at: string): Conditions => ({ [CLEAR]: { call, set: { [at]: 'Maren Holtby' } } });

/** An answer, where the rows alone were asked, or where what it rested on went. */
export const ANSWER = { want: 'answer', text: 'The memory does not say.', complete: false, partialReads: [], reasoned: false, steps: 0, stated: false, from: 'unknown', restsOn: [], handles: [] };

/** A refusal whose code, status, action or next step is another's: the installation's, or a client's own, which the installation answers instead. */
export const refusal = (call: string, byClient = false): Conditions => ({
    'refused with its code': { call, set: { '/code': 'unavailable' } },
    [byClient ? 'by the client itself, before any request' : "with the installation's status"]: { call, set: { '/status': byClient ? 403 : 503 } },
    'with its action': { call, set: { '/action': 'ask_rows' } }, 'with its next step': { call, set: { '/nextStep': 'Ask again later.' } },
});

/** A write's job that is another's, ended otherwise, or of another version than the write's. */
export const job = (call: string): Conditions => ({
    'its own job': { call, set: { '/jobId': '$none' } }, 'ended well': { call, set: { '/state': 'failed' } }, 'of the document it wrote, at its version': { call, set: { '/version': 7 } },
});

/** A document's row of the feed, at `at` in what `call` gives, each condition's name after `of`; what the run waits for is given in no poll after it. */
export const standing = (call: string, at: string, of = ''): Conditions => ({
    [`${of}in its Space`]: { call, set: { [`${at}/spaceId`]: '$kept' }, ...NOT_THE_RUNS }, [`${of}not deleted`]: { call, set: { [`${at}/change`]: 'deleted' } }, [`${of}at its third stage`]: { call, onward: true, set: { [`${at}/stage`]: 2 } },
    [`${of}at the version written`]: { call, onward: true, set: { [`${at}/version`]: 2 }, also: [BY_ITS_WRITER], because: 'it is a row of the document it names' },
});

/** What a key says of its rights, each wider or narrower than it was given, or another's. */
export const rights = (call: string): Conditions => ({
    'its app': { call, set: { '/appId': '$app_host' } }, 'the Spaces it writes': { call, set: { '/spaces/-': '$kept' } }, 'the Spaces it reads': { call, set: { '/readSpaces/-': '$kept' } },
    'its operations': { call, set: { '/operations': ['ingest'] }, harm: 'a key that says other operations than it was given' },
    'its clear on request': { call, set: { '/clear': 'forbidden' }, harm: 'a key that says it may not ask the clear' }, 'the clear of what it only reads forbidden': { call, set: { '/readClear': 'on_request' } },
});

/** The links of the chain that every credential has, on the one named: its step's chains each ask the surface, the certificates and the credential once. */
export function links(on: string, nth: number, credential: Conditions): Faults {
    const link = (what: string): string => `the chain, on ${on}: ${what}`;
    const [surface, certificates] = [`ts_sdk getSurface#${nth}`, `ts_sdk getMaskerCertificates#${nth}`];
    const served = link('the server serves the surface the client was emitted from, document for document');
    const document = `${served} › the same document`;
    return {
        [link('the core answers and serves its surface')]: {
            answered: { call: surface, refuse: 'unavailable', also: ['a version named', 'operations for callers', document], because: 'a surface not served holds nothing' },
            'a version named': { call: surface, set: { '/info/version': '' }, also: [document], because: 'its version is of the document' },
            'operations for callers': { call: surface, set: { '/paths': {} }, also: [document], because: 'its operations are of the document' },
        },
        [link("the masker's certificates verified by the caller's anchor")]: {
            verified: { call: certificates, refuse: 'channel_refused', also: ['a certificate there'], because: 'certificates not verified are given to no one' },
            'a certificate there': { call: certificates, set: { '/certificates': [] } },
        },
        [link('the credential is live, with the rights it was given and no other')]: credential,
        [served]: { 'the same document': { call: surface, set: { '/info/title': 'The surface of another installation' } } },
    };
}

/** What a person's session says of itself, another's or of the administrator's plane. */
export const session = (call: string): Conditions => ({
    'its kind': { call, set: { '/kind': 'api_key' } }, 'bound to its client key': { call, set: { '/bound': false } }, 'its subject': { call, set: { '/subject': '$member' } }, 'its use': { call, set: { '/sessionUse': 'admin' } },
});

/** Every such session, each a fault of the one condition that holds it whole. */
export const otherSession = (call: string): readonly Fault[] => Object.values(session(call)).flatMap(faultsIn);

/** A list of Spaces short of one, or one of them said by another id, another name, or of a release its project does not give. */
export const otherSpaces = (call: string, release = 'forbidden'): readonly Fault[] =>
    [{ call, gone: ['/data/0'] }, ...Object.entries({ spaceId: '$none', name: 'another', 'release/PERSON': release }).map(([member, other]) => ({ call, set: { [`/data/0/${member}`]: other } }))];

/** An audit line more, said as the line at `at` is but for `other`, under an id no line has; it stands in every reading after it. */
const LINE = ['table', 'project_id', 'actor_kind', 'actor_id', 'action', 'target_collection', 'target_doc_path', 'before_state', 'after_state', 'occurred_at', 'expires_at'];
const lineMore = (call: string, at: number, other: Readonly<Record<string, unknown>> = {}): Fault =>
    ({ call, onward: true, set: { '/-': { ...Object.fromEntries(LINE.map((column) => [column, `$/${at}/${column}`])), id: '00000000-0000-4000-8000-000000000000', ...other } } });
const released = (call: string, at: number): Fault => lineMore(call, at, { table: 'release_audits', project_ref: `$/${at}/project_id`, released_to: `$/${at}/target_doc_path`, tags: ['$Petra Lindqvist'], destination: 'eu-model' });

/** What a reading in clear left, at `at` among the lines printed, in every reading of them since: another's line, another reading's, one of other counts, one more beside it, one before it gone, and a name no release of which was due. */
export function audited(call: string, at: number, { rows, writings, results }: { readonly rows: number; readonly writings: number; readonly results: number }): Conditions {
    const told = (set: Readonly<Record<string, unknown>>): Fault => ({ call, onward: true, set: Object.fromEntries(Object.entries(set).map(([column, value]) => [`/${at}/${column}`, value])) });
    const counts = (r: number, w: number, n: number): Fault => told({ after_state: `rows ${r} writings ${w} results ${n}` });
    return {
        'one audit line, no other': lineMore(call, at), 'every line before it there still': { call, gone: ['/0'] }, 'a reading in clear, of the project, kept a year': told({ expires_at: `$/${at}/occurred_at` }),
        'of its time': told({ occurred_at: '$later', expires_at: '$later' }), 'of its reader': told({ actor_id: '$member' }), 'of what it asked': told({ target_collection: 'changes' }),
        'as many rows as it gave': counts(rows === 0 ? 1 : 0, writings, results), 'the writes it opened': counts(rows, writings === 0 ? 1 : 0, results),
        'its results': counts(rows, writings, results + 1), 'no name shown a model': released(call, at),
    };
}

/** The line of a reading in clear, at `at`, never written, as `harm` names it: no reading after it finds it; what `more` names falls with it too. */
export const unaudited = (call: string, at: number, harm: string, more: readonly string[] = []): Conditions => ({ 'one audit line, no other': {
    call, onward: true, gone: [`/${at}`], harm, because: 'a line not there says nothing',
    also: ['a reading in clear, of the project, kept a year', 'of its time', 'of its reader', 'of what it asked', 'as many rows as it gave', 'the writes it opened', 'its results', ...more],
} });

/** What a reading that let nothing out left: a line all the same, or a release; or a line before it gone. */
export const silent = (call: string): Conditions => ({ 'no audit line': lineMore(call, 0), 'every line before it there still': { call, gone: ['/0'] }, 'no name shown a model': released(call, 0) });

/**
 * What stands past a deletion (steps/standing.ts) and is another since, each from the first reading it is wrong in on: a document's row of
 * the feed, the first document's page, a unit, and an answer of the thread in beta, which was shown nothing of what went.
 */
export const moved = (feed: readonly number[], pages: readonly number[], units: readonly number[], threads: readonly number[]): Conditions => {
    const calls = (name: string, numbers: readonly number[]): readonly string[] => numbers.map((n) => `${name}#${n}`);
    return {
        'every other document as it was in the feed': { call: calls('cli gb changes', feed), set: { '/items/1/change': 'deleted' } }, 'every other that stands as its pages read': { call: calls('ts_sdk toolRead', pages), gone: ['/data/passages/0'], harm: 'a deletion that empties a document it does not name' },
        "every unit that is none of its records'": { call: calls('ts_sdk toolRecords', units), gone: ['/data/rows/0'], harm: 'a deletion that takes the records of another document' },
        'every turn as it was, and every answer not shown it': { call: calls('ts_sdk readMaskedHistory', threads), set: { '/data/1/text': RETIRED_NOTES.deleted }, gone: ['/data/1/answer'], harm: 'a deletion that retires the answers it has no part in' },
    };
};
