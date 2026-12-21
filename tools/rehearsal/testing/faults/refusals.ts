// The faults of the journey's eleventh step: each refusal said as another, and each next step that does not give the thing refused: the
// answer of another project, another's session, a document whose pages or whose words are another's.

import { KEYS } from '../../steps/project.ts';
import { administrationOperations, memoryOperations } from '../../steps/rights.ts';
import { faultsIn, type Table } from '../fault.ts';
import { callsOf, refusedOtherwise, type Listed } from './rights.ts';
import { AS_ITS_PAGE, BY_ITS_WRITER, OF_ITS_SPACES, WHOLE, audited, inClear, job, otherSession, otherSpaces, refusal, type Conditions } from './shared.ts';

const followed = (what: string, next: string): string => `${what}: its next step, ${next}`;

const [STRANGE, EXPIRED] = ['an envelope sealed to a key the masker does not hold', 'an envelope sealed long before it is sent'];
const NAMED_ANEW = followed(STRANGE, 'the certificates read again, sealed to their key: the write is taken');
const SEALED_ANEW = followed(EXPIRED, 'sealed again now: the write is taken');

/** The one write both refusals of an envelope lead to, as `other`'s check holds it too. */
const oneWrite = (other: string): Conditions => Object.fromEntries(Object.entries<Conditions[string]>({
    'the same write, its first time': [{ call: 'edge_rest ingestMemory#3', set: { '/status': 'Refused' } }, { call: 'edge_rest ingestMemory#3', set: { '/repeated': true } }], ...job('cli gb jobs get#3'),
    'read back as it was sealed': { call: 'cli gb tools read#3', words: { '/data/passages/0/text': ['Agent', 'Another'] } },
}).map(([condition, wrong]) => [condition, faultsIn(wrong).map(({ call, set, words }) => ({ call, set, words, also: [`${other} › ${condition}`], because: 'both refusals lead to one write' }))]));

/** The whole version's second write, said of another document, or of another version of it. */
const PAGE_JOB = (which: string): string => `the ${which} page of a whole version has a job of its own`;
const apart = (member: string, other: unknown, more: readonly string[] = []) =>
    ({ call: 'ts_sdk ingestMemory#3', set: { [`/${member}`]: other }, also: [`${PAGE_JOB('second')} › of the document it wrote, at its version`, ...more], because: 'its job, and what is read of it, are of the write it answered' });

const UNBOUND = 'a sign-in whose token commits to another key';

/** The operations some of a key's let it ask, in so many Spaces. */
const inSpaces = (count: number, rights?: readonly string[]): readonly string[] => Array.from({ length: count }, () => memoryOperations(rights)).flat();
const [SOME, ONE] = [KEYS.closer?.operations, KEYS.outsider1?.operations];

/** What the step asks outside each credential's rights, check by check in its order. */
const OF_KEYS: readonly Listed[] = [
    ['the writer, a Space it was not given', inSpaces(2)], ['the writer, another project', inSpaces(1), 'each'],
    ['the reader, a Space it was not given', inSpaces(1)], ['the reader, a write where it only reads', inSpaces(2, ['ingest']), 'each'], ['the reader, another project', inSpaces(1)],
    ['the closer, an operation it was not given', inSpaces(1, ['chat', 'history']), 'each'], ['the closer, a Space it was not given', inSpaces(3, SOME)], ['the closer, another project', inSpaces(1, SOME)],
    ['the heir, an operation it was not given', inSpaces(1, ['ingest', 'chat', 'history'])], ['the heir, a Space it was not given', inSpaces(3, ONE)], ['the heir, another project', inSpaces(1, ONE)],
    ['the writer, the administration', administrationOperations('all')],
];
const OF_PEOPLE: readonly Listed[] = [
    ['the member, a Space she is not of', inSpaces(2)], ['the member, the administration', administrationOperations('all'), 'each'],
    ['the owner on her data session, what the administration writes', administrationOperations('writes')], ["the owner on her administrator's session, the memory", inSpaces(1)],
];
const OF_A_KEY: readonly Listed[] = [['every operation of the memory', inSpaces(1)]];
const OF_HERS = memoryOperations(['chat', 'history']).filter((operation) => operation !== 'createConversation');
const OF_A_CONVERSATION: readonly Listed[] = [["another app's key", OF_HERS, 'each'], ['a member', OF_HERS]];
const READ: readonly Listed[] = [["another app's key", ['readChanges', 'toolRead']], ['the owner', ['readChanges', 'toolRead']]];
const LISTS = [OF_KEYS, OF_PEOPLE, OF_A_KEY, OF_A_CONVERSATION, READ];
/** The calls of each, the step's own before them counted: its three pages written, and the identities listed. */
const CALLS = callsOf(LISTS.flat(), { ingestMemory: 3, listIdentities: 1 });
const of = (lists: readonly Listed[]) => CALLS.filter(([list]) => lists.includes(list));

/** What was not published, told to each of its readers: a row of the feed, a page read by its id; and a feed that tells nothing, which shows nothing of it. */
const given = Object.fromEntries(of(READ).flatMap(([[who], [feed = '', read = '']]) => [
    [`the feed, to ${who}`, [{ call: feed, set: { '/items/0/documentId': '$unpublished', '/items/0/source': 'said' } }, { call: feed, set: { '/items': [] } }]],
    [`a read by its id, to ${who}`, { call: read, set: { '/data/passages': [{ passage: 1, text: 'Agent note' }] } }],
]));

export const REFUSALS_FAULTS: Table = {
    'a refusal of each kind, its next step followed': {
        'an app held to one request a minute: its first is answered': { 'its Space, alone': otherSpaces('cli gb spaces list') },
        'its second, past its rate': refusal('cli gb spaces list#2'),
        [followed('its second, past its rate', 'asked again after the wait, it is answered')]: { 'the same answer as the first': otherSpaces('cli gb spaces list#3') },
        'another Space under the key of the first': refusal('cli gb spaces create#2'),
        [followed('another Space under the key of the first', 'a new key: the Space is made')]: {
            'the refused one made nothing': { call: 'cli gb spaces list#4', set: { '/data/-': '$/data/3', '/data/4/spaceId': '$kept', '/data/4/name': 'epsilon' } },
            'the Space there, beside the others': { call: 'cli gb spaces create#3', set: { '/spaceId': '$delta' } },
        },
        "a person's session with no request proof": refusal('edge_rest listProjects'),
        [followed("a person's session with no request proof", 'signed as the clients sign, the same request is answered')]: { 'her projects': { call: 'cli gb projects list', gone: ['/data/1'] } },
        'an edge token at the core': refusal('edge_rest listSpaces'),
        [followed('an edge token at the core', 'at the edge, the same request is answered')]: { 'the Spaces she reads': otherSpaces('edge_rest edgeListSpaces') },
        "a person's session at the edge": refusal('edge_rest edgeListIdentities'),
        [followed("a person's session at the edge", 'at the core with its proof, the same list is answered')]: { "the identities, one of a person of the run's among them": { call: 'ts_sdk listIdentities', gone: ['/data/15'] } },
        [UNBOUND]: refusal('ts_sdk createSession'),
        [followed(UNBOUND, 'signed in again with a token of its own key: a session, hers')]: { 'a session of hers': otherSession('ts_sdk getCurrentCredential') },
        "a data operation on the administrator's session, refused by the SDK before it sends: use the data session": refusal('ts_sdk listSpaces', true),
        "a data operation on the administrator's session, by a program that names no use": refusal('ts_sdk listSpaces#2'),
        [followed("a data operation on the administrator's session, by a program that names no use", 'on the data session, the same request is answered')]: { 'the Spaces she reads': otherSpaces('ts_sdk listSpaces#3') },
        'a page sent alone while a whole version of its document is open': refusal('ts_sdk ingestMemory#2'),
        [followed('a page sent alone while a whole version of its document is open', 'sent as a page of that version, it closes it: the document reads whole')]: {
            'one document, of one version': [apart('documentId', '$en', [OF_ITS_SPACES]), apart('version', 2, [BY_ITS_WRITER])],
            'each a page of it, of two': [
                ...Object.entries({ page: 1, last_page: 1 }).map(([member, other]) => ({ call: 'cli gb tools read#2', set: { [`/data/${member}`]: other } })),
                ...([['document', '$en', [OF_ITS_SPACES, AS_ITS_PAGE]], ['version', 2, [BY_ITS_WRITER]]] as const).map(([member, other, also]) => ({ call: 'cli gb tools read#2', set: { [`/data/${member}`]: other }, also, because: 'it is a row of the document it names' })),
            ],
            'each page as it was written': { call: 'cli gb tools read#2', words: { '/data/passages/0/text': ['Thursdays', 'Fridays'] }, also: [AS_ITS_PAGE], because: 'the run keeps a page in the words it was written in' },
        },
        'what alpha holds, asked in beta alone, is none of it': {
            'no page of its document': [{ '/data/error': 'Ask again later.' }, { '/data/passages': [] }].map((set) => ({ call: 'cli gb tools read#4', set })),
            'no delivery, of those alpha gives': [
                { call: 'cli gb tools records#2', again: 1, also: [OF_ITS_SPACES], because: "the deliveries are alpha's" }, {
                    call: 'cli gb tools records', set: { '/data/rows': [] }, also: ["what alpha holds, asked in beta alone, is none of it › no history of alpha's record, named as beta's"],
                    because: 'with no record of alpha there is none to name as beta\'s',
                }, { call: 'cli gb tools records#2', set: { '/data/complete': false } },
            ],
            "no history of alpha's record, named as beta's": [{ '/data/error': 'Ask again later.' }, { '/data/rows': [] }].map((set) => ({ call: 'cli gb tools unit-history#2', set })),
        },
        "a record of alpha's, named by a call of beta alone": refusal('cli gb tools unit-history'),
        [PAGE_JOB('first')]: job('cli gb jobs get'), [PAGE_JOB('second')]: job('cli gb jobs get#2'),
        'a Space the project has not': refusal('cli gb changes'),
        [followed('a Space the project has not', 'a Space the list gives, its feed read')]: { 'what beta holds': { call: 'cli gb changes#2', set: { '/items': [] } } },
        'a project there is none of': refusal('cli gb spaces list#7'),
        [followed('a project there is none of', 'a project the list gives, its Spaces read')]: { 'its Space': otherSpaces('cli gb spaces list#8', 'on_request') },
        [STRANGE]: refusal('edge_rest ingestMemory'),
        [NAMED_ANEW]: oneWrite(SEALED_ANEW),
        [EXPIRED]: refusal('edge_rest ingestMemory#2'),
        [SEALED_ANEW]: oneWrite(NAMED_ANEW),
        'a key is refused what it was not given': refusedOtherwise(of(OF_KEYS)), 'a person is refused what neither her role nor the plane of her session gives her': refusedOtherwise(of(OF_PEOPLE)),
        "a key's bearer with no request proof": refusal('edge_rest listSpaces#2'), "a key's bearer answers no other client key": refusedOtherwise(of(OF_A_KEY)),
        'a conversation is none to anyone but its asker, who read its Space too': refusedOtherwise(of(OF_A_CONVERSATION)),
        'what its writer did not publish is given to no one else': { ...given, "a search of its words, to another app's key": [{
            call: 'cli gb search', set: { '/data/0/documentId': '$unpublished' }, also: [AS_ITS_PAGE, BY_ITS_WRITER, `${WHOLE} › each tag in a document's part one of its own words`], because: 'the row is still of the passage, and of the writer, of another document',
        }, { call: 'cli gb search', set: { '/data': [] } }] },
        "the project's identities at the edge, to a person who has no part in it": refusal('edge_rest edgeListIdentities#2'),
        "the project's Spaces at the edge, to a person who has no part in it": {
            none: [{ call: 'edge_rest edgeListSpaces#2', set: { '/data/-': { spaceId: '$alpha', name: 'alpha', release: { PERSON: 'on_request', ORGANIZATION: 'on_request', LOCATION: 'on_request' } } } }, { call: 'edge_rest edgeListSpaces#2', refuse: 'unavailable', onward: true }],
        },
        "a name marked where the project lets no person's out is shown no model": {
            "the person's name alone kept": { call: 'cli gb policy set', set: { '/release/ORGANIZATION': 'forbidden' } }, 'its mark unused': { call: 'cli gb search#2', set: { '/answer/marksUnused': 0 } },
            'her name not in its words': { call: 'cli gb search#2', words: { '/answer/text': ['$Maren Holtby', 'Maren Holtby'] } },
        },
        'the search with a name marked that the project keeps leaves its audit line, one': audited('audits rows', 10, { rows: 10, writings: 19, results: 0 }),
        'the release of names is put back as it was': { 'as it was': { call: 'cli gb policy get#2', set: { '/release/PERSON': 'forbidden' } } },
        [WHOLE]: inClear('cli gb spaces create#3', '/name'),
    },
};
