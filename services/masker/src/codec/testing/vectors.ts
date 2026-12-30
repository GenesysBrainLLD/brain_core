// TEST MATERIAL ONLY. The writer of services/masker/src/codec/vectors.json, the vectors every implementation of gbc/1 is held to
// (docs/architecture/formats/codec.md, "The vectors"): the codec's suite (codec/gbc1.test.ts), the reader written from the text alone
// (codec/testing/formsReader.ts) and any client that holds the key. Deterministic: the keys and the nonces are fixed, so that a run
// writes the same bytes. The positive vectors are sealed by the codec and given stage by stage; the accepted and the negative ones are
// contents built byte by byte (testing/raw.ts) and sealed with a valid tag, so that what refuses a negative one is the parser, never the
// AEAD, unless the AEAD is what the vector holds. Each outcome is declared here, and a run stops where the codec meets another.
// Usage: tools/node services/masker/src/codec/testing/vectors.ts

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { invokedAsScript } from '../../../../../tools/script.ts';
import type { FamilyDictionary } from '../../entities.ts';
import {
    CodecRefused, MAX_EPOCH, MAX_PIECES, OBJECT_KIND, associatedData, openContent, openFamilyDictionary, openFamilyRegistry, openRegistryValue,
    openComputationResult, openReleasedAnswer, sealComputationResult, sealFamilyDictionary, sealRegistryValue, sealReleasedAnswer, subKey, type CodecCode,
    type FamilyContext, type ObjectKind, type Random, type Scope, type WriteShape,
} from '../gbc1.ts';
import type { ComputationResult } from '../result.ts';
import type { ReleasedTail } from '../../../../../packages/seal/src/frame.ts';
import {
    DETECTED, ENTITY, FAMILY, OTHER_EPOCH_KEY, RUN, SCOPE, TEST_EPOCH_KEY, TYPE_CODE, WIDTH, entry, formsHead, hex, leb, nonceOf, occurrence, pairs, run,
    sealWith, slot, toHex,
} from './raw.ts';

/** Where the vectors are written: the codec's vectors.json, which docs/architecture/formats/codec.md names. */
export const VECTORS_FILE = join(import.meta.dirname, '..', 'vectors.json');

type Json = Record<string, unknown>;
type Kind = 1 | 2 | 5 | 6 | 7;

/** The fixed nonces: the a series for the positive vectors, the b series for a computation's results, the c series for every other. */
class Series {
    readonly #first: number;
    #next = 1;
    constructor(first: number) {
        this.#first = first;
    }
    draw(): Uint8Array {
        return nonceOf(this.#first, this.#next++);
    }
    /** A source of the series' next nonces that keeps what it drew, a vector's `nonces`. */
    random(): Random & { readonly drawn: Uint8Array[] } {
        const drawn: Uint8Array[] = [];
        return Object.assign((bytes: number) => {
            if (bytes !== 12) throw new Error(`vectors: a draw of ${bytes} bytes`);
            const n = this.draw();
            drawn.push(n);
            return n;
        }, { drawn });
    }
}

const fail = (what: string): never => { throw new Error(`vectors: ${what}`); };

/** A string of exactly `bytes` bytes of ASCII: `seed` written again and again, cut there. */
function ascii(seed: string, bytes: number): string {
    const out = seed.repeat(Math.ceil(bytes / seed.length)).slice(0, bytes);
    if (!/^[\x20-\x7e]*$/.test(out) || Buffer.byteLength(out) !== bytes) fail(`not ${bytes} bytes of ASCII`);
    return out;
}

const cp = (...points: number[]): string => String.fromCodePoint(...points);

// ---------------------------------------------------------------- the material

const ORLA = '1a1a1a1a1a1a1a1a';
const BRENNICK = '2b2b2b2b2b2b2b2b';
const ORLA_URL = '3c3c3c3c3c3c3c3c';
const KETTERING = '4d4d4d4d4d4d4d4d';
const ORLA_MAIL = '6f6f6f6f6f6f6f6f';
const ORLA_PHONE = '7a7a7a7a7a7a7a7a';
const ORLA_CODE = '8b8b8b8b8b8b8b8b';
const BRENNICK_SITE = '9c9c9c9c9c9c9c9c';

const tag = (id: string, type: WriteShape['names'][number]['type'], stands: number) => ({ id, type, stands });
const counters = (type: WriteShape['tier3'][number]['type'], first: number, last: number) => ({ type, first, last });
const writeShape = (names: WriteShape['names'], tier3: WriteShape['tier3'], page: boolean): WriteShape => ({ names, tier3, page });

// ---------------------------------------------------------------- the positive vectors

/** Each piece of a vector, stage by stage: its sub-key, its associated data, its plaintext and its blob; a family's pieces name their kind. */
function stages(kind: ObjectKind, epoch: number, context: Scope, blobs: readonly Uint8Array[], kinds?: readonly (2 | 5)[]): Json[] {
    return blobs.map((blob, i) => {
        const own = (kinds?.[i] ?? kind) as ObjectKind;
        const piece = kind === 2 ? { number: i + 1, count: blobs.length } : undefined;
        return {
            ...(kinds === undefined ? {} : { kind: kinds[i] }),
            subkey: toHex(subKey(TEST_EPOCH_KEY, own, epoch)), aad: toHex(associatedData(own, epoch, context, piece)),
            plaintext: toHex(openContent(TEST_EPOCH_KEY, own, context, blob, piece)), blob: toHex(blob),
        };
    });
}

const named = (name: string, note: string | undefined): Json => ({ name, ...(note === undefined ? {} : { note }) });

function registryValue(a: Series, name: string, note: string | undefined, value: string, epoch = 0): Json {
    const random = a.random();
    const blob = sealRegistryValue(TEST_EPOCH_KEY, epoch, ENTITY, value, random);
    if (openRegistryValue(TEST_EPOCH_KEY, ENTITY, blob) !== value) fail(`${name} does not open`);
    return { ...named(name, note), kind: 1, key: 'test', epoch, context: ENTITY, content: { value }, nonces: random.drawn.map(toHex), pieces: stages(1, epoch, ENTITY, [blob]) };
}

/**
 * A released answer a chat's thread keeps (kind 7), bound to the answer's id, its conversation, its turn, its owner and the families it
 * showed: a frame of its released place alone, its origin, its completeness, its total, its text in its slot of 8,192 bytes and a byte for
 * each candidate it picks or not (docs/architecture/formats/client.md).
 */
const RELEASED = {
    ...SCOPE, family: 'b'.repeat(32), conversation: `conv_${'c'.repeat(24)}`, message: `0${'d'.repeat(31)}`, owner: `app:app_${'e'.repeat(24)}`,
    families: ['PERSON', 'ORGANIZATION'] as const,
};

function releasedAnswer(a: Series, name: string, note: string | undefined, tail: ReleasedTail): Json {
    const random = a.random();
    const blob = sealReleasedAnswer(TEST_EPOCH_KEY, 0, RELEASED, tail, random);
    if (!isDeepStrictEqual(openReleasedAnswer(TEST_EPOCH_KEY, RELEASED, blob), tail)) fail(`${name} does not open`);
    return { ...named(name, note), kind: 7, key: 'test', epoch: 0, context: RELEASED, content: tail, nonces: random.drawn.map(toHex), pieces: stages(7, 0, RELEASED, [blob]) };
}

/** A vector, and the blobs it holds, which other vectors are made of. */
type Sealed = { readonly vector: Json; readonly blobs: Uint8Array[] };

/** A family's dictionary sealed in its shape; its content in the one order the codec gives back, which opening it is checked to give. */
function family(a: Series, name: string, note: string | undefined, shape: WriteShape, content: FamilyDictionary, capBytes?: number): Sealed {
    const random = a.random();
    const blobs = sealFamilyDictionary(TEST_EPOCH_KEY, 0, FAMILY, content, shape, random, capBytes);
    if (!isDeepStrictEqual(openFamilyDictionary(TEST_EPOCH_KEY, FAMILY, blobs), { ...content, shape })) fail(`${name} does not open to its content and shape`);
    const formsPieces = openContent(TEST_EPOCH_KEY, OBJECT_KIND.familyForms, FAMILY, blobs[0] as Uint8Array, { number: 1, count: blobs.length })[1] as number;
    return {
        vector: {
            ...named(name, note), kind: 2, key: 'test', epoch: 0, context: FAMILY, shape, content, ...(capBytes === undefined ? {} : { capBytes }),
            nonces: random.drawn.map(toHex), pieces: stages(2, 0, FAMILY, blobs, blobs.map((_, i) => (i < formsPieces ? 5 : 2))),
        },
        blobs,
    };
}

/** The shape the vectors of one shape share: a page's write of a person standing twice, an e-mail, a domain, two amounts and an address. */
const ONE_SHAPE = writeShape([tag(ORLA, 'PERSON', 2), tag(ORLA_MAIL, 'EMAIL', 1), tag(BRENNICK_SITE, 'DOMAIN', 1)],
    [counters('AMOUNT', 1, 2), counters('ADDRESS', 1, 1)], true);

/** The page's registry most vectors are made of: a person of three surfaces standing four times, a company, a writing in a URL, a place, an e-mail. */
const REGISTRY_SHAPE = writeShape([tag(ORLA, 'PERSON', 4), tag(BRENNICK, 'ORGANIZATION', 1), tag(ORLA_URL, 'PERSON', 1), tag(KETTERING, 'LOCATION', 1),
    tag(ORLA_MAIL, 'EMAIL', 1)], [counters('AMOUNT', 1, 1)], true);
const REGISTRY: FamilyDictionary = {
    tier3: [{ type: 'AMOUNT', counter: 1, value: '$40.00' }],
    forms: [{ id: ORLA, form: 'Orla Fenwick' }, { id: ORLA, form: 'Fenwick' }, { id: ORLA, form: 'ORLA FENWICK' }, { id: BRENNICK, form: 'Brennick Foundry' },
        { id: ORLA_URL, form: 'orla-fenwick' }, { id: KETTERING, form: 'Kettering Vale' }, { id: ORLA_MAIL, form: 'orla@brennick.example' }],
    occurrences: [{ id: ORLA, place: 0, linked: false, detected: 'PERSON' }, { id: ORLA, place: 1, linked: true, detected: 'PERSON' },
        { id: ORLA, place: 2, linked: false, detected: 'ORGANIZATION' }, { id: ORLA, place: 1, linked: true, detected: 'PERSON' },
        { id: BRENNICK, place: 0, linked: false, detected: 'ORGANIZATION' }, { id: ORLA_URL, place: 0, linked: false, detected: 'PERSON' },
        { id: KETTERING, place: 0, linked: false, detected: 'LOCATION' }, { id: ORLA_MAIL, place: 0, linked: false, detected: null }],
    urlWritings: [{ writing: ORLA_URL, inPlaceOf: ORLA }],
};

function positives(a: Series): { readonly list: Json[]; readonly registry: Uint8Array[] } {
    const list: Json[] = [];
    // A registry value (kind 1): one slot of 1,024 bytes whatever the canonical, so every blob is 1,059 bytes.
    list.push(registryValue(a, 'registry value', undefined, 'orla fenwick'));
    list.push(registryValue(a, 'registry value of one byte', 'its mark 1, then the byte and 1,023 zeros', 'o'));
    list.push(registryValue(a, 'registry value of exactly 1,024 bytes', 'the most of any value: its mark 0x0400 and no zero after it',
        ascii('brennick foundry and partners of kettering vale ', 1024)));
    list.push(registryValue(a, 'registry value, not ASCII', 'two-, three- and four-byte UTF-8', `jos${cp(0xe9)} mu${cp(0xf1)}oz ${cp(0x6771, 0x4eac)} ${cp(0x1f642)}`));
    list.push(registryValue(a, 'registry value of exactly 1,024 bytes beyond ASCII', '510 characters of two bytes and one of four: 511 characters, 1,024 bytes',
        `${cp(0xe9).repeat(510)}${cp(0x1f642)}`));
    list.push(registryValue(a, 'registry value at the largest epoch', 'the header\'s epoch 0x7fffffff', 'orla fenwick', MAX_EPOCH));
    // A released answer (kind 7): a frame of its released place alone, its text in one slot of 8,192 bytes whatever its length.
    list.push(releasedAnswer(a, 'released answer', 'from the memory, whole, resting on its first row of two and its handle', {
        from: 'memory', complete: true, total: 0, text: 'Orla Fenwick signed the lease of the Kettering Vale works.', picks: { rows: [true, false], reads: [], units: [], handles: [true] },
    }));
    list.push(releasedAnswer(a, 'released answer from what its model knows', 'resting on no row', {
        from: 'knowledge', complete: false, total: 0, text: `Jos${cp(0xe9)} Mu${cp(0xf1)}oz is a painter.`, picks: { rows: [false], reads: [], units: [], handles: [] },
    }));
    // A family's dictionary (kinds 5 and 2).
    list.push(family(a, 'the empty page dictionary', 'a page\'s write with no tag: its forms part\'s head alone -- 0x10, one piece, the flag of a page, no entry --, and no values part',
        writeShape([], [], true), { tier3: [], forms: [] }).vector);
    list.push(family(a, 'the empty dictionary of a derived write', 'its flags 0: no registry', writeShape([], [], false), { tier3: [], forms: [] }).vector);
    list.push(family(a, 'a page with values only', 'no tag with an id: the forms\' head alone, then a piece of values, an amount\'s run of two counters and a date of birth\'s of one',
        writeShape([], [counters('AMOUNT', 1, 2), counters('DOB', 1, 1)], true),
        { tier3: [{ type: 'AMOUNT', counter: 1, value: '$1,250.75' }, { type: 'AMOUNT', counter: 2, value: '$95' }, { type: 'DOB', counter: 1, value: '14 March 1985' }], forms: [] }).vector);
    list.push(family(a, 'a page\'s values with a hole', 'counter 3 holds no value: its slot\'s mark 0 and zeros, in its place', writeShape([], [counters('AMOUNT', 1, 4)], true),
        { tier3: [{ type: 'AMOUNT', counter: 1, value: '$5' }, { type: 'AMOUNT', counter: 2, value: '$95' }, { type: 'AMOUNT', counter: 4, value: '$1,250.75' }], forms: [] }).vector);
    const registry = family(a, 'a page\'s registry', 'each tag\'s occurrences in the order it stands -- the place of the surface that stood there, the type its reading detected: a person\'s, '
        + 'an organization\'s for its capitals, a location\'s, an e-mail\'s none --, and the coreference\'s mark; a writing in a URL in place of another identity; '
        + 'a person standing four times with three surfaces, its fourth slot none', REGISTRY_SHAPE, REGISTRY);
    list.push(registry.vector);
    list.push(family(a, 'every surface of an entity', 'a page\'s person of three surfaces, each held in the order the write gave them, its first its form to show, an occurrence at each',
        writeShape([tag(ORLA, 'PERSON', 3)], [], true), {
            tier3: [], forms: [{ id: ORLA, form: 'Orla Fenwick' }, { id: ORLA, form: 'Fenwick' }, { id: ORLA, form: 'ORLA FENWICK' }],
            occurrences: [{ id: ORLA, place: 0, linked: false, detected: 'PERSON' }, { id: ORLA, place: 1, linked: true, detected: 'PERSON' },
                { id: ORLA, place: 2, linked: false, detected: 'ORGANIZATION' }],
        }).vector);
    list.push(family(a, 'an entity standing more times than it has surfaces', 'five standings and one surface: four slots of none after it, every occurrence at its place 0',
        writeShape([tag(BRENNICK, 'ORGANIZATION', 5)], [], true), {
            tier3: [], forms: [{ id: BRENNICK, form: 'Brennick Foundry' }],
            occurrences: Array.from({ length: 5 }, (_, k) => ({ id: BRENNICK, place: 0, linked: k > 0, detected: 'ORGANIZATION' as const })),
        }).vector);
    list.push(family(a, 'a surface of each type and a value of each Tier 3 type', 'each slot at its family\'s cap: a person\'s and a location\'s 64 bytes, an organization\'s, a phone\'s '
        + 'and an identifier\'s 128, an e-mail\'s and a domain\'s 256; an amount and a date of birth 64, an address 128',
        writeShape([tag(ORLA, 'PERSON', 1), tag(BRENNICK, 'ORGANIZATION', 1), tag(KETTERING, 'LOCATION', 1), tag(ORLA_MAIL, 'EMAIL', 1), tag(ORLA_PHONE, 'PHONE', 1),
            tag(ORLA_CODE, 'IDENTIFIER', 1), tag(BRENNICK_SITE, 'DOMAIN', 1)], [counters('AMOUNT', 1, 1), counters('ADDRESS', 1, 1), counters('DOB', 1, 1)], false), {
            tier3: [{ type: 'AMOUNT', counter: 1, value: '$1,250.75' }, { type: 'ADDRESS', counter: 1, value: '742 Evergreen Terrace, Springfield, IL 62704' },
                { type: 'DOB', counter: 1, value: '14 March 1985' }],
            forms: [{ id: ORLA, form: 'Orla Fenwick' }, { id: BRENNICK, form: 'Brennick Foundry' }, { id: KETTERING, form: 'Kettering Vale' },
                { id: ORLA_MAIL, form: 'orla@brennick.example' }, { id: ORLA_PHONE, form: '+44 20 7946 0958' }, { id: ORLA_CODE, form: 'GB-4471-0093-K' },
                { id: BRENNICK_SITE, form: 'brennick.example' }],
        }).vector);
    list.push(family(a, 'a surface and a Tier 3 value past their caps', 'a surface past a person\'s 64 bytes and an address past 128, each held too_long: its mark 0xffff, its bytes '
        + 'zeros, null when opened; the other surface and the other address held',
        writeShape([tag(ORLA, 'PERSON', 2)], [counters('ADDRESS', 1, 2)], true), {
            tier3: [{ type: 'ADDRESS', counter: 1, value: null }, { type: 'ADDRESS', counter: 2, value: '1 Mill Lane, Leeds LS1 4AB' }],
            forms: [{ id: ORLA, form: 'Orla Fenwick' }, { id: ORLA, form: null }],
            occurrences: [{ id: ORLA, place: 0, linked: false, detected: 'PERSON' }, { id: ORLA, place: 1, linked: true, detected: 'PERSON' }],
        }).vector);
    list.push(family(a, 'a page\'s names past their caps and the words they write short', 'a person\'s surface past 64 bytes writing short its canonical\'s words '
        + 'at the places 0 and 2: its mark 0xffff, then 0xa0 and zeros; an organization\'s past 128 at the place 511 alone, the last bit of its first 64 bytes, the '
        + '64 after them zeros; a location\'s past 64 writing none short, zeros, opened with no places', writeShape([tag(ORLA, 'PERSON', 2),
        tag(BRENNICK, 'ORGANIZATION', 1), tag(KETTERING, 'LOCATION', 1)], [], true), {
        tier3: [], forms: [{ id: ORLA, form: 'Orla Fenwick' }, { id: ORLA, form: null, short: [0, 2] }, { id: BRENNICK, form: null, short: [511] }, { id: KETTERING, form: null }],
        occurrences: [{ id: ORLA, place: 0, linked: false, detected: 'PERSON' }, { id: ORLA, place: 1, linked: true, detected: 'PERSON' },
            { id: BRENNICK, place: 0, linked: false, detected: 'ORGANIZATION' }, { id: KETTERING, place: 0, linked: false, detected: 'LOCATION' }],
    }).vector);
    list.push(family(a, 'one shape, its values short', 'the shape of the vector after it, every value a few bytes long: blobs of the same lengths', ONE_SHAPE, {
        tier3: [{ type: 'AMOUNT', counter: 1, value: '$5' }, { type: 'AMOUNT', counter: 2, value: '$95' }, { type: 'ADDRESS', counter: 1, value: '1 Mill Lane' }],
        forms: [{ id: ORLA, form: 'Orla Fenwick' }, { id: ORLA, form: 'Fenwick' }, { id: ORLA_MAIL, form: 'o@b.example' }, { id: BRENNICK_SITE, form: 'b.example' }],
        occurrences: [{ id: ORLA, place: 0, linked: false, detected: 'PERSON' }, { id: ORLA, place: 1, linked: true, detected: 'PERSON' },
            { id: ORLA_MAIL, place: 0, linked: false, detected: null }, { id: BRENNICK_SITE, place: 0, linked: false, detected: null }],
    }).vector);
    list.push(family(a, 'one shape, its values at and past their caps', 'the shape of the vector before it: a surface and an amount at their caps, an e-mail at its 256 bytes, a '
        + 'surface, a domain, an amount and an address past theirs, held too_long, and two pairs: blobs of the same lengths', ONE_SHAPE, {
        tier3: [{ type: 'AMOUNT', counter: 1, value: null }, { type: 'AMOUNT', counter: 2, value: ascii('$1,234,567,890.12 ', 64) }, { type: 'ADDRESS', counter: 1, value: null }],
        forms: [{ id: ORLA, form: ascii('Orla Fenwick of Kettering Vale ', 64) }, { id: ORLA, form: null }, { id: ORLA_MAIL, form: `${ascii('orla.fenwick.', 239)}@brennick.example` },
            { id: BRENNICK_SITE, form: null }],
        occurrences: [{ id: ORLA, place: 1, linked: false, detected: 'ORGANIZATION' }, { id: ORLA, place: 0, linked: true, detected: 'LOCATION' },
            { id: ORLA_MAIL, place: 0, linked: false, detected: null }, { id: BRENNICK_SITE, place: 0, linked: false, detected: null }],
        urlWritings: [{ writing: ORLA, inPlaceOf: ORLA_MAIL }, { writing: ORLA, inPlaceOf: BRENNICK_SITE }],
    }).vector);
    list.push(family(a, 'forms and values each in several pieces, at a cap of 129 bytes', 'pieces of 96 bytes of content, every piece full but its part\'s last, slots cut across '
        + 'pieces: the forms four pieces, the first counting them, then the values three', writeShape([tag(ORLA, 'PERSON', 2), tag(BRENNICK, 'ORGANIZATION', 1)],
        [counters('AMOUNT', 1, 3)], true), {
        tier3: [{ type: 'AMOUNT', counter: 1, value: '$40.00' }, { type: 'AMOUNT', counter: 2, value: '$1,250.75' }, { type: 'AMOUNT', counter: 3, value: '$95' }],
        forms: [{ id: ORLA, form: 'Orla Fenwick' }, { id: ORLA, form: 'Fenwick' }, { id: BRENNICK, form: 'Brennick Foundry' }],
        occurrences: [{ id: ORLA, place: 0, linked: false, detected: 'PERSON' }, { id: ORLA, place: 1, linked: true, detected: 'PERSON' },
            { id: BRENNICK, place: 0, linked: false, detected: 'ORGANIZATION' }],
    }, 129).vector);
    list.push(family(a, 'a derived write\'s forms, with no registry', 'its flags 0: each entry its surfaces alone, the write\'s own writings of a name first, then its sources\'',
        writeShape([tag(ORLA, 'PERSON', 3), tag(BRENNICK, 'ORGANIZATION', 1)], [counters('AMOUNT', 1, 1)], false), {
            tier3: [{ type: 'AMOUNT', counter: 1, value: '$40.00' }],
            forms: [{ id: ORLA, form: 'Ms Fenwick' }, { id: ORLA, form: 'Orla Fenwick' }, { id: BRENNICK, form: 'Brennick Foundry' }],
        }).vector);
    list.push(family(a, 'a page\'s entity a person\'s erasure took out', 'her entry a room before the others\': its id 8 zeros, her type and standings, every slot '
        + 'none, every occurrence 0, no pair; her date of birth a hole: the write\'s length the one it opened in, and no id of hers in it',
    { ...writeShape([tag(BRENNICK, 'ORGANIZATION', 1)], [counters('DOB', 1, 1)], true), rooms: [{ type: 'PERSON', stands: 2 }] }, {
        tier3: [], forms: [{ id: BRENNICK, form: 'Brennick Foundry' }], occurrences: [{ id: BRENNICK, place: 0, linked: false, detected: 'ORGANIZATION' }],
    }).vector);
    list.push(family(a, 'rooms in their order', 'a page\'s three rooms: two of persons, the one of fewer standings first, then an e-mail\'s, the type\'s code deciding '
        + 'before the standings; then the entry of an id', { ...writeShape([tag(KETTERING, 'LOCATION', 1)], [], true),
        rooms: [{ type: 'PERSON', stands: 1 }, { type: 'PERSON', stands: 3 }, { type: 'EMAIL', stands: 2 }] }, {
        tier3: [], forms: [{ id: KETTERING, form: 'Kettering Vale' }], occurrences: [{ id: KETTERING, place: 0, linked: false, detected: 'LOCATION' }],
    }).vector);
    list.push(family(a, 'a derived write\'s room', 'its flags 0: the room\'s id, type, standings and slots of none, no occurrence and no pair',
        { ...writeShape([tag(BRENNICK, 'ORGANIZATION', 1)], [], false), rooms: [{ type: 'PERSON', stands: 2 }] },
        { tier3: [], forms: [{ id: BRENNICK, form: 'Brennick Foundry' }] }).vector);
    return { list, registry: registry.blobs };
}

// ---------------------------------------------------------------- a computation's result (kind 6), its layout and its vectors as they are

type ResultSpec = { readonly counter: number; readonly kind: ComputationResult['kind']; readonly of: number; readonly families: readonly string[] };
const resultContext = (s: ResultSpec): Json => ({ ...SCOPE, namespace: 'a1b2c3d4e5f60718', counter: s.counter, kind: s.kind, of: s.of, families: s.families });

const RESULTS: ReadonlyArray<readonly [string, number, ResultSpec, ComputationResult, number]> = [
    ['computation result, a number', 0, { counter: 3, kind: 'number', of: 2, families: ['AMOUNT'] },
        { kind: 'number', defined: true, value: 1250.75, unit: 'USD', unread: 1, all: 2 }, 1],
    ['computation result, an undefined number', 7, { counter: 4, kind: 'number', of: 4, families: [] }, { kind: 'number', defined: false, value: 0, unit: '', unread: 4, all: 4 }, 2],
    ['computation result, a boolean', 5, { counter: 1, kind: 'boolean', of: 2, families: ['AMOUNT'] }, { kind: 'boolean', state: 'yes', unread: 0, all: 2 }, 3],
    ['computation result, rows', 0, { counter: 2, kind: 'rows', of: 3, families: ['AMOUNT', 'DOB'] }, {
        kind: 'rows', unread: 1, all: 3, rows: [{ selected: false, rank: 0, read: true, value: 100, unit: '$' }, { selected: true, rank: 1, read: true, value: 900, unit: '$' },
            { selected: false, rank: 0, read: false, value: 0, unit: '' }],
    }, 4],
    ['computation result, rows in their order, a unit beyond ASCII', 0, { counter: 9, kind: 'rows', of: 2, families: ['AMOUNT', 'DOB'] }, {
        kind: 'rows', unread: 0, all: 2, rows: [{ selected: true, rank: 2, read: true, value: -12.5, unit: cp(0xa5) }, { selected: true, rank: 1, read: true, value: 3000000, unit: 'JPY' }],
    }, 5],
    ['computation result, rows of a choice, its yes', 0, { counter: 10, kind: 'rows', of: 3, families: ['AMOUNT', 'DOB'] }, {
        kind: 'rows', unread: 0, all: 2, rows: [{ selected: true, rank: 2, read: true, value: 100, unit: '$' }, { selected: true, rank: 1, read: true, value: 900, unit: '$' },
            { selected: false, rank: 0, read: false, value: 0, unit: '' }], branch: 'whenTrue',
    }, 0x15],
    ['computation result, rows of a choice, its no', 0, { counter: 11, kind: 'rows', of: 3, families: ['AMOUNT', 'DOB'] }, {
        kind: 'rows', unread: 0, all: 3, rows: [{ selected: false, rank: 0, read: true, value: 0, unit: '$' }, { selected: true, rank: 1, read: true, value: 900, unit: '$' },
            { selected: true, rank: 2, read: true, value: 75, unit: '$' }], branch: 'whenFalse',
    }, 0x16],
    ['computation result, a number of a choice, its no', 0, { counter: 11, kind: 'number', of: 2, families: ['AMOUNT'] },
        { kind: 'number', defined: true, value: 900, unit: '$', unread: 0, all: 4, branch: 'whenFalse' }, 0x18],
    ['computation result, a boolean of a choice, its yes', 0, { counter: 12, kind: 'boolean', of: 2, families: ['AMOUNT'] },
        { kind: 'boolean', state: 'no', unread: 1, all: 4, branch: 'whenTrue' }, 0x19],
    ['computation result, an undefined number of a choice, its yes', 0, { counter: 13, kind: 'number', of: 2, families: ['AMOUNT'] },
        { kind: 'number', defined: false, value: 0, unit: '', unread: 0, all: 4, branch: 'whenTrue' }, 0x1a],
];

const N5: ResultSpec = { counter: 5, kind: 'number', of: 2, families: ['AMOUNT'] };
const R7: ResultSpec = { counter: 7, kind: 'rows', of: 2, families: ['AMOUNT'] };
/** A result's contents its parser refuses, each its layout's bytes with the field named wrong, and the nonce it was sealed with. */
const REFUSED_RESULTS: ReadonlyArray<readonly [string, ResultSpec, string, number, CodecCode]> = [
    ['computation result, a state of no value', N5, '023ff00000000000000000000000000000000000000000000200000000000000', 6, 'bad_result'],
    ['computation result, an undefined number holding a value', N5, '0040140000000000000000000000000000000000000000000200000000000000', 7, 'bad_result'],
    ['computation result, a value not finite', N5, '017ff80000000000000000000000000000000000000000000200000000000000', 8, 'bad_result'],
    ['computation result, unread past all', N5, '013ff00000000000000000000000000000000000030000000200000000000000', 9, 'bad_result'],
    ['computation result, a unit of no UTF-8', N5, '013ff0000000000000fffe000000000000000000000000000200000000000000', 0x0a, 'invalid_utf8'],
    ['computation result, a unit\'s byte after its end', N5, '013ff00000000000002400410000000000000000000000000200000000000000', 0x0b, 'bad_result'],
    ['computation result, a byte of its padding', N5, '013ff00000000000000000000000000000000000000000000200000000000100', 0x0c, 'nonzero_padding'],
    ['computation result, a boolean of no state', { counter: 6, kind: 'boolean', of: 2, families: ['AMOUNT'] }, '0300000000000000020000000000000000000000000000000000000000000000',
        0x0d, 'bad_result'],
    ['computation result, a place selected and not read', R7,
        '0000000100000002010000000100000000000000000000000000000000000000000000013ff00000000000000000000000000000000000000000000000000000', 0x0e, 'bad_result'],
    ['computation result, a rank past the places selected', R7,
        '00000000000000020100000002013ff000000000000000000000000000000000000000013ff00000000000000000000000000000000000000000000000000000', 0x0f, 'bad_result'],
    ['computation result, two places of one rank', R7,
        '00000000000000020100000001013ff0000000000000000000000000000001000000010140000000000000000000000000000000000000000000000000000000', 0x10, 'bad_result'],
    ['computation result, a rank on a place not selected', R7,
        '00000000000000020000000001013ff000000000000000000000000000000000000000013ff00000000000000000000000000000000000000000000000000000', 0x11, 'bad_result'],
    ['computation result, a place not read holding a value', R7,
        '0000000100000002000000000000401c00000000000000000000000000000000000000013ff00000000000000000000000000000000000000000000000000000', 0x12, 'bad_result'],
    ['computation result, all past its size', R7,
        '00000000000000030000000000013ff000000000000000000000000000000000000000013ff00000000000000000000000000000000000000000000000000000', 0x13, 'bad_result'],
    ['computation result, a blob of another length than its kind and size fix', R7, '00000000000000010000000000013ff000000000000000000000000000000000', 0x14, 'bad_length'],
    ['computation result, a branch mark of no value', R7,
        '00000000000000020000000000013ff000000000000000000000000000000000000000013ff00000000000000000000000000000030000000000000000000000', 0x17, 'bad_result'],
    ['computation result, a number\'s branch mark of no value', { counter: 14, kind: 'number', of: 2, families: ['AMOUNT'] },
        '01408c2000000000002400000000000000000000000000000403000000000000', 0x1b, 'bad_result'],
    ['computation result, a boolean\'s branch mark of no value', { counter: 15, kind: 'boolean', of: 2, families: ['AMOUNT'] },
        '0200000000000000020300000000000000000000000000000000000000000000', 0x1c, 'bad_result'],
];

function results(): { readonly positive: Json[]; readonly negative: Json[] } {
    const sealed = new Map<string, Uint8Array>();
    const positive = RESULTS.map(([name, epoch, spec, content, n]) => {
        const context = resultContext(spec);
        const blob = sealComputationResult(TEST_EPOCH_KEY, epoch, context as never, content, () => nonceOf(0xb0, n));
        if (!isDeepStrictEqual(openComputationResult(TEST_EPOCH_KEY, context as never, blob), content)) fail(`${name} does not open`);
        sealed.set(name, blob);
        return { name, kind: 6, key: 'test', epoch, context, content, nonces: [toHex(nonceOf(0xb0, n))], pieces: stages(6, epoch, context as never, [blob]) };
    });
    const number = sealed.get('computation result, a number') as Uint8Array;
    const rows = sealed.get('computation result, rows') as Uint8Array;
    const negative = [
        refusal('computation result, opened as another number', undefined, 6, resultContext({ ...N5, counter: 4 }), [number], 'material_unauthentic'),
        refusal('computation result, opened as a boolean of its size', undefined, 6, resultContext({ counter: 3, kind: 'boolean', of: 2, families: ['AMOUNT'] }), [number],
            'material_unauthentic'),
        refusal('computation result, opened as of another size', undefined, 6, resultContext({ counter: 2, kind: 'rows', of: 2, families: ['AMOUNT'] }), [rows], 'bad_length'),
        ...REFUSED_RESULTS.map(([name, spec, content, n, code]) => {
            const context = resultContext(spec);
            return refusal(name, undefined, 6, context, [sealWith(TEST_EPOCH_KEY, 0, OBJECT_KIND.computationResult, context as never, hex(content), nonceOf(0xb0, n))], code);
        }),
    ];
    return { positive, negative };
}

// ---------------------------------------------------------------- the readers, and the refusals they meet

/** What each kind's vectors are opened by: kind 2 a family's dictionary whole, kind 5 its forms alone, a page's registry among them. */
export function openVector(kind: Kind, key: Uint8Array, context: Json, blobs: readonly Uint8Array[]): unknown {
    switch (kind) {
        case 1: return { value: openRegistryValue(key, context as never, blobs[0] as Uint8Array) };
        case 2: return openFamilyDictionary(key, context as never, blobs);
        case 5: return openFamilyRegistry(key, context as never, blobs);
        case 6: return openComputationResult(key, context as never, blobs[0] as Uint8Array);
        case 7: return openReleasedAnswer(key, context as never, blobs[0] as Uint8Array);
    }
}

/** A negative vector, checked to meet its code: the blobs and the context it is opened with, the key named. */
function refusal(name: string, note: string | undefined, kind: Kind, context: Json, blobs: readonly Uint8Array[], code: CodecCode, key: 'test' | 'other' = 'test'): Json {
    try {
        openVector(kind, key === 'test' ? TEST_EPOCH_KEY : OTHER_EPOCH_KEY, context, blobs);
    } catch (e) {
        if (!(e instanceof CodecRefused)) throw e;
        if (e.code !== code) fail(`${name}: ${e.code}, not ${code}: ${e.message}`);
        return { ...named(name, note), kind, key, context, blobs: blobs.map(toHex), code };
    }
    return fail(`${name}: opened, not ${code}`);
}

/** An accepted vector, a family's dictionary, checked to open to its content and the shape its bytes hold. */
function accepted(name: string, note: string, blobs: readonly Uint8Array[], content: Json, shape: WriteShape): Json {
    const opened = openVector(2, TEST_EPOCH_KEY, FAMILY, blobs);
    if (!isDeepStrictEqual(opened, { ...content, shape })) fail(`${name} opens to ${JSON.stringify(opened)}`);
    return { name, note, kind: 2, key: 'test', context: FAMILY, blobs: blobs.map(toHex), shape, content };
}

/** A family's dictionary sealed from contents given byte by byte: its forms' pieces (kind 5), then its values' (kind 2), numbered as one. */
function sealParts(c: Series, forms: readonly (readonly number[])[], values: readonly (readonly number[])[], context: FamilyContext = FAMILY, epoch = 0): Uint8Array[] {
    const count = forms.length + values.length;
    return [...forms, ...values].map((content, i) => sealWith(TEST_EPOCH_KEY, epoch, i < forms.length ? OBJECT_KIND.familyForms : OBJECT_KIND.familyDictionary, context,
        content, c.draw(), { number: i + 1, count }));
}

const pieceOf = (bytes: readonly number[], from: number, to?: number): number[] => bytes.slice(from, to);
const flipped = (blob: Uint8Array, at: number, bit = 0x01): Uint8Array => { const out = Uint8Array.from(blob); out[at] = (out[at] as number) ^ bit; return out; };
const header = (blob: Uint8Array, at: number, bytes: readonly number[]): Uint8Array => { const out = Uint8Array.from(blob); out.set(bytes, at); return out; };

/** A derived write of one person, the forms part this file's refusals of its values stand behind: its head and one entry. */
const ORLA_FORMS = [...formsHead(1, 0, 1), ...entry(ORLA, TYPE_CODE.PERSON, 1, ['Orla Fenwick'], WIDTH.PERSON)];
/** The forms part of a write of no tag, a derived one's. */
const NO_FORMS = formsHead(1, 0, 0);
const AMOUNT_VALUES = run(RUN.AMOUNT, 1, ['$1,250.75'], WIDTH.AMOUNT);

function accepteds(c: Series): Json[] {
    const list: Json[] = [];
    const twoEntries = [...formsHead(2, 0, 2), ...entry(ORLA, TYPE_CODE.PERSON, 2, ['Orla Fenwick', 'Fenwick'], WIDTH.PERSON),
        ...entry(BRENNICK, TYPE_CODE.ORGANIZATION, 1, ['Brennick Foundry'], WIDTH.ORGANIZATION)];
    const twoAmounts = run(RUN.AMOUNT, 1, ['$40.00', '$1,250.75'], WIDTH.AMOUNT);
    list.push(accepted('a part cut elsewhere than the encoder cuts it', 'the forms cut after their head\'s first three bytes, the values after four bytes, inside a slot\'s mark, '
        + 'and before their last byte: pieces not full, each a piece of its part\'s stream in its order, which joins to one reading',
    sealParts(c, [pieceOf(twoEntries, 0, 3), pieceOf(twoEntries, 3)], [pieceOf(twoAmounts, 0, 4), pieceOf(twoAmounts, 4, twoAmounts.length - 1), pieceOf(twoAmounts, twoAmounts.length - 1)]), {
        tier3: [{ type: 'AMOUNT', counter: 1, value: '$40.00' }, { type: 'AMOUNT', counter: 2, value: '$1,250.75' }],
        forms: [{ id: ORLA, form: 'Orla Fenwick' }, { id: ORLA, form: 'Fenwick' }, { id: BRENNICK, form: 'Brennick Foundry' }],
    }, writeShape([tag(ORLA, 'PERSON', 2), tag(BRENNICK, 'ORGANIZATION', 1)], [counters('AMOUNT', 1, 2)], false)));
    list.push(accepted('a hole at a run\'s first and at its last counter', 'an amount\'s run of three whose first and last counters hold none, and a date of birth\'s run of one '
        + 'that holds none', sealParts(c, [NO_FORMS], [[...run(RUN.AMOUNT, 1, [undefined, '$5', undefined], WIDTH.AMOUNT), ...run(RUN.DOB, 2, [undefined], WIDTH.DOB)]]),
    { tier3: [{ type: 'AMOUNT', counter: 2, value: '$5' }], forms: [] }, writeShape([], [counters('AMOUNT', 1, 3), counters('DOB', 2, 2)], false)));
    list.push(accepted('a derived entry holding no surface', 'a derived write\'s entry whose every slot holds none, beside one that holds its surface',
        sealParts(c, [[...formsHead(1, 0, 2), ...entry(ORLA, TYPE_CODE.PERSON, 2, [undefined, undefined], WIDTH.PERSON),
            ...entry(BRENNICK, TYPE_CODE.ORGANIZATION, 1, ['Brennick Foundry'], WIDTH.ORGANIZATION)]], []),
        { tier3: [], forms: [{ id: BRENNICK, form: 'Brennick Foundry' }] }, writeShape([tag(ORLA, 'PERSON', 2), tag(BRENNICK, 'ORGANIZATION', 1)], [], false)));
    list.push(accepted('an occurrence detected as a type of another class', 'a person\'s occurrence detected as none, as a card\'s words alone read one, and an e-mail\'s as a person: '
        + 'the masker writes no such second one, and whether a reading may is the reader\'s to judge',
    sealParts(c, [[...formsHead(1, 1, 2), ...entry(ORLA, TYPE_CODE.PERSON, 1, ['Orla Fenwick'], WIDTH.PERSON), ...occurrence(0, DETECTED.none, false), ...pairs([], 1),
        ...entry(ORLA_MAIL, TYPE_CODE.EMAIL, 1, ['orla@brennick.example'], WIDTH.EMAIL), ...occurrence(0, DETECTED.PERSON, false), ...pairs([], 1)]], []), {
        tier3: [], forms: [{ id: ORLA, form: 'Orla Fenwick' }, { id: ORLA_MAIL, form: 'orla@brennick.example' }],
        occurrences: [{ id: ORLA, place: 0, linked: false, detected: null }, { id: ORLA_MAIL, place: 0, linked: false, detected: 'PERSON' }],
    }, writeShape([tag(ORLA, 'PERSON', 1), tag(ORLA_MAIL, 'EMAIL', 1)], [], true)));
    return list;
}

function negatives(c: Series, registry: readonly Uint8Array[]): Json[] {
    const list: Json[] = [];
    const dictionary = (name: string, note: string | undefined, blobs: readonly Uint8Array[], code: CodecCode, kind: 2 | 5 = 2, context: Json = FAMILY) =>
        list.push(refusal(name, note, kind, context, blobs, code));
    const formsPart = (name: string, note: string | undefined, content: readonly number[], code: CodecCode, kind: 2 | 5 = 2) => dictionary(name, note, sealParts(c, [content], []), code, kind);
    const valuesPart = (name: string, note: string | undefined, content: readonly number[], code: CodecCode) => dictionary(name, note, sealParts(c, [NO_FORMS], [content]), code);
    const value = (name: string, note: string | undefined, content: readonly number[], code: CodecCode) =>
        list.push(refusal(name, note, 1, ENTITY, [sealWith(TEST_EPOCH_KEY, 0, OBJECT_KIND.registryValue, ENTITY, content, c.draw())], code));

    // The blob and its pieces: a family's dictionary of a person and an amount, its forms then its values.
    const base = sealParts(c, [ORLA_FORMS], [AMOUNT_VALUES]);
    const [baseForms, baseValues] = base as [Uint8Array, Uint8Array];
    dictionary('the version rewritten', 'version 2 in both pieces', base.map((b) => header(b, 0, [2])), 'unknown_version');
    dictionary('an epoch past 31 bits', 'a header epoch of 0x80000000, read before any key is brought', base.map((b) => header(b, 1, [0x80, 0, 0, 0])), 'epoch_out_of_range');
    dictionary('the epoch rewritten in the header', 'epoch 0 to 1 in both pieces: another sub-key and another associated data', base.map((b) => header(b, 1, [0, 0, 0, 1])), 'material_unauthentic');
    dictionary('a bit flipped in the ciphertext', undefined, [flipped(baseForms, 17), baseValues], 'material_unauthentic');
    dictionary('a bit flipped in the tag', undefined, [flipped(baseForms, baseForms.length - 1), baseValues], 'material_unauthentic');
    dictionary('a bit flipped in the nonce', undefined, [flipped(baseForms, 5), baseValues], 'material_unauthentic');
    dictionary('a bit flipped in the values\' piece', 'the forms open; the values\' piece does not', [baseForms, flipped(baseValues, 17)], 'material_unauthentic');
    dictionary('a blob of 33 bytes', 'its fixed bytes and no content', [baseForms.subarray(0, 33), baseValues], 'bad_length');
    list.push(refusal('another key', 'the other Space\'s key', 2, FAMILY, base, 'material_unauthentic', 'other'));
    dictionary('another workspace', undefined, base, 'material_unauthentic', 2, { ...FAMILY, workspace: 'prj_other' });
    dictionary('another Space', undefined, base, 'material_unauthentic', 2, { ...FAMILY, space: 'space_other' });
    dictionary('another family', undefined, base, 'material_unauthentic', 2, { ...FAMILY, family: 'ffffffffffffffffffffffffffffffff' });
    dictionary('another namespace (another write of the family)', undefined, base, 'material_unauthentic', 2, { ...FAMILY, namespace: '0000000000000001' });
    dictionary('another schema', undefined, base, 'material_unauthentic', 2, { ...FAMILY, schema: 'gbtag/2' });
    dictionary('the forms of another Space, opened alone', 'the forms alone are bound to their scope as the whole is', base, 'material_unauthentic', 5, { ...FAMILY, space: 'space_other' });
    dictionary('the forms of another namespace, opened alone', undefined, base, 'material_unauthentic', 5, { ...FAMILY, namespace: '0000000000000001' });
    dictionary('a piece removed', 'the count is in every piece\'s associated data', [baseForms], 'material_unauthentic');
    dictionary('two pieces swapped', 'the number is in every piece\'s associated data', [baseValues, baseForms], 'material_unauthentic');
    const three = sealParts(c, [ORLA_FORMS], [pieceOf(AMOUNT_VALUES, 0, 40), pieceOf(AMOUNT_VALUES, 40)]);
    dictionary('the forms piece moved after the values', 'the first piece is opened as forms, number 1: a values piece is not', [three[1], three[0], three[2]] as Uint8Array[],
        'material_unauthentic');
    dictionary('a piece added twice', 'a count of four, the pieces sealed with three', [...three, three[2] as Uint8Array], 'material_unauthentic');
    const otherWrite = sealParts(c, [ORLA_FORMS], [pieceOf(AMOUNT_VALUES, 0, 40), pieceOf(AMOUNT_VALUES, 40)], { ...FAMILY, namespace: '0000000000000002' });
    dictionary('a piece of another write', 'its second piece another namespace\'s, at its number and count', [three[0], otherWrite[1], three[2]] as Uint8Array[], 'material_unauthentic');
    dictionary('a piece of another epoch', 'the values sealed at epoch 1, the forms at 0', [sealParts(c, [ORLA_FORMS], [AMOUNT_VALUES])[0] as Uint8Array,
        sealParts(c, [ORLA_FORMS], [AMOUNT_VALUES], FAMILY, 1)[1] as Uint8Array], 'piece_epoch_mismatch');
    dictionary('a dictionary of no piece', 'nothing to open', [], 'no_pieces');
    const most = sealParts(c, [formsHead(1, 0, 0)], Array.from({ length: MAX_PIECES - 1 }, () => AMOUNT_VALUES));
    dictionary(`a dictionary of ${MAX_PIECES + 1} pieces`, `a dictionary of ${MAX_PIECES} pieces and its last again: past ${MAX_PIECES}, refused before a piece is opened`,
        [...most, most[MAX_PIECES - 1] as Uint8Array], 'too_many_pieces');
    list.push(refusal('a registry value of another entity', undefined, 1, { ...ENTITY, entity: '0000000000000000' },
        [sealRegistryValue(TEST_EPOCH_KEY, 0, ENTITY, 'orla fenwick', () => c.draw())], 'material_unauthentic'));
    dictionary('a page\'s registry missing its values piece', 'the count in each piece\'s associated data', registry.slice(0, 1), 'material_unauthentic', 5);

    // A family's forms part (kind 5): its head.
    formsPart('the first piece without the count of the forms pieces', 'it opens with 0x20, where a family\'s forms open with 0x10', [0x20, 1, 0, 0], 'bad_forms_part');
    formsPart('a first piece of one byte', 'its code and no count', [0x10], 'bad_forms_part');
    formsPart('a count of forms pieces of 0', undefined, formsHead(0, 0, 0), 'bad_forms_part');
    dictionary('a count of forms pieces past the pieces', 'three pieces of forms counted in a dictionary of two', sealParts(c, [formsHead(3, 0, 0)], [AMOUNT_VALUES]), 'bad_forms_part');
    const twoPieces = [...formsHead(2, 0, 1), ...entry(ORLA, TYPE_CODE.PERSON, 1, ['Orla Fenwick'], WIDTH.PERSON)];
    dictionary('a count of one forms piece where two are forms', 'the second piece is opened as values, under kind 2, and its tag is kind 5\'s',
        sealParts(c, [[0x10, 1, ...pieceOf(twoPieces, 2, 40)], pieceOf(twoPieces, 40)], []), 'material_unauthentic');
    dictionary('a count of two forms pieces where the second is values', 'the second piece is opened as forms, under kind 5, and its tag is kind 2\'s',
        sealParts(c, [formsHead(2, 0, 0)], [AMOUNT_VALUES]), 'material_unauthentic');
    formsPart('flags other than 0 and 1', 'a flag 0x02 no write holds', formsHead(1, 0x02, 0), 'bad_forms_part');
    formsPart('flags other than 0 and 1, the forms opened alone', undefined, formsHead(1, 0x81, 0), 'bad_forms_part', 5);
    formsPart('a forms part that ends inside its head', 'its code, its count and its flags, and no count of entries', [0x10, 1, 0], 'truncated');
    // Its entries.
    formsPart('a count of entries past the content', 'two entries counted, one written', [...formsHead(1, 0, 2), ...entry(ORLA, TYPE_CODE.PERSON, 1, ['Orla Fenwick'], WIDTH.PERSON)],
        'truncated');
    formsPart('a count of entries in a varint not minimal', '1 written 0x81 0x00', [0x10, 1, 0, 0x81, 0x00, ...entry(ORLA, TYPE_CODE.PERSON, 1, ['Orla Fenwick'], WIDTH.PERSON)],
        'varint_not_minimal');
    formsPart('a count of entries past 32 bits', 'five bytes whose last holds a bit past the 32nd', [0x10, 1, 0, 0xff, 0xff, 0xff, 0xff, 0x1f], 'varint_too_large');
    formsPart('an id cut short', 'an entry of five bytes of id', [...formsHead(1, 0, 1), ...hex(ORLA).subarray(0, 5)], 'truncated');
    formsPart('an entry out of order', 'an id lower than the one before it', [...formsHead(1, 0, 2), ...entry(BRENNICK, TYPE_CODE.ORGANIZATION, 1, ['Brennick Foundry'], WIDTH.ORGANIZATION),
        ...entry(ORLA, TYPE_CODE.PERSON, 1, ['Orla Fenwick'], WIDTH.PERSON)], 'ids_out_of_order');
    formsPart('an entry twice', 'one id, two entries', [...formsHead(1, 0, 2), ...entry(ORLA, TYPE_CODE.PERSON, 1, ['Orla Fenwick'], WIDTH.PERSON),
        ...entry(ORLA, TYPE_CODE.PERSON, 1, ['Fenwick'], WIDTH.PERSON)], 'duplicate_id');
    formsPart('an unknown entity type', 'a type of 8', [...formsHead(1, 0, 1), ...entry(ORLA, 8, 1, ['Orla Fenwick'], WIDTH.PERSON)], 'unknown_entity_type');
    formsPart('an entity type of 0', undefined, [...formsHead(1, 0, 1), ...entry(ORLA, 0, 1, ['Orla Fenwick'], WIDTH.PERSON)], 'unknown_entity_type');
    formsPart('an entry standing no time', 'standings 0, and no slot', [...formsHead(1, 0, 1), ...entry(ORLA, TYPE_CODE.PERSON, 0, [], WIDTH.PERSON)], 'bad_shape');
    formsPart('an entry\'s standings in a varint not minimal', '1 written 0x81 0x00', [...formsHead(1, 0, 1), ...hex(ORLA), TYPE_CODE.PERSON, 0x81, 0x00,
        ...slot('Orla Fenwick', WIDTH.PERSON)], 'varint_not_minimal');
    // Its slots.
    formsPart('a surface\'s mark past its width', 'a mark of 65 in a person\'s slot of 64', [...formsHead(1, 0, 1), ...entry(ORLA, TYPE_CODE.PERSON, 1, [], WIDTH.PERSON),
        ...slot(ascii('Orla Fenwick ', 64), WIDTH.PERSON, 65)], 'bad_slot');
    formsPart('a surface\'s mark between its width and too_long', 'a mark of 0xfffe', [...formsHead(1, 0, 1), ...entry(ORLA, TYPE_CODE.PERSON, 1, [], WIDTH.PERSON),
        ...slot(undefined, WIDTH.PERSON, 0xfffe)], 'bad_slot');
    formsPart('a surface after a slot of none', 'standing twice: a slot of none, then a surface', [...formsHead(1, 0, 1),
        ...entry(ORLA, TYPE_CODE.PERSON, 2, [undefined, 'Fenwick'], WIDTH.PERSON)], 'bad_slot');
    formsPart('a surface after a slot of none, the forms opened alone', undefined, [...formsHead(1, 0, 1),
        ...entry(ORLA, TYPE_CODE.PERSON, 3, ['Orla Fenwick', undefined, 'Fenwick'], WIDTH.PERSON)], 'bad_slot', 5);
    const zeroed = (bytes: number[], at: number, value: number): number[] => { const out = [...bytes]; out[at] = value; return out; };
    const head = [...formsHead(1, 0, 1), ...hex(ORLA), TYPE_CODE.PERSON, ...leb(1)];
    formsPart('a byte of a surface\'s slot past its value that is not 0', 'the byte after the twelve of the surface', [...head, ...zeroed(slot('Orla Fenwick', WIDTH.PERSON), 2 + 12, 0x01)],
        'nonzero_padding');
    formsPart('a byte of a slot of none that is not 0', 'its mark 0 and its last byte 0x01', [...head, ...zeroed(slot(undefined, WIDTH.PERSON), 2 + 63, 0x01)], 'nonzero_padding');
    formsPart('a byte of a derived write\'s slot held too_long that is not 0', 'a person\'s, its mark 0xffff and its first byte 0x80: a derived write\'s name keeps no marks',
        [...head, ...zeroed(slot(null, WIDTH.PERSON), 2, 0x80)], 'nonzero_padding');
    const pageEntry = (id: string, type: keyof typeof TYPE_CODE, detected: number, bytes: readonly number[]) => [...formsHead(1, 1, 1), ...hex(id), TYPE_CODE[type], ...leb(1),
        ...bytes, ...occurrence(0, detected, false), ...pairs([], 1)];
    formsPart('a byte of a page\'s name\'s slot held too_long past its marks that is not 0', 'an organization\'s: its byte 64, the first past the 64 of its marks, 0x01',
        pageEntry(BRENNICK, 'ORGANIZATION', DETECTED.ORGANIZATION, zeroed(slot(null, WIDTH.ORGANIZATION), 2 + 64, 0x01)), 'nonzero_padding');
    formsPart('a byte of a page\'s e-mail\'s slot held too_long that is not 0', 'its first byte 0x80: a slot of another type than a name\'s keeps no marks',
        pageEntry(ORLA_MAIL, 'EMAIL', DETECTED.none, zeroed(slot(null, WIDTH.EMAIL), 2, 0x80)), 'nonzero_padding');
    formsPart('a surface of an id twice', 'two slots of one surface', [...formsHead(1, 0, 1), ...entry(ORLA, TYPE_CODE.PERSON, 2, ['Orla Fenwick', 'Orla Fenwick'], WIDTH.PERSON)],
        'duplicate_form');
    const badSurface = (bytes: readonly number[]) => [...head, bytes.length >> 8, bytes.length & 0xff, ...bytes, ...new Array<number>(WIDTH.PERSON - bytes.length).fill(0)];
    formsPart('invalid UTF-8 in a surface: an overlong encoding', '0xc0 0xaf, a solidus in two bytes', badSurface([0x4f, 0xc0, 0xaf]), 'invalid_utf8');
    formsPart('invalid UTF-8 in a surface: a surrogate', '0xed 0xa0 0x80, U+D800', badSurface([0x4f, 0xed, 0xa0, 0x80]), 'invalid_utf8');
    formsPart('invalid UTF-8 in a surface: a cut sequence', 'two bytes of a three-byte character, and the value\'s end', badSurface([0x4f, 0xe2, 0x82]), 'invalid_utf8');
    formsPart('invalid UTF-8 in a surface: a stray continuation', '0x80 alone', badSurface([0x4f, 0x80]), 'invalid_utf8');
    formsPart('a slot cut short', 'the content ends inside the surface\'s slot', [...head, ...slot('Orla Fenwick', WIDTH.PERSON).slice(0, 40)], 'truncated');
    // A page's registry.
    const page = (stands: number, surfaces: readonly (string | null | undefined)[], rest: readonly number[]) =>
        [...formsHead(1, 1, 1), ...entry(ORLA, TYPE_CODE.PERSON, stands, surfaces, WIDTH.PERSON), ...rest];
    dictionary('an occurrence\'s place past its entity\'s surfaces', 'the place 2 of an entity of two surfaces', sealParts(c, [page(2, ['Orla Fenwick', 'Fenwick'],
        [...occurrence(0, DETECTED.PERSON, false), ...occurrence(2, DETECTED.PERSON, false), ...pairs([], 2)])], []), 'bad_occurrence');
    dictionary('an occurrence\'s place past its entity\'s surfaces, the forms opened alone', 'the masking of a derived text reads the registry as strictly',
        sealParts(c, [page(2, ['Orla Fenwick', undefined], [...occurrence(1, DETECTED.PERSON, false), ...occurrence(0, DETECTED.PERSON, false), ...pairs([], 2)])], []),
        'bad_occurrence', 5);
    dictionary('an occurrence of an entry that holds none', 'the occurrence of an entry of an id holding no surface other than 0: the place 0 detected as a person\'s',
        sealParts(c, [page(1, [undefined], [...occurrence(0, DETECTED.PERSON, false), ...pairs([], 1)])], []), 'bad_occurrence');
    // A room.
    const ROOM = '0000000000000000';
    /** A person's room: its slots, none unless given; a page's, its occurrences and pairs, none unless given. */
    const personRoom = (stands: number, page: boolean, surfaces: readonly (string | null | undefined)[] = new Array<undefined>(stands).fill(undefined),
        rest: readonly number[] = page ? [...new Array<number>(2 * stands).fill(0), ...pairs([], stands)] : []) => [...entry(ROOM, TYPE_CODE.PERSON, stands, surfaces, WIDTH.PERSON), ...rest];
    formsPart('a room after an entry', 'an entry of an id, then a room: its 8 zeros lower than the id before', [...formsHead(1, 0, 2),
        ...entry(BRENNICK, TYPE_CODE.ORGANIZATION, 1, ['Brennick Foundry'], WIDTH.ORGANIZATION), ...personRoom(1, false)], 'ids_out_of_order');
    formsPart('rooms out of their order', 'a room of two standings before one of one, of one type', [...formsHead(1, 0, 2), ...personRoom(2, false),
        ...personRoom(1, false)], 'ids_out_of_order');
    formsPart('rooms out of the order of their types', 'an e-mail\'s room before a person\'s', [...formsHead(1, 0, 2), ...entry(ROOM, TYPE_CODE.EMAIL, 1, [undefined], WIDTH.EMAIL),
        ...personRoom(1, false)], 'ids_out_of_order');
    formsPart('a room holding a surface', 'a derived write\'s room of a person, its slot holding her name', [...formsHead(1, 0, 1), ...personRoom(1, false, ['Orla Fenwick'])],
        'bad_slot');
    formsPart('a room holding a surface held too_long', 'a page\'s room of a person, its slot held too_long with the mark of its place 0',
        [...formsHead(1, 1, 1), ...entry(ROOM, TYPE_CODE.PERSON, 1, [], WIDTH.PERSON), 0xff, 0xff, 0x80, ...new Array<number>(WIDTH.PERSON - 1).fill(0), 0, 0, ...pairs([], 1)], 'bad_slot');
    formsPart('a room\'s occurrence other than 0', 'a page\'s room of a person, its occurrence the place 0 detected as a person\'s',
        [...formsHead(1, 1, 1), ...personRoom(1, true, [undefined], [...occurrence(0, DETECTED.PERSON, false), ...pairs([], 1)])], 'bad_occurrence');
    formsPart('a room holding a pair', 'a page\'s room of a person and a pair of it', [...formsHead(1, 1, 1),
        ...personRoom(1, true, [undefined], [0, 0, ...pairs([ORLA], 1)])], 'bad_shape');
    dictionary('a pairs\' count past the standings', 'two pairs of an entry standing once', sealParts(c, [page(1, ['Orla Fenwick'],
        [...occurrence(0, DETECTED.PERSON, false), ...pairs([ORLA_MAIL], 1, 2), ...hex(BRENNICK_SITE)])], []), 'bad_shape');
    dictionary('pairs out of order', 'a pair lower than the one before it', sealParts(c, [page(2, ['Orla Fenwick', 'Fenwick'],
        [...occurrence(0, DETECTED.PERSON, false), ...occurrence(1, DETECTED.PERSON, true), ...pairs([ORLA_MAIL, BRENNICK], 2)])], []), 'ids_out_of_order');
    dictionary('a pair twice', 'one pair, two places', sealParts(c, [page(2, ['Orla Fenwick', 'Fenwick'],
        [...occurrence(0, DETECTED.PERSON, false), ...occurrence(1, DETECTED.PERSON, true), ...pairs([ORLA_MAIL, ORLA_MAIL], 2)])], []), 'duplicate_id');
    dictionary('a byte past the pairs\' count that is not 0', 'a count of 0 and an id in its place', sealParts(c, [page(1, ['Orla Fenwick'],
        [...occurrence(0, DETECTED.PERSON, false), ...pairs([ORLA_MAIL], 1, 0)])], []), 'nonzero_padding');
    dictionary('a page\'s part cut short of its pairs', 'one place of an id where the standings ask two', sealParts(c, [page(2, ['Orla Fenwick', 'Fenwick'],
        [...occurrence(0, DETECTED.PERSON, false), ...occurrence(1, DETECTED.PERSON, true), ...pairs([ORLA_MAIL], 1)])], []), 'truncated');
    formsPart('a byte past the forms part\'s last field', 'a 0 after the last entry', [...ORLA_FORMS, 0], 'bad_length');
    formsPart('a byte past the forms part\'s last field, the forms opened alone', undefined, [...ORLA_FORMS, 0], 'bad_length', 5);

    // A family's values part (kind 2).
    valuesPart('a values part with no run', 'one byte, 0x00, where a run opens: read as a run\'s code, it opens none', [0x00], 'unknown_run_type');
    valuesPart('an unknown run code', 'a code of 4', [0x04, 1, 1, ...slot('$5', WIDTH.AMOUNT)], 'unknown_run_type');
    valuesPart('the forms part\'s code in a family\'s values', 'a family\'s forms are a part of their own', [...formsHead(1, 0, 0)], 'unknown_run_type');
    valuesPart('runs out of order: ADDRESS before AMOUNT', undefined, [...run(RUN.ADDRESS, 1, ['1 Mill Lane'], WIDTH.ADDRESS), ...run(RUN.AMOUNT, 1, ['$5'], WIDTH.AMOUNT)],
        'runs_out_of_order');
    valuesPart('two runs of one type', 'an amount\'s run, then another from a later counter', [...run(RUN.AMOUNT, 1, ['$1'], WIDTH.AMOUNT), ...run(RUN.AMOUNT, 3, ['$3'], WIDTH.AMOUNT)],
        'runs_out_of_order');
    valuesPart('a first counter 0', undefined, run(RUN.AMOUNT, 0, ['$5'], WIDTH.AMOUNT), 'bad_counter');
    valuesPart('a count 0', 'a run of no counter', [RUN.AMOUNT, 1, 0], 'bad_counter');
    valuesPart('a last counter past 32 bits', 'a run from 4,294,967,295 of two counters: its second is 2^32', run(RUN.AMOUNT, 2 ** 32 - 1, ['$1', '$2'], WIDTH.AMOUNT), 'bad_counter');
    valuesPart('a first counter in a varint not minimal', 'counter 1 written 0x81 0x00', [RUN.AMOUNT, 0x81, 0x00, 1, ...slot('$5', WIDTH.AMOUNT)], 'varint_not_minimal');
    valuesPart('a first counter past 32 bits', undefined, [RUN.AMOUNT, 0xff, 0xff, 0xff, 0xff, 0x7f, 1, ...slot('$5', WIDTH.AMOUNT)], 'varint_too_large');
    valuesPart('a value\'s slot cut short', 'the content ends inside the second slot', [...run(RUN.AMOUNT, 1, ['$5', '$95'], WIDTH.AMOUNT)].slice(0, 3 + 66 + 30), 'truncated');
    valuesPart('a Tier 3 value\'s mark past its width', 'a mark of 65 in an amount\'s slot of 64', [RUN.AMOUNT, 1, 1, ...slot(ascii('$1,000,000 ', 64), WIDTH.AMOUNT, 65)], 'bad_slot');
    valuesPart('a byte of a Tier 3 value\'s slot past its value that is not 0', 'the byte after the two of $5', [RUN.AMOUNT, 1, 1, ...zeroed(slot('$5', WIDTH.AMOUNT), 2 + 2, 0x35)],
        'nonzero_padding');
    valuesPart('invalid UTF-8 in a Tier 3 value', 'a lone continuation byte', [RUN.AMOUNT, 1, 1, 0, 2, 0x24, 0x80, ...new Array<number>(62).fill(0)], 'invalid_utf8');
    valuesPart('a byte past the last run', 'a 0 after the amounts\' run: read as the code of a run, which it is not', [...AMOUNT_VALUES, 0], 'unknown_run_type');

    // A registry value (kind 1): a slot of its width, exactly.
    value('a registry value holding none', 'its mark 0: a canonical is never empty', slot(undefined, WIDTH.canonical), 'value_empty');
    value('a registry value held too_long', 'its mark 0xffff: a canonical is never past its width', slot(null, WIDTH.canonical), 'value_too_long');
    value('a registry value\'s mark past its width', 'a mark of 1,025', slot('orla fenwick', WIDTH.canonical, 1025), 'bad_slot');
    value('a byte of a registry value\'s slot past its value that is not 0', undefined, zeroed(slot('orla fenwick', WIDTH.canonical), 2 + 12, 0x20), 'nonzero_padding');
    value('a registry value one byte short of its slot', '1,025 bytes of content', slot('orla fenwick', WIDTH.canonical).slice(0, 1025), 'bad_length');
    value('a registry value with a byte past its slot', '1,027 bytes of content', [...slot('orla fenwick', WIDTH.canonical), 0], 'bad_length');
    value('invalid UTF-8 in a registry value', 'a surrogate', [0, 3, 0xed, 0xbf, 0xbf, ...new Array<number>(1021).fill(0)], 'invalid_utf8');
    return list;
}

/** The vectors, built whole: every group, each vector checked against the codec as it is written. */
export function buildVectors(): Json {
    const a = new Series(0xa0);
    const c = new Series(0xc0);
    const positive = positives(a);
    const computed = results();
    const [registry, registryVector] = [positive.registry, positive.list.find((v) => v.name === 'a page\'s registry') as Json];
    const registryContent = registryVector.content as FamilyDictionary;
    const { tier3: _values, ...forms } = registryContent;
    return {
        format: 'gbc/1',
        note: 'The fixed vectors of gbc/1 (docs/architecture/formats/codec.md), written by services/masker/src/codec/testing/vectors.ts. Hex is lowercase; text is JSON, '
            + 'every character outside ASCII escaped. keys names the epoch keys; nonces are what the sealer drew, in order; for each blob, the sub-key, the associated '
            + 'data and the plaintext are given before the blob, so that an implementation can be checked stage by stage, and a family dictionary\'s pieces each name '
            + 'their kind (5 its forms, 2 its Tier 3 values). positive: seal the content in its shape with those nonces and get the blobs; open the blobs and get the '
            + 'content, a family dictionary\'s with its shape. formsAlone: a family dictionary\'s blobs, opened for its forms alone, give its forms and its registry; its '
            + 'values\' pieces are never opened. accepted: valid contents the encoder never writes, which a parser must open to the content given. negative: blobs a '
            + 'parser must refuse, with the code; kind 2 opens a family dictionary whole, kind 5 its forms alone.',
        keys: { test: toHex(TEST_EPOCH_KEY), other: toHex(OTHER_EPOCH_KEY) },
        scope: SCOPE,
        positive: [...positive.list, ...computed.positive],
        formsAlone: [
            { name: 'the forms alone, the values\' piece never opened', note: 'the forms and the page\'s registry open from every piece of the dictionary; the values\' '
                + 'piece is not opened, so a values piece no key opens (the second vector) opens the same', blobs: registry },
            { name: 'the forms alone, a values piece no key opens', note: 'one byte of the values piece\'s ciphertext changed: its tag would fail, and nothing reads it',
                blobs: [registry[0] as Uint8Array, flipped(registry[1] as Uint8Array, 17)] },
        ].map(({ name, note, blobs }) => {
            if (!isDeepStrictEqual(openVector(5, TEST_EPOCH_KEY, FAMILY, blobs), forms)) fail(`${name} does not open to its forms`);
            return { name, note, kind: 5, key: 'test', context: FAMILY, blobs: blobs.map(toHex), content: forms };
        }),
        accepted: accepteds(c),
        negative: [...negatives(c, registry), ...computed.negative],
    };
}

/** The file's text: JSON of one space's indent, every character outside ASCII escaped, so that no reader's decoding is in question. */
export function vectorsText(): string {
    return `${JSON.stringify(buildVectors(), null, 1).replace(/[^\x00-\x7e]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`)}\n`;
}

if (invokedAsScript(import.meta.filename)) {
    writeFileSync(VECTORS_FILE, vectorsText());
    process.stdout.write(`written: ${VECTORS_FILE}\n`);
}
