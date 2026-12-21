// The faults of the journey's tenth step: a class said otherwise by an operation's answer than by the list, or by both than the operation
// made it; a name in clear beside no tag of hers; and a request that is another's, or that stands as its closure did not leave it.

import { GERMAN, SPANISH } from '../../material.ts';
import type { Fault, Table } from '../fault.ts';
import { GIVEN, MASKED, WHOLE, audited, inClear, refusal, silent, type Conditions } from './shared.ts';

/** The documents' people, and the place of each in a list of the identities whole. */
const [ILSE, JONAS, TOMASA, ANDRES] = [...GERMAN.people, ...SPANISH.people] as [string, string, string, string];
const [M, W, F, A] = [15, 13, 17, 2];
const list = (nth: number): string => `cli gb identities list#${nth}`;

const ID = (name: string): string => `$the identity of ${name}`;
const CLASS = { root: ID('Maren Holtby'), type: 'PERSON', members: [ID('Maren Holtby')] };

/** What an operation answers of the classes it named: one short of a member, or of another root; one more; one of no persons; a link of one of them refused, between `pair`. */
const answered = (call: string, pair: readonly [string, string]): Conditions => ({
    'as answered': [{ call, gone: ['/classes/0/members/0'] }, { call, set: { '/classes/0/root': CLASS.root } }], 'those classes alone': { call, set: { '/classes/-': CLASS } },
    'each of persons': { call, set: { '/classes/0/type': 'ORGANIZATION' } }, 'a link refused between two of them alone': { call, set: { '/refused/-': { identity: ID(pair[0]), other: ID(pair[1]), version: 1, reason: 'veto' } } },
});

/** The class a row of a list says: the row not there, of another root, or with a member of the class of the row at `apart`. */
const read = (call: string, at: number, apart: number): readonly Fault[] =>
    [{ call, gone: [`/data/${at}`] }, { call, set: { [`/data/${at}/root`]: CLASS.root } }, { call, set: { [`/data/${at}/members/-`]: `$/data/${apart}/identity` } }];

/** The classes an operation left, as it answers them and as the `nth` list reads them, that list older than the answer. */
const stands = (call: string, pair: readonly [string, string], nth: number, at: number, apart: number): Conditions => ({
    ...answered(call, pair), 'as the list reads': read(list(nth), at, apart), 'at its generation or one after it': { call: list(nth), set: { '/generation': 0 } },
});

/** A request said another's: each member of it that a check holds, made other. */
const request = (call: string, at: string, { state, other, ...more }: Readonly<Record<string, unknown>>): readonly Fault[] =>
    Object.entries({ state, kind: 'account', identity: CLASS.root, other: other ?? CLASS.root, ...more }).map(([member, value]) => ({ call, set: { [`${at}/${member}`]: value } }));

const beside = (at: number) => ({ call: list(6), gone: [`/data/${at}/values`], also: ['each tag it shows beside what it stands for'], because: 'her own row shows her tag' });

const REQUESTS = "an end user's erasure request and a member's veto request stand open, to each asker and to the administrators, the oldest first";

export const IDENTITIES_FAULTS: Table = {
    "identities, a person's requests, and the edge's REST plane": {
        "the project's people are listed as persons, each once, in a class of her own with its members, the same in pages of five": {
            'each identity as its tag says it': { call: list(1), set: { [`/data/${A}/type`]: 'ORGANIZATION' } },
            'each of them by her own': { call: list(1), set: { [`/data/${A}/type`]: 'ORGANIZATION' }, words: { [`/data/${A}/tag`]: ['PERSON', 'ORGANIZATION'] } },
            'each apart from the others': read(list(1), A, F).slice(1), 'the same in pages of five': { call: list(3), gone: ['/data/0'] },
            'each in a document, a passage and a writing at the least': ['documents', 'passages', 'writings'].map((count) => ({ call: list(1), set: { [`/data/${A}/${count}`]: 0 } })),
            'five a page at the most': { call: list(2), set: { '/data/-': '$/data/0' }, also: ['the same in pages of five'], because: 'a row told twice is in no set of them' },
        },
        "the owner's list of the identities in clear leaves its audit line, one": audited('audits rows', 9, { rows: 18, writings: 24, results: 0 }),
        'the owner reads them in clear, each name beside its own tag': {
            'presented in clear, as asked': { call: list(6), set: { '/presentation': MASKED } },
            'Ilse Morgenthal beside its own tag': beside(M), 'Jonas Weber beside its own tag': beside(W), 'Tomasa Ferreiro beside its own tag': beside(F), 'Andrés Paredes beside its own tag': beside(A),
            'each tag it shows beside what it stands for': { call: list(6), gone: ['/data/1/values'] },
        },
        'two identities an administrator links are one class, the others apart': stands('cli gb identities link <identity> <other>', [ILSE, JONAS], 7, W, A),
        'the class unmerged, its members are apart again': stands('cli gb identities unmerge#2', [TOMASA, ANDRES], 10, M, W),
        'the parted member linked to a third is of one class with it, the first apart': stands('cli gb identities link <identity> <other>#2', [JONAS, TOMASA], 11, F, M),
        'the unmerge removed, the two it parted are told in the classes they stand in': answered('cli gb identities remove-unmerge', [JONAS, TOMASA]),
        'a link that would join through a third the two an unmerge parted': refusal('cli gb identities link <identity> <other>#3'),
        'a link that would join through a third the two an unmerge parted: its next step, the unmerge removed: the same link stands, the three one class': {
            ...answered('cli gb identities link <identity> <other>#4', [ILSE, TOMASA]), 'as the list reads': [{ call: list(13), again: 11 }, ...read(list(13), M, A)],
        },
        'two identities an administrator vetoes stay apart': stands('cli gb identities veto <identity> <other>', [ILSE, JONAS], 14, A, M),
        'the veto holds: a link that would join the vetoed pair through their classes is refused, the classes as they were': {
            refused: { call: 'cli gb identities link <identity> <other>#5', set: { '/code': 'link_type' } }, 'as they were': read(list(15), A, M),
        },
        [REQUESTS]: {
            'the erasure, as answered': request('cli gb requests erasure <identity>', '', { state: 'done' }), 'the veto, as answered': request('cli gb requests veto <identity> <other>', '', { state: 'done' }),
            'the erasure, as its asker reads it': request('cli gb requests get <requestId>', '', { state: 'done', requestId: '$none' }), 'the two listed, no other': { call: 'cli gb requests list', set: { '/data/-': '$/data/0' } },
            'the oldest first': [...request('cli gb requests list', '/data/0', { state: 'done', requestId: '$none' }), ...request('cli gb requests list', '/data/1', { state: 'refused', requestId: '$none' })],
            "the first the end user's": Object.entries({ kind: 'member', id: '$none', appId: '$app_reader' }).map(([member, other]) => ({ call: 'cli gb requests list', set: { [`/data/0/askedBy/${member}`]: other } })),
            "the second the member's": Object.entries({ kind: 'end_user', id: '$owner' }).map(([member, other]) => ({ call: 'cli gb requests list', set: { [`/data/1/askedBy/${member}`]: other } })),
        },
        "an end user is her own app's alone, and a request is read by its asker alone": {
            "another app's key, in her name": [{ call: 'ts_sdk askErasure', refuse: 'person_request_not_found' }, { call: 'ts_sdk getPersonRequest', refuse: 'person_request_not_found' }],
            'a member, of her request': { call: 'ts_sdk getPersonRequest#2', answer: { requestId: `req_${'0'.repeat(24)}`, kind: 'erasure', identity: CLASS.root, other: null, state: 'open', askedAt: '2026-12-21T09:00:00.000Z', closedAt: null } },
            "she, of the member's": { call: 'ts_sdk getPersonRequest#3', refuse: 'end_user_not_found' },
        },
        'each closed as the administrator closed it, none open, each asker reading hers so': {
            'the erasure refused': request('cli gb requests close <requestId>', '', { state: 'done', requestId: '$none' }), 'the veto done': request('cli gb requests close <requestId>#2', '', { state: 'refused', requestId: '$none' }),
            'none open': { call: 'cli gb requests list#2', again: 1 }, 'the end user reads hers refused': { call: 'cli gb requests get <requestId>#2', again: 1 }, 'the member reads hers done': { call: 'cli gb requests get <requestId>#3', set: { '/state': 'open' } },
        },
        'the end user deleted, no request is read in her name': { 'she is found no more': { call: 'cli gb requests get <requestId>#4', again: 2 } },
        'no request and no closure changed the identities: each listed, its class as the administrator left it': { 'as they were': read(list(16), A, M) },
        "the edge's REST plane, on the owner's edge token, lists the identities the core does, masked": {
            answered: { call: 'edge_rest edgeListIdentities', refuse: 'unavailable', onward: true, also: ['the same, each with its class'], because: 'a list not answered holds none' },
            'the same, each with its class': [{ call: 'edge_rest edgeListIdentities', gone: ['/data/0'] }, { call: 'edge_rest edgeListIdentities', set: { '/data/0/root': CLASS.root } }],
        },
        'what she read of them masked, at the core and at the edge, leaves no audit line': silent('audits rows#2'),
        [WHOLE]: {
            ...inClear('cli gb auth edge-token', '/stored/location'), 'presented masked, where it was not asked': { call: 'edge_rest edgeListIdentities', set: { '/presentation': GIVEN } },
            "no tag beside another's value": { call: list(6), set: { '/data/1/values/1': { tag: '$/data/1/tag', value: 'Maren Holtby' } } },
        },
    },
};
