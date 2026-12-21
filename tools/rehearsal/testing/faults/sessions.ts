// The faults of the journey's fifteenth step: a shell whose line answers of another's, a key said rotated that is the old one, and a
// session, an edge token or a keychain that outlives its logout, or that another's logout ends.

import { administrationOperations, memoryOperations } from '../../steps/rights.ts';
import type { Table } from '../fault.ts';
import { callsOf, refusedOtherwise } from './rights.ts';
import { CLEAR, WHOLE, otherSession, otherSpaces, refusal } from './shared.ts';

const LOGOUT = 'her session, ended by its logout';
const ALONE = 'the logout ends that session and the edge token it minted, and no other of hers';

/** The refusal of a credential that is ended, said another, or given where it is still good. */
const notEnded = (call: string, again: number) => [{ call, set: { '/code': 'unavailable' } }, { call, set: { '/status': 403 } }, { call, again }];

/** What the step asks on a credential that is ended: the old client key, the memory; the session logged out, the memory and the administration. */
const MEMORY = memoryOperations();
const [ROTATED = [], LOGGED_OUT = []] = [callsOf([['of the memory', MEMORY]]), callsOf([['of the memory', MEMORY], ['of the administration', administrationOperations('all')]], Object.fromEntries(MEMORY.map((operation) => [operation, 1])))];

export const SESSIONS_FAULTS: Table = {
    'sessions: the shells, a key rotated, a logout': {
        "the administrator's shell answers its every line under one session": {
            'its exit': { call: 'cli gb --admin', answer: 1 }, 'her projects': { call: 'cli gb projects list', gone: ['/data/1'] }, "the project's policy": { call: 'cli gb policy get', set: { '/projectId': '$control' } },
            'its names let out on request': { call: 'cli gb policy get', set: { '/release/PERSON': 'forbidden' } },
            'its administrators, she alone': { call: 'cli gb administrators list', set: { '/data/-': '$/data/0', '/data/1/subject': '$member' } },
        },
        "the data plane's shell answers its every line on her data session": {
            'its exit': { call: 'cli gb shell', answer: 1 },
            "the project's Spaces": otherSpaces('cli gb spaces list').map(({ call, set, gone }) => ({ call, set, gone, also: ['the token answered before', 'the host she let in stands'].map((held) => `${ALONE} › ${held}`), because: 'each door is held to what the core answered' })),
            'her session': otherSession('cli gb auth status'), "the other project's Space": otherSpaces('cli gb spaces list#2', 'on_request'),
        },
        "the session's client key is rotated: the same session answers to the new key, and to the old one no more": {
            'its exit': { call: 'cli gb auth rotate-key', refuse: 'unavailable' },
            'the same session': { call: 'keychain session#2', set: { '/bearer': 'gbs_another' }, also: ['the new key answered'], because: 'there is no such session' },
            'another key': { call: 'keychain session#2', again: 1, also: ['the new key answered'], because: 'the old key is refused' },
            'the old key refused': [
                { call: 'ts_sdk getCurrentCredential', set: { '/code': 'unavailable' } }, { call: 'ts_sdk getCurrentCredential', set: { '/status': 403 } },
                { call: 'ts_sdk getCurrentCredential', answer: { kind: 'session', subject: '$owner', bound: true, expiresAt: '2026-12-21T10:10:43.840Z', sessionUse: 'data' } },
            ],
            'the new key answered': [{ call: 'ts_sdk getCurrentCredential#2', again: 1 }, ...otherSession('ts_sdk getCurrentCredential#2')], 'the CLI with it': [{ call: 'cli gb auth status#2', refuse: 'unauthorized' }, ...otherSession('cli gb auth status#2')],
        },
        'its logout ends it, and the keychain keeps it no more': {
            'refused after': notEnded('ts_sdk getCurrentCredential#3', 2), 'kept no more': { call: 'keychain session#3', again: 2 }, 'nothing of it left': { call: 'keychain gone', answer: false },
        },
        'a client key rotated away is refused every operation': refusedOtherwise(ROTATED), 'a session ended by its logout is refused every operation': refusedOtherwise(LOGGED_OUT),
        [LOGOUT]: refusal('cli gb auth status#3'),
        [`${LOGOUT}: its next step, signed in again, she has a session`]: { 'hers, of the data plane, to its end': [...otherSession('cli gb auth status#4'), { call: 'cli gb auth status#4', set: { '/expiresAt': '$later' } }] },
        [ALONE]: {
            'the token answered before': [{ call: 'edge_rest edgeListSpaces', refuse: 'unauthorized' }, ...otherSpaces('edge_rest edgeListSpaces')], 'the token refused after': [...notEnded('edge_rest edgeListSpaces#2', 1), { call: 'edge_rest edgeListIdentities', refuse: 'unavailable', onward: true }],
            'her session of the SDK stands': [{ call: 'ts_sdk getCurrentCredential#4', again: 3 }, ...otherSession('ts_sdk getCurrentCredential#4')],
            'the host she let in stands': [{ call: 'hosted_mcp genesysbrain_spaces', refuse: 'unauthorized' }, ...otherSpaces('hosted_mcp genesysbrain_spaces')],
        },
        [WHOLE]: { [CLEAR]: { call: 'cli gb projects list', set: { '/data/1/name': 'Tomasa Ferreiro' } } },
    },
};
