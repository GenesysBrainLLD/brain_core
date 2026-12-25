// The faults of the journey's third and fourth steps: a project, a Space, an app or a key given as another's, or with more than it was made
// with; a key that outlives who held it, or ends with another's; and a masking profile that changed where its change was refused, or that
// did not where it was made.

import { administrationOperations, memoryOperations } from '../../steps/rights.ts';
import type { Fault, Faults, Table } from '../fault.ts';
import { callsOf, refusedOtherwise } from './rights.ts';
import { WHOLE, falling, inClear, job, links, refusal, rights, session, type Conditions } from './shared.ts';

/** A list, one more in it than was made, or one, at `at`, said otherwise than its making answered it. */
const asMade = (call: string, at: number): Conditions => ({ 'those made, no other': { call, set: { '/data/-': '$/data/0' } }, 'each as its making answered': { call, set: { [`/data/${at}/createdAt`]: '$later' } } });

const CREATED = 'cli gb projects create';
const PROJECTS = "the owner's projects are the two, each listed as its making answered";

/** Each key read by its id, in the order they are made. */
const readById = Object.fromEntries(['writer', 'reader', 'closer', 'limited', 'outsider1', 'outsider2'].map((key, i) => {
    const call = `cli gb keys get#${i + 1}`;
    return [`the key ${key}, read by its id, is as it was made`, {
        'as its making answered': { call, set: { '/createdAt': '$later' } }, ...falling({
            'by its name': { call, set: { '/name': 'another' } }, ...rights(call), 'live, its end to come': [{ call, set: { '/revokedAt': '$/createdAt' } }, { call, set: { '/expiresAt': '$/createdAt' } }], 'held by its maker': { call, set: { '/heldBy': '$member' } },
        }, ['as its making answered'], 'its making answered otherwise'),
    }];
}));

const FORBIDDEN = { exit: 'forbidden', by: ['project'] };

/** What a key says of itself, its status the call `call`. */
const answersFor = (call: string): Conditions => ({
    'that key': [{ call, set: { '/keyId': '$key_closer' } }, { call, set: { '/kind': 'session' } }], 'bound to its client key': { call, set: { '/bound': false } }, 'of the project': { call, set: { '/projectId': '$control' } }, ...rights(call), 'its end': { call, set: { '/expiresAt': '$later' } },
    'what its project lets out': { call, set: { '/families/EMAIL': FORBIDDEN } },
});
const STATUSES = ['writer', 'reader', 'outsider1', 'outsider2'].map((key) => `the key ${key} answers for itself with the rights it was given`);
const ofItself = Object.fromEntries(STATUSES.map((what, i) => [what, answersFor(`cli gb auth status#${i + 1}`)]));

const ADOPT = 'cli gb keys adopt <keyId>';
const REVOKED = 'what else the outsider holds is revoked, and no key of anyone else';
const ADOPTED = `${REVOKED} › the heir as its adoption answered`;
const HEIR = "the outsider's first key, revoked by its adoption: its next step, a live key: the heir answers, with its rights";
const KEY = 'ts_sdk getCurrentCredential';
const CREDENTIAL = "the chain, on the writer's key: the credential is live, with the rights it was given and no other";
const { 'its app': _app, ...clear } = rights(KEY);
const POLICY = "the project's policy lets a person's name out to the release on request, where it did not, and changes nothing else";
const BY_POLICY = [[...STATUSES, HEIR].map((what) => `${what} › what its project lets out`), 'each key is held to the policy read before'] as const;

/** What is asked once the outsider's grant is taken back, and once her key is adopted, the other project's note written before them. */
const [OF_HERS, OF_THE_OLD] = ['her grant taken back, every operation is refused the outsider and a key she holds', 'the key the owner adopted is refused every operation'];
const ASKED = callsOf([
    ['the memory, on a key she holds', memoryOperations(), 'each'], ['the memory, on her session', memoryOperations()], ['the administration, on her session', administrationOperations('all')], ['the memory, on the key it was', memoryOperations()],
], { ingestMemory: 1 });

const made: Faults = {
    'the project is made, its maker its owner, its masking profile unset': falling({
        'its name': { call: CREATED, set: { '/name': 'another' } }, 'its maker its owner': [{ call: CREATED, set: { '/ownerId': '$outsider' } }, { call: CREATED, set: { '/role': 'admin' } }], 'no other administrator': { call: CREATED, set: { '/administrators/-': '$outsider' } },
        active: { call: CREATED, set: { '/status': 'suspended' } }, 'its records extracted': { call: CREATED, set: { '/recordExtraction': false } }, 'its masking profile unset': [{ call: CREATED, set: { '/masking/off': ['email'] } }, { call: CREATED, set: { '/masking/version': 1 } }],
    }, [`${PROJECTS} › each as its making answered`], 'the list gives it as it is'),
    [PROJECTS]: asMade('cli gb projects list', 1),
    'its three Spaces are listed by their names, no name let out to the release yet': {
        'the three, no other': { call: 'cli gb spaces list', set: { '/data/-': { spaceId: '$kept', name: 'kept', release: '$/data/0/release' } } }, 'each by its name': [{ call: 'cli gb spaces list', set: { '/data/0/name': 'beta' } }, { call: 'cli gb spaces list', set: { '/data/0/name': 'beta', '/data/1/name': 'alpha' } }],
        'no release': { call: 'cli gb spaces list', set: { '/data/2/release/PERSON': 'on_request' } },
    },
    'the member is a member of alpha, of no other Space': {
        'in alpha, alone': { call: 'cli gb members list', set: { '/data/-': { subject: '$outsider', addedBy: '$owner', addedAt: '$/data/0/addedAt' } } }, 'not in beta': { call: 'cli gb members list#2', again: 1 },
    },
    'the outsider is an administrator for a while, the owner first': {
        'the owner first': { call: 'cli gb administrators list', set: { '/data/0/role': 'admin' } }, 'the outsider an administrator': { call: 'cli gb administrators list', set: { '/data/1/subject': '$member' } },
        'no one else': { call: 'cli gb administrators list', set: { '/data/-': { subject: '$member', role: 'admin', grantedBy: '$owner', grantedAt: '$/data/1/grantedAt' } } },
    },
    'five apps listed, each of its kind; the MCP host unverified until an administrator approves it': {
        ...asMade('cli gb apps list', 2),
        ...falling({
            'each of its name and kind': [{ call: 'cli gb apps list', set: { '/data/1/kind': 'mcp_client' } }, { call: 'cli gb apps list', set: { '/data/0/name': 'reader' } }], "the limited's rate": { call: 'cli gb apps list', set: { '/data/3/limits': {} } },
        }, ['each as its making answered'], 'its making answered otherwise'),
        ...falling({
            "the host's own client": { call: 'cli gb apps get', set: { '/mcpClientId': 'https://another.example.invalid/client.json' } }, 'the host unverified': { call: 'cli gb apps get', set: { '/approval': 'approved' } },
        }, ['the host, read by its id, as it is listed'], 'it is listed otherwise'),
        'the host, read by its id, as it is listed': { call: 'cli gb apps get', set: { '/appId': '$app_writer' } },
    },
    'the six keys are listed, no other, each as its making answered': asMade('cli gb keys list', 5),
    ...readById, ...ofItself,
    'the outsider is no administrator any more, and the keys she holds end with her grant': {
        removed: { call: 'cli gb administrators remove <subject>', set: { '/removed': false } }, 'the owner alone': [{ call: 'cli gb administrators list#2', again: 1 }, { call: 'cli gb administrators list#2', set: { '/data/0/subject': '$outsider' } }], 'both her keys refused': { call: 'cli gb auth status#6', again: 4 },
    },
    [OF_HERS]: refusedOtherwise(ASKED.slice(0, 3)), [OF_THE_OLD]: refusedOtherwise(ASKED.slice(3)),
    "the owner adopts the outsider's first key: a key of her own with the same rights, the old one named and revoked": {
        'the old key named': { call: ADOPT, set: { '/replaced/keyId': '$key_outsider2' } }, 'no Space it read dropped': { call: ADOPT, set: { '/readSpacesDropped': [0] } }, ...falling({
            "the owner's": { call: ADOPT, set: { '/heldBy': '$outsider' } }, 'of the same lineage': { call: ADOPT, set: { '/lineageId': '$key_outsider2' } }, ...rights(ADOPT),
        }, [ADOPTED], 'the heir reads as it is'),
        'another key': { call: ADOPT, set: { '/keyId': '$key_outsider1' }, also: [ADOPTED, `${HEIR} › that key`], because: 'the heir is read by the id its adoption gave' },
        "live, its end the old one's": [
            { call: ADOPT, set: { '/expiresAt': '$later' }, also: [ADOPTED, `${HEIR} › its end`], because: 'the heir reads as it is' }, { call: ADOPT, set: { '/revokedAt': '$/createdAt' }, also: [ADOPTED], because: 'the heir reads as it is' },
        ],
    },
    [REVOKED]: {
        'one, the other key': { call: 'cli gb keys revoke --held-by <subject>', set: { '/revoked': 2 } }, 'both hers revoked': [{ call: 'ts_sdk getKey#7', set: { '/revokedAt': null } }, { call: 'ts_sdk getKey#7', set: { '/name': 'another' } }],
        'every other as it was made': { call: 'ts_sdk getKey#4', set: { '/revokedAt': '$/createdAt' } }, 'the heir as its adoption answered': { call: 'ts_sdk getKey#8', set: { '/revokedAt': '$/createdAt' } },
    },
    "the outsider's first key, revoked by its adoption": refusal('cli gb auth status#7'),
    [HEIR]: answersFor('cli gb auth status#8'),
    [POLICY]: {
        ...falling({ 'forbidden before': { call: 'cli gb policy get', set: { '/release/PERSON': 'on_request' } }, 'the families as they were': { call: 'cli gb policy get', set: { '/families/EMAIL': 'forbidden' } } }, ...BY_POLICY),
        'as its change answered': { call: 'cli gb policy set', set: { '/release/PERSON': 'forbidden' } },
        'on request when read': { call: 'cli gb policy get#2', set: { '/release/PERSON': 'forbidden' }, also: ['as its change answered', `${CREDENTIAL} › each name's release, its project's`], because: 'the key is held to the policy read last' },
        'every family on request': { call: 'cli gb policy get#2', set: { '/families/EMAIL': 'forbidden' }, also: ['as its change answered', 'the families as they were', `${CREDENTIAL} › each family's exit, its project's`], because: 'the key is held to the policy read last' },
    },
    'the working folder names the installation, the project, the app and the Space': {
        'its installation': { call: 'cli gb init', set: { '/endpoint': 'https://another.example.invalid' } }, 'its project': { call: 'cli gb init', set: { '/project': '$control' } }, 'its app': { call: 'cli gb init', set: { '/app': '$app_reader' } }, 'its Space': { call: 'cli gb init', set: { '/spaces/-': '$beta' } },
    },
    'the CLI says the account service of the installation, or that it has none, and keeps the account it is given': {
        'its answer, or its refusal where there is none': { call: 'cli gb account status', set: { '/service': 'https://accounts.example.invalid' } }, 'the account it keeps': { call: 'cli gb account status', set: { '/account': null } },
    },
    ...links("the writer's key", 1, {
        'its kind': { call: KEY, set: { '/kind': 'session' } }, 'bound to its client key': { call: KEY, set: { '/bound': false } }, 'its key': { call: KEY, set: { '/keyId': '$key_reader' } }, 'its app': { call: KEY, set: { '/appId': '$app_reader' } },
        'its project': { call: KEY, set: { '/projectId': '$control' } }, 'the Spaces it writes, no other': clear['the Spaces it writes'], 'the Spaces it reads, no other': clear['the Spaces it reads'], 'its operations, no other': clear['its operations'],
        'its clear': clear['its clear on request'], 'the clear of what it reads': clear['the clear of what it only reads forbidden'],
        "each family's exit, its project's": { call: KEY, set: { '/families/EMAIL': FORBIDDEN } }, "each name's release, its project's": { call: KEY, set: { '/release/PERSON': 'forbidden' } },
    }),
    ...spacesOf("the writer's key", 1),
    ...links("the owner's session in her project", 2, session(`${KEY}#2`)),
    ...spacesOf("the owner's session in her project", 2),
    "the chain, on the owner's session in her project: the project is the caller's, with her role, its masking profile as it was left": {
        listed: { call: 'ts_sdk listProjects', gone: ['/data/0'], also: ['her role', 'its masking profile'], because: 'a project not listed says neither' }, 'her role': { call: 'ts_sdk listProjects', set: { '/data/0/role': 'member' } },
        'its masking profile': { call: 'ts_sdk listProjects', set: { '/data/0/masking/off': ['email'] } },
    },
    [WHOLE]: inClear('cli gb spaces create', '/description'),
};

/** The link of the project's Spaces on a credential, `nth` of the step's. */
function spacesOf(on: string, nth: number): Faults {
    const call = `ts_sdk listSpaces#${nth}`;
    return { [`the chain, on ${on}: the project's Spaces, those it may read and no other`]: {
        answered: { call, refuse: 'unavailable', also: ['each of them, no other'], because: 'a list not answered holds none' }, 'each of them, no other': { call, set: { '/data/0/spaceId': '$kept' } },
    } };
}

/** The owner's project read with its profile set, in each of some readings. */
const profileSet = (...nth: readonly number[]): Fault => ({ call: nth.map((n) => `cli gb projects list#${n}`), set: { '/data/0/masking': { version: 1, off: ['email'] } } });
/** Whom the change is refused to, in the order it is asked: the project is read again after each. */
const REFUSED_TO = ['the member', 'the outsider', "the owner's data session by the CLI", "the owner's data session by a program that names no use", 'the owner, of a category of the floor'];
const FOLLOWED = [
    'the member changing the profile: its next step, an administrator asked: the owner changes it', 'the outsider changing the profile: its next step, an administrator asked: the owner changes it',
    "the owner changing it on her data session, by a program that names no use: its next step, the administrator's session: the owner changes it under one",
    'a category of the floor, which no profile switches off: its next step, the request fixed: a category the profile may switch off',
];

/** The owner's change, the next step of all four refusals: one wrong answer of it is wrong for the four. */
const followed: Faults = Object.fromEntries(FOLLOWED.map((what) => {
    const of = (condition: string) => ({ also: FOLLOWED.filter((other) => other !== what).map((other) => `${other} › ${condition}`), because: 'one change is the next step of the four refusals' });
    return [what, {
        'changed, as answered': [{ '/masking': { version: 0, off: [] } }, { '/projectId': '$control' }, { '/recordExtraction': false }, { '/withheld': 1 }].map((set) => ({ call: 'cli gb projects update#5', set, ...of('changed, as answered') })),
        'read so by the owner, the rest as it was': [{ '/data/0/masking': { version: 0, off: [] } }, { '/data/0/recordExtraction': false }].map((set) => ({ call: 'cli gb projects list#7', set, ...of('read so by the owner, the rest as it was') })),
        'and by the member': [{ '/data/0/masking': { version: 0, off: [] } }, { '/data/0/role': 'admin' }].map((set) => ({ call: 'cli gb projects list#8', set, ...of('and by the member') })),
    }];
}));

const profile: Faults = {
    'a note written before the change, under the profile unset, has its first stage': job('cli gb jobs get'),
    'the profile reads unset: every category masked': { unset: profileSet(1, 2, 3, 4, 5, 6) },
    ...Object.fromEntries(REFUSED_TO.map((by, i) => [`after the change refused to ${by}, the project is as it was, its profile unset`, { 'as it was': profileSet(i + 2) }])),
    "the owner on her data session, refused by the CLI before it sends: use the administrator's session": refusal('cli gb projects update#3', true),
    'the member changing the profile': refusal('cli gb projects update'), 'the outsider changing the profile': refusal('cli gb projects update#2'),
    'the owner changing it on her data session, by a program that names no use': refusal('ts_sdk updateProject'), 'a category of the floor, which no profile switches off': refusal('cli gb projects update#4'),
    ...followed,
    "the change is the project's alone: the owner's other project is as it was, its profile unset": { 'as it was': [
        { call: 'cli gb projects list#7', set: { '/data/1/masking': { version: 1, off: ['email'] } } }, { call: 'cli gb projects list#7', set: { '/data/1/recordExtraction': false } },
        { call: ['cli gb projects list', 'cli gb projects list#7'], set: { '/data/1/masking': { version: 1, off: ['email'] } } },
    ] },
    [WHOLE]: inClear('cli gb projects list#8', '/data/0/name'),
};

export const PROJECT_FAULTS: Table = { 'a project, its Spaces, its people, its apps and its keys': made, 'the masking profile, read, changed by an administrator, refused to anyone else': profile };
