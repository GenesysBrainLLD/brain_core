// The faults of the journey's first two steps: the surfaces, the certificates and the profile of an installation that is not the one given,
// and people whose sessions are another's, of another plane or of another end.

import type { Table } from '../fault.ts';
import { WHOLE, inClear, links, session, type Conditions } from './shared.ts';

const EDGE = 'edge_rest getEdgeSurface';
const SAME_EDGE = 'the edge serves the surface the clients were emitted from, document for document';

/** A person's session wrong in what its sign-in, the call `login`, answered, or in what it says of itself, the call `status`. */
const signedIn = (login: string, status: string, another: string): Conditions => ({
    'a session': { call: status, set: { '/kind': 'api_key' } }, hers: { call: status, set: { '/subject': another } }, 'of the data plane': [{ call: login, set: { '/use': 'admin' } }, { call: status, set: { '/sessionUse': 'admin' } }],
    'bound to its client key': { call: status, set: { '/bound': false } }, 'still to end': [{ call: login, set: { '/expiresAt': '$later' } }, { call: [login, status], set: { '/expiresAt': '2026-12-20T09:00:00.000Z' } }],
});
const byCli = (nth: number, another: string): Conditions => signedIn(`cli gb auth login#${nth}`, `cli gb auth status#${nth}`, another);

export const ENTRANCE_FAULTS: Table = {
    'the installation answers, as a client meets it with no credential': {
        "the CLI's profile is of the installation given": {
            'the core': { call: 'cli gb profile add', set: { '/endpoint': 'https://another.example.invalid' } }, 'its environment': { call: 'cli gb profile add', set: { '/environment': 'prod' } },
            'its issuer': { call: 'cli gb profile add', set: { '/issuer': 'https://another.example.invalid' } }, "its client's id": { call: 'cli gb profile add', set: { '/clientId': 'another' } },
            'its anchor': { call: 'cli gb profile add', set: { '/anchor': '/another/anchor.json' } }, 'its default': { call: 'cli gb profile add', set: { '/default': false } },
        },
        "the installation serves every operation this checkout's surface declares for callers": { 'each reached': { call: 'cli gb describe', gone: ['/paths/~1v1~1projects'] } },
        [SAME_EDGE]: {
            answered: {
                call: EDGE, refuse: 'unavailable', onward: true, because: 'a surface not served holds nothing',
                also: ['the same document', "the installation serves every operation this checkout's surface declares for callers › each reached"],
            },
            'the same document': { call: EDGE, set: { '/info/title': 'The edge of another installation' } },
        },
        "the masker's certificates, verified by the anchor the clients hold, the same to the CLI and to the SDK": {
            'some there': { call: 'cli gb masker certificates', set: { '/certificates': [] }, also: ['the same to both'], because: 'the SDK is given them' }, 'the same to both': { call: 'ts_sdk getMaskerCertificates', gone: ['/certificates/1'] },
        },
        "the core's surface is of the checkout's version, and the CLI names itself and its own": {
            'the core of it': { call: 'cli gb describe', set: { '/info/version': '0.9.0' } }, "the CLI's": [{ call: 'cli gb --version', set: { '/version': '0.9.0' } }, { call: 'cli gb --version', set: { '/name': 'another' } }],
        },
        [WHOLE]: inClear('cli gb describe', '/info/title'),
    },
    'people sign in through the issuer': {
        'three people made at the issuer, each with a subject of her own': {
            'three subjects': ['$owner', ''].map((subject) => ({
                call: 'issuer make#2', set: { '/subject': subject }, also: ["the member's session is hers, the issuer's subject, of the data plane › hers"], because: 'her session says her own subject',
            })),
        },
        "the owner's session is hers, the issuer's subject, of the data plane": byCli(1, '$member'),
        "the member's session is hers, the issuer's subject, of the data plane": byCli(2, '$outsider'),
        "the outsider's session is hers, the issuer's subject, of the data plane": byCli(3, '$owner'),
        "the owner's session through the SDK is hers, the issuer's subject, of the data plane": signedIn('ts_sdk createSession', 'ts_sdk getCurrentCredential', '$member'),
        ...links("the owner's own SDK session", 1, session('ts_sdk getCurrentCredential#2')),
        [WHOLE]: inClear('cli gb auth login', '/stored/location'),
    },
};
