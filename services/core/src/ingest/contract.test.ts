// What enters, and every way a request is refused before any fact is read: every refusal rule of the request's shape has a
// case that goes red without it -- each required field left out, each check past a field's type --; unknown keys refused, never
// stripped; metadata a closed object of provenance; a page's provenance from either of two shapes into one, refused when given
// twice; userContext refused by name; payloadEncryption refused; entityAnchors kept each once, the bound counting the list as
// sent. The one rule without such a case: a pair without an identity is refused all the same, its anchor not among the anchors.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod/v3';
import { CLIENT_MEMORY_ID, MAX_CONTENT_UNITS, MAX_TEXT_ENTRIES, MEMORY_ID } from '../../../../packages/masker-wire/src/index.ts';
import { jsonPointer } from '../../../../packages/surface/src/index.ts';
import { readIngestBody } from '../http/ingestBody.ts';
import { refusal } from '../http/testing/refusals.ts';
import { sealedFor } from '../repositories/testing/maskedJob.ts';
import { recordMemoryId } from './document/stageThree.ts';
import { EMBEDDING_DIMENSIONS } from '../schema/columns.ts';
import {
    HALF_LARGEST,
    HALF_SMALLEST,
    MAX_ENTITY_ANCHOR_CHARACTERS,
    REJECTION_STATUS,
    SealedMaterialSchema,
    TextIngestionRequestSchema,
    UNSUPPORTED_FIELDS,
    compileMentionLookup,
    parseIngestionRequest,
    stageJobOf,
    vectorFault,
    type IngestRejection,
    type MentionLookupPair,
} from './contract.ts';

const ID = '0123456789abcdef0123456789abcdef';
const PERSON_ID = '0123456789abcdef';
const PERSON = `[PERSON_${PERSON_ID}]`;
const KEY = `ml1_${'a'.repeat(64)}`;

const text = (source: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
    source: { type: 'text', content: `Met ${PERSON}`, memoryId: ID, entityAnchors: [PERSON], ...source }, ...extra,
});
/** Where an issue with one of the source's fields is reported, as a JSON Pointer. */
const at = (path: string) => pointer(`source.${path}`);

/** A path written with dots, as the JSON Pointer an issue names it by -- the empty one for the body itself --; a pointer as it is. */
const pointer = (path: string) => (path === '' || path.startsWith('/') ? path : jsonPointer(path.split('.')));

/** The n-th distinct person anchor, and the n-th distinct lookup key. */
const personAnchor = (n: number) => `[PERSON_${n.toString(16).padStart(16, '0')}]`;
const lookupKey = (n: number) => `ml1_${n.toString(16).padStart(64, '0')}`;

function refused(body: unknown): IngestRejection {
    const r = parseIngestionRequest(body);
    assert.equal(r.ok, false, `expected a refusal for ${JSON.stringify(body).slice(0, 120)}`);
    return (r as { ok: false; rejection: IngestRejection }).rejection;
}
function invalidAt(body: unknown, path: string): void {
    const r = refused(body);
    assert.equal(r.reason, 'invalid_request');
    const paths = (r as { readonly issues: ReadonlyArray<{ readonly path: string }> }).issues.map((i) => i.path);
    const wanted = pointer(path);
    assert.ok(paths.some((p) => p === wanted || p.startsWith(`${wanted}/`)), `expected an issue at ${wanted}, got ${paths.join(', ')}`);
}
function accepted(body: unknown, what: string): void {
    const r = parseIngestionRequest(body);
    assert.equal(r.ok, true, `${what}: ${r.ok ? '' : JSON.stringify(r.rejection).slice(0, 200)}`);
}

// ---------------------------------------------------------------- accepted

// @lesson -- red with a normalise that hands a stage an empty content, or a field in another shape than below.
test('the minimal masked envelope is accepted, and normalised to one shape', () => {
    const r = parseIngestionRequest(text());
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.request.content, `Met ${PERSON}`);
    assert.equal(r.request.memoryId, ID);
    assert.deepEqual(r.request.entityAnchors, [PERSON]);
    assert.equal(r.request.epoch, 0, 'an absent epoch is 0');
    assert.equal(r.request.mentionLookup, null);
    assert.deepEqual(r.request.provenance, { connector: null, page: null }, 'no provenance unless the client sends one');
    assert.deepEqual([r.request.erasureKeys, r.request.pieceKeys, r.request.tier3Tags], [[], [], []], 'no keys and no marks unless the masker sends them');
    assert.deepEqual(r.request.urlWritings, [], 'no URL writing unless the masker sends one');
    assert.deepEqual(Object.keys(r.request).sort(), ['content', 'entityAnchors', 'epoch', 'erasureKeys', 'memoryId', 'mentionLookup', 'pieceKeys', 'provenance', 'tier3Tags', 'uncounted',
        'urlWritings', 'vocabulary'],
        'nothing the stages never read');
});

// @lesson -- two equal pairs as two objects, and a pair with a field more: red with the pairs
// deduplicated by object identity, which removes nothing once zod has parsed a body, or each
// pushed as it comes, which hands back whatever else a pair carries -- a cleartext surface,
// say -- in the result the writer stores.
test('mention lookup pairs are deduplicated by value and rebuilt field by field', () => {
    const pair = (): MentionLookupPair => ({ key: KEY, anchor: PERSON, component: 'first', version: 1 });
    const surname: MentionLookupPair = { ...pair(), component: 'surname' };
    assert.deepEqual(compileMentionLookup([pair(), pair(), surname]), { pairs: [pair(), surname] },
        'two equal pairs, as two objects, are one pair');
    const carrying = { ...pair(), surface: 'Alice' };
    assert.deepEqual(compileMentionLookup([carrying]), { pairs: [pair()] },
        'a field the pair type does not declare is not carried');
});

// ---------------------------------------------------------------- refused: the masked envelope

test('refusal: content absent, empty, or carrying an unresolved PERSON placeholder', () => {
    // @lesson -- red with the content made optional: a request with no content would come out of the parse.
    invalidAt(text({ content: undefined }), 'source.content');
    invalidAt(text({ content: '' }), 'source.content');
    invalidAt(text({ content: 'Met [PERSON_PENDING_3]' }), 'source.content');
});

test('refusal: memoryId absent or not 32 lowercase hex', () => {
    for (const memoryId of [undefined, 'ABCDEF0123456789abcdef0123456789', 'abc', `${ID}0`]) {
        invalidAt(text({ memoryId }), 'source.memoryId');
    }
});

test('refusal: entityAnchors absent, malformed, or over the ceiling', () => {
    invalidAt(text({ entityAnchors: undefined }), 'source.entityAnchors');
    invalidAt(text({ entityAnchors: ['PERSON_x'] }), 'source.entityAnchors');
    // A pending placeholder is not an anchor by the anchor grammar itself: it is refused at the
    // anchors' own path, and no check of pending tags on anchors follows this one.
    invalidAt(text({ entityAnchors: ['[PERSON_PENDING_1]'] }), 'source.entityAnchors');
    // @lesson -- the ceiling is a literal, never MAX_ENTITY_ANCHORS + 1 read from the module under
    // test, so that a bound raised there goes red.
    const anchors = (n: number) => Array.from({ length: n }, (_, i) => `[ORG_${i}]`);
    {
        accepted(text({ entityAnchors: anchors(512) }), '512 anchors');
        invalidAt(text({ entityAnchors: anchors(513) }), at('entityAnchors'));
    }
});

// @lesson -- every row of a family carries the request's whole list of anchors, so an anchor of no length's bound makes a
// statement of any size: 512 anchors of 4.5 kB make a 500-fact family's statement 1.16 GB. Its bound, 256 characters, is a literal
// here, so that a bound raised in the module under test goes red.
test('refusal: an entity anchor past 256 characters; one of 256, and 512 of them, taken', () => {
    assert.equal(MAX_ENTITY_ANCHOR_CHARACTERS, 256);
    // `[ORG_`, an id, and the closing bracket: an anchor of `n` characters, the `i`-th of its length.
    const anchorOf = (n: number, i = 0) => `[ORG_${String(i).padStart(n - 6, 'a')}]`;
    assert.deepEqual([anchorOf(256).length, anchorOf(257).length], [256, 257]);
    {
        accepted(text({ entityAnchors: [anchorOf(256)] }), 'an anchor of 256 characters');
        accepted(text({ entityAnchors: Array.from({ length: 512 }, (_, i) => anchorOf(256, i)) }), '512 anchors of 256 characters');
        assert.deepEqual(refused(text({ entityAnchors: [PERSON, anchorOf(257)] })),
            { reason: 'invalid_request', issues: [{ path: at('entityAnchors.1'), code: 'too_big', message: 'an entityAnchors entry is at most 256 characters' }] });
    }
});

// @lesson -- the epoch's range is held at both of its edges, from inside and from outside: a bound moved by one is red here.
test('refusal: an epoch past 31 bits, below 0, or not an integer', () => {
    {
        // 31 bits, 4 bytes of every associated data.
        for (const epoch of [0, 255, 256, 2_147_483_647]) accepted(text({ epoch }), `epoch ${epoch}`);
        for (const epoch of [-1, 2_147_483_648, 1.5, '1']) invalidAt(text({ epoch }), at('epoch'));
    }
});

test('refusal: a malformed mention lookup pair, too many pairs, or a pair whose person is not among the anchors', () => {
    const pair = { key: KEY, id: PERSON_ID, component: 'first', version: 1 };
    invalidAt(text({ mentionLookupV1: [{ ...pair, key: 'ml1_short' }] }), 'source.mentionLookupV1');
    // A pair names an identity, never an anchor.
    invalidAt(text({ mentionLookupV1: [{ key: KEY, anchor: PERSON, component: 'first', version: 1 }] }), 'source.mentionLookupV1');
    invalidAt(text({ mentionLookupV1: [{ ...pair, id: 'not hex' }] }), 'source.mentionLookupV1.0.id');
    invalidAt(text({ mentionLookupV1: [{ ...pair, component: 'middle' }] }), 'source.mentionLookupV1');
    invalidAt(text({ mentionLookupV1: [{ ...pair, version: 2 }] }), 'source.mentionLookupV1');
    invalidAt(text({ mentionLookupV1: [{ ...pair, surface: 'cleartext' }] }), 'source.mentionLookupV1');
    // @lesson -- a pair without its key, its component or its version, each: red with any of them made optional.
    for (const field of ['key', 'component', 'version']) {
        invalidAt(text({ mentionLookupV1: [{ ...pair, [field]: undefined }] }), `source.mentionLookupV1.0.${field}`);
    }
    // @lesson -- the ceiling is a literal, never MAX_MENTION_LOOKUP_PAIRS + 1 read from the module
    // under test, so that a bound raised there goes red: two pairs an anchor, 1024 at 512 anchors,
    // reached the way the masking boundary reaches it, a first-name and a surname key for each.
    const people = Array.from({ length: 512 }, (_, i) => personAnchor(i));
    const idOf = (anchor: string) => anchor.slice('[PERSON_'.length, -1);
    const pairs = people.flatMap((anchor, i) => [
        { key: lookupKey(2 * i), id: idOf(anchor), component: 'first', version: 1 },
        { key: lookupKey(2 * i + 1), id: idOf(anchor), component: 'surname', version: 1 },
    ]);
    const oneMore = { key: lookupKey(1024), id: idOf(people[0]!), component: 'first', version: 1 };
    {
        const r = parseIngestionRequest(text({ entityAnchors: people, mentionLookupV1: pairs }));
        assert.equal(r.ok, true, '1024 pairs');
        if (r.ok) assert.equal(r.request.mentionLookup?.pairs.length, 1024);
        invalidAt(text({ entityAnchors: people, mentionLookupV1: [...pairs, oneMore] }), at('mentionLookupV1'));
    }
    // @lesson -- red with this rule dropped: the pair would be stored on rows that do not carry its anchor.
    invalidAt(text({ entityAnchors: [], mentionLookupV1: [pair] }), 'source.mentionLookupV1.0.id');
});

// A substitution on the real tags of the grammar, before the extraction; a pair kept for a person alone, and the anchors held to
// cover what is left after it.
test('the type map rewrites the proposed type in the content, the anchors and the pairs, a name won by a firm losing its pairs and one won by a person keeping them', () => {
    const ORG = `[ORGANIZATION_${PERSON_ID}]`;
    const other = '89abcdef01234567';
    const pair = { key: KEY, id: PERSON_ID, component: 'first', version: 1 };
    // Proposed a person, won by a firm.
    const firm = parseIngestionRequest(text({ mentionLookupV1: [pair], content: `Met ${PERSON}, not [UNKNOWN_${PERSON_ID}].` }), new Map([[PERSON_ID, 'ORGANIZATION']]));
    assert.ok(firm.ok);
    if (firm.ok) {
        assert.equal(firm.request.content, `Met ${ORG}, not [UNKNOWN_${PERSON_ID}].`, 'the real tag alone');
        assert.deepEqual(firm.request.entityAnchors, [ORG]);
        assert.equal(firm.request.mentionLookup, null, 'a firm keeps no lookup pair');
    }
    // Proposed a firm, won by a person: the pair the masker minted for its class is kept, and now covered.
    const person = parseIngestionRequest(text({ entityAnchors: [ORG], mentionLookupV1: [pair], content: `Met ${ORG}.` }), new Map([[PERSON_ID, 'PERSON']]));
    assert.ok(person.ok);
    if (person.ok) {
        assert.equal(person.request.content, `Met ${PERSON}.`);
        assert.deepEqual(person.request.mentionLookup, { pairs: [{ key: KEY, anchor: PERSON, component: 'first', version: 1 }] });
    }
    // No claim yet: the anchors' own proposals.
    const own = parseIngestionRequest(text({ entityAnchors: [ORG, `[PERSON_${other}]`], mentionLookupV1: [pair, { ...pair, id: other }] }));
    assert.ok(own.ok);
    if (own.ok) assert.deepEqual(own.request.mentionLookup?.pairs.map((p) => p.anchor), [`[PERSON_${other}]`]);
});

test('refusal: POST / without the typed text source', () => {
    invalidAt({ source: { ...text().source, type: 'image' } }, 'source.type');
    // @lesson -- red with the source's type made optional.
    invalidAt(text({ type: undefined }), 'source.type');
    invalidAt({ content: `Met ${PERSON}`, memoryId: ID, entityAnchors: [PERSON] }, 'source');
});

// ---------------------------------------------------------------- refused: the four departures

test('refusal: an unknown key, anywhere, never stripped in silence', () => {
    invalidAt(text({}, { unexpected: 1 }), '');
    invalidAt(text({ unexpected: 1 }), 'source');
});

// ---------------------------------------------------------------- provenance

const PDF = 'pdf_0123456789abcdef';
const ITEM = { source: 'drive', externalId: 'doc-1', container: 'Team folder', sourceUrl: 'https://drive.example/doc-1', connectorKind: 'document', titleBlob: 'AAEC' };
const PARSED_ITEM = { source: 'drive', externalId: 'doc-1', container: 'Team folder', sourceUrl: 'https://drive.example/doc-1', kind: 'document', titleBlob: 'AAEC' };
const withMetadata = (metadata: unknown) => text({}, { metadata });
function provenanceOf(body: unknown) {
    const r = parseIngestionRequest(body);
    assert.equal(r.ok, true, r.ok ? '' : JSON.stringify(r.rejection).slice(0, 200));
    return r.ok ? r.request.provenance : null;
}

test('the refusal by name is userContext alone, and provenance in both of its places is accepted', () => {
    assert.deepEqual(UNSUPPORTED_FIELDS, [['userContext']]);
    assert.deepEqual(provenanceOf(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 7, docType: 'pdf' } }, { metadata: ITEM })),
        { connector: PARSED_ITEM, page: { sourceDoc: PDF, pageNumber: 7 } });
});

test('provenance: a connector item and a page, in one shape', () => {
    {
        // the identity alone; the four details are optional
        assert.deepEqual(provenanceOf(withMetadata({ source: 'drive', externalId: 'doc-1' })), {
            connector: { source: 'drive', externalId: 'doc-1', container: null, sourceUrl: null, kind: null, titleBlob: null }, page: null,
        });
        // a page as the PDF client sends it, inside metadata, the number as a decimal string
        assert.deepEqual(provenanceOf(withMetadata({ sourceDoc: PDF, pageNumber: '12', docType: 'pdf' })),
            { connector: null, page: { sourceDoc: PDF, pageNumber: 12 } });
        assert.deepEqual(provenanceOf(withMetadata({ sourceDoc: PDF, pageNumber: '1' })),
            { connector: null, page: { sourceDoc: PDF, pageNumber: 1 } }, 'docType may be left out: it is implied');
        assert.deepEqual(provenanceOf(withMetadata({})), { connector: null, page: null });
        // an item and its page together
        assert.deepEqual(provenanceOf(withMetadata({ ...ITEM, sourceDoc: PDF, pageNumber: '3' })),
            { connector: PARSED_ITEM, page: { sourceDoc: PDF, pageNumber: 3 } });
    }
});

test('refusal: metadata that is not provenance has no column, so it is refused, never dropped', () => {
    {
        // a chat turn's role tag, a cleartext connector title, a connector tombstone
        for (const extra of [{ role: 'user' }, { title: 'Quarterly plan' }, { lifecycle: 'deleted' }, { ...ITEM, title: 'Quarterly plan' }]) {
            invalidAt(withMetadata(extra), 'metadata');
        }
        invalidAt(withMetadata({ source: 'drive', externalId: 7 }), 'metadata.externalId');
    }
});

test('refusal: provenance that identifies nothing -- half an identity, details without one, half a page, a stray docType', () => {
    {
        for (const m of [{ source: 'drive' }, { externalId: 'doc-1' }, { container: 'Team folder' }, { sourceUrl: 'https://x.example/' },
            { connectorKind: 'event' }, { titleBlob: 'AAEC' }, { externalId: 'doc-1', titleBlob: 'AAEC' }]) {
            invalidAt(withMetadata(m), 'metadata.source');
        }
        for (const m of [{ sourceDoc: PDF }, { pageNumber: '1' }, { docType: 'pdf' }, { pageNumber: '1', docType: 'pdf' }]) {
            invalidAt(withMetadata(m), 'metadata.sourceDoc');
        }
        invalidAt(withMetadata({ sourceDoc: PDF, pageNumber: '1', docType: 'docx' }), 'metadata.docType');
    }
    invalidAt(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 1 } }), 'source.pageMetadata.docType');
    invalidAt(text({ pageMetadata: { sourceDoc: PDF, docType: 'pdf' } }), 'source.pageMetadata.pageNumber');
});

test('refusal: provenance past its bounds, each at its edge', () => {
    const id = { source: 'drive', externalId: 'doc-1' };
    const url = (n: number) => `https://drive.example/${'a'.repeat(n - 'https://drive.example/'.length)}`;
    {
        const edge = (m: Record<string, unknown>, field: string, ok: unknown, over: unknown) => {
            accepted(withMetadata({ ...m, [field]: ok }), `${field} at its edge`);
            invalidAt(withMetadata({ ...m, [field]: over }), `metadata.${field}`);
        };
        edge({ externalId: 'doc-1' }, 'source', 'a'.repeat(160), 'a'.repeat(161));
        edge({ source: 'drive' }, 'externalId', 'a'.repeat(1024), 'a'.repeat(1025));
        edge(id, 'container', 'a'.repeat(8192), 'a'.repeat(8193));
        edge(id, 'container', '', 7);
        edge(id, 'sourceUrl', url(8192), url(8193));
        edge(id, 'sourceUrl', 'HTTP://drive.example/doc-1', 'ftp://drive.example/doc-1');
        edge(id, 'connectorKind', 'event', 'note');
        edge(id, 'titleBlob', 'a'.repeat(4096), 'a'.repeat(4097));
        edge(id, 'titleBlob', 'a', '');
        edge({ pageNumber: '1' }, 'sourceDoc', PDF, 'pdf_0123456789ABCDEF');
        edge({ sourceDoc: PDF }, 'pageNumber', '2147483647', '2147483648');
        for (const bad of ['0', '01', '1.5', '-1', ' 1', '1e3', 7]) invalidAt(withMetadata({ sourceDoc: PDF, pageNumber: bad }), 'metadata.pageNumber');
        // @lesson -- red with a NUL let through: it passes every bound to the write, where Postgres
        // refuses the text and the client meets a server error for its own request; and with an
        // unpaired surrogate let through, stored as U+FFFD, so that two ids that differ are one.
        for (const [field, value] of [['source', 'dr\u0000ive'], ['externalId', 'doc\u0000'], ['container', '\u0000'],
            ['sourceUrl', 'https://drive.example/\u0000'], ['titleBlob', 'AA\u0000EC'], ['externalId', 'doc\uD800'],
            ['externalId', 'doc\uDFFF'], ['source', '\uDC00drive'], ['titleBlob', 'AA\uDBFF']] as const) {
            invalidAt(withMetadata({ ...id, [field]: value }), `metadata.${field}`);
        }
        accepted(withMetadata({ ...id, externalId: 'doc-\u{1F600}' }), 'a surrogate pair is one character, and stored as such');
        // @lesson -- red with the lower bounds removed: an empty source or external id would be
        // admitted, and refused only by the CHECK at the write.
        edge({ externalId: 'doc-1' }, 'source', 'a', '');
        edge({ source: 'drive' }, 'externalId', 'a', '');
    }
    accepted(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 2147483647, docType: 'pdf' } }), 'typed page number at its edge');
    for (const bad of [0, 1.5, 2147483648, '1']) {
        invalidAt(text({ pageMetadata: { sourceDoc: PDF, pageNumber: bad, docType: 'pdf' } }), 'source.pageMetadata.pageNumber');
    }
    invalidAt(text({ pageMetadata: { sourceDoc: 'pdf_short', pageNumber: 1, docType: 'pdf' } }), 'source.pageMetadata.sourceDoc');
});

test('refusal: page provenance given twice on POST / -- typed and inside metadata -- whatever the values', () => {
    const page = { sourceDoc: PDF, pageNumber: 1, docType: 'pdf' };
    invalidAt(text({ pageMetadata: page }, { metadata: { sourceDoc: PDF, pageNumber: '1' } }), 'metadata.sourceDoc');
    invalidAt(text({ pageMetadata: page }, { metadata: { sourceDoc: PDF, pageNumber: '2' } }), 'metadata.sourceDoc');
    accepted(text({ pageMetadata: page }, { metadata: ITEM }), 'a page beside a connector item is one page');
});

test('refusal: userContext by name -- a client sending it would only ever have been ignored', () => {
    assert.deepEqual(refused(text({}, { userContext: 'anything' })), { reason: 'unsupported_field', field: 'userContext' });
});

// The ciphertext is no field of a row's, and the contract does not take one.
test('refusal: payloadEncryption, a field the contract does not take', () => {
    invalidAt(text({ payloadEncryption: Buffer.from([1, 2, 3]).toString('base64') }), 'source');
});

// ---------------------------------------------------------------- what a refusal carries

// @lesson -- one unresolved placeholder in content, whose message is fixed text, passes whatever invalid() does, while zod's own
// messages put an enum miss's value and every unknown key's name into the refusal. The same text goes here into every field,
// every provenance field and every strict object's key name; anywhere else the schema raises only invalid_type, whose
// message names the type, never the value.
test('a refusal carries paths and messages, never the text that was refused', () => {
    const SENTINEL = 'sentinel about the secret clinic';
    const pair = { key: KEY, id: PERSON_ID, component: 'first', version: 1 };
    const withSentinel = `${SENTINEL} [PERSON_PENDING_9]`;
    const cases: Array<[position: string, body: unknown]> = [
        ['content', text({ content: withSentinel })],
        ['source', { source: SENTINEL }],
        ['source type', text({ type: SENTINEL })],
        ['epoch', text({ epoch: SENTINEL })],
    ];
    {
        cases.push(
            ['memoryId', text({ memoryId: SENTINEL })],
            ['an entity anchor', text({ entityAnchors: [SENTINEL] })],
            ['mention component', text({ mentionLookupV1: [{ ...pair, component: SENTINEL }] })],
            ['mention key', text({ mentionLookupV1: [{ ...pair, key: SENTINEL }] })],
            ['mention id', text({ mentionLookupV1: [{ ...pair, id: SENTINEL }] })],
            ['mention version', text({ mentionLookupV1: [{ ...pair, version: SENTINEL }] })],
            ['a key name in a mention pair', text({ mentionLookupV1: [{ ...pair, [SENTINEL]: 1 }] })],
            ['a URL writing\'s id', text({ urlWritingsV1: [{ writing: SENTINEL, inPlaceOf: PERSON_ID }] })],
            ['a key name in a URL writing', text({ urlWritingsV1: [{ writing: PERSON_ID, inPlaceOf: PERSON_ID, [SENTINEL]: 1 }] })],
            ['a key name in metadata', withMetadata({ [SENTINEL]: 'x' })],
            ['metadata source', withMetadata({ source: `${SENTINEL}${'a'.repeat(160)}`, externalId: 'e' })],
            ['metadata externalId', withMetadata({ source: 's', externalId: `${SENTINEL}${'a'.repeat(1024)}` })],
            ['metadata container', withMetadata({ source: 's', externalId: 'e', container: `${SENTINEL}${'a'.repeat(8192)}` })],
            ['metadata sourceUrl', withMetadata({ source: 's', externalId: 'e', sourceUrl: SENTINEL })],
            ['metadata connectorKind', withMetadata({ source: 's', externalId: 'e', connectorKind: SENTINEL })],
            ['metadata titleBlob', withMetadata({ source: 's', externalId: 'e', titleBlob: `${SENTINEL}${'a'.repeat(4096)}` })],
            ['metadata sourceDoc', withMetadata({ sourceDoc: SENTINEL, pageNumber: '1' })],
            ['metadata pageNumber', withMetadata({ sourceDoc: 'pdf_0123456789abcdef', pageNumber: SENTINEL })],
            ['metadata docType', withMetadata({ sourceDoc: 'pdf_0123456789abcdef', pageNumber: '1', docType: SENTINEL })],
        );
    }
    cases.push(
        ['a key name at the root', text({}, { [SENTINEL]: 1 })],
        ['a key name in source', text({ [SENTINEL]: 1 })],
        ['typed page sourceDoc', text({ pageMetadata: { sourceDoc: SENTINEL, pageNumber: 1, docType: 'pdf' } })],
        ['typed page docType', text({ pageMetadata: { sourceDoc: 'pdf_0123456789abcdef', pageNumber: 1, docType: SENTINEL } })],
        ['a key name in the typed page', text({ pageMetadata: { sourceDoc: 'pdf_0123456789abcdef', pageNumber: 1, docType: 'pdf', [SENTINEL]: 1 } })],
    );
    const echoed: string[] = [];
    for (const [position, body] of cases) {
        const r = refused(body);
        assert.equal(r.reason, 'invalid_request', position);
        if (JSON.stringify(r).includes(SENTINEL)) echoed.push(`${position}: ${JSON.stringify(r)}`);
    }
    assert.deepEqual(echoed, []);
});

// ---------------------------------------------------------------- ids and statuses

test('no id the core mints is of a client\'s form, whatever its document: a stage\'s job\'s memory id and a record\'s are 32 lowercase hex of the reserved form, so a client\'s id names none of them', () => {
    for (const documentId of [`doc_${'0'.repeat(32)}`, `doc_${ID}`, `doc_${'f'.repeat(32)}`]) {
        for (let version = 1; version <= 8; version++) {
            for (const stage of [1, 2, 3]) {
                const { memoryId } = stageJobOf(documentId, version, stage);
                assert.match(memoryId, MEMORY_ID);
                assert.doesNotMatch(memoryId, CLIENT_MEMORY_ID, `${documentId}:${version}:${stage}`);
            }
            for (let index = 0; index <= 16; index++) assert.doesNotMatch(recordMemoryId(documentId, version, index), CLIENT_MEMORY_ID, `${documentId}:${version}:${index}`);
        }
    }
    // The positive control: the client's form takes the ids a client mints, and the reserved form's first is no id of it.
    assert.match(ID, CLIENT_MEMORY_ID);
    assert.doesNotMatch(`8${ID.slice(1)}`, CLIENT_MEMORY_ID);
});

// The speaker's zone the masker carried (packages/masker-wire, isZone): read at its bounds, none read where none is given; past them, a
// fraction or no number refused by its own reason whatever else the body holds, and the route's reader answers it 400 zone_invalid.
// @lesson -- red with the bounds taken out of the contract (contract.ts, writing.zone): 841 and -721 read; red with its own reason taken
// out (`invalid`): an issue of invalid_request; red with the route's reader answering it as no reason of its own (ingestBody.ts): a 500.
test('@lesson a write\'s zone is read from -720 to 840 minutes, none where none is given; past them, a fraction or no number is refused by its own reason, the route answering 400 zone_invalid', () => {
    for (const zone of [540, -480, 345, 0, -720, 840]) {
        const read = parseIngestionRequest(text({}, { writing: { speaker: 'person', zone } }));
        assert.ok(read.ok, String(zone));
        assert.equal(read.request.zone, zone, String(zone));
    }
    const none = parseIngestionRequest(text({}, { writing: { speaker: 'person' } }));
    assert.ok(none.ok && !Object.hasOwn(none.request, 'zone'), 'none given, none read');
    for (const zone of [841, -721, 540.5, '540', null, true]) assert.deepEqual(refused(text({}, { writing: { zone } })), { reason: 'zone_invalid' }, JSON.stringify(zone));
    assert.deepEqual(refused(text({ memoryId: 'TEST' }, { writing: { zone: 841 } })), { reason: 'zone_invalid' }, 'beside an issue of another member');
    const answered = readIngestBody({ ...text({}, { writing: { zone: 841 } }), sealed: sealedFor([PERSON]) });
    assert.ok(!answered.ok);
    assert.deepEqual([answered.answer.status, answered.answer.body], [400, refusal('zone_invalid')]);
});

// @lesson -- each refusal's status is written out here value by value, not read off the table it checks: a status moved to another 4xx
// is red.
test('every refusal reason answers with its status, value by value', () => {
    assert.deepEqual(REJECTION_STATUS, {
        invalid_request: 400,
        unsupported_field: 400,
        zone_invalid: 400,
        operation_not_permitted: 403,
        project_not_found: 404,
        not_a_member: 403,
        project_not_active: 403,
        project_frozen: 423,
        space_not_found: 404,
        space_rekeying: 409,
        stale_epoch: 409,
        credential_revoked: 401,
    });
});

test('a vector the index compares: 1536 finite numbers, each place read, one component half precision keeps and none past what it holds', () => {
    // One reading for every vector a row stores, and for the embedder, which gives no other
    // (services/core/src/embedding/factEmbedder.ts).
    const unit = Array.from({ length: EMBEDDING_DIMENSIONS }, (_, i) => (i === 0 ? 1 : 0));
    const at = (index: number, x: unknown) => unit.map((y, i) => (i === index ? x : y));
    const holed = [...unit];
    delete holed[3];
    const width = `the vector must be ${EMBEDDING_DIMENSIONS} finite numbers`;
    const faults: Array<[string, unknown[], string]> = [
        ['one short', unit.slice(1), width], ['one over', [...unit, 0], width], ['a NaN', at(5, Number.NaN), width],
        ['an infinity', at(5, Infinity), width], ['a string', at(5, '1'), width], ['a hole', holed, width],
        ['one element in 1536 places', Object.assign(new Array(EMBEDDING_DIMENSIONS), { 0: 1 }), width],
        ['zeros', new Array(EMBEDDING_DIMENSIONS).fill(0), 'no component reaches half precision'],
        ['zero in half precision', unit.map((_, i) => (i < 16 ? 1e-9 : 0)), 'no component reaches half precision'],
        ['half the smallest', at(0, 2 ** -25), 'no component reaches half precision'],
        ['past the largest', at(1, 65_504.5), 'a component is past half precision'],
        ['far past it, negative', at(1, -70_000), 'a component is past half precision'],
    ];
    for (const [what, vector, fault] of faults) assert.equal(vectorFault(vector, EMBEDDING_DIMENSIONS), fault, what);
    assert.equal(vectorFault(unit, EMBEDDING_DIMENSIONS), null);
    assert.equal(vectorFault(at(0, HALF_SMALLEST), EMBEDDING_DIMENSIONS), null, 'the smallest magnitude half precision holds');
    assert.equal(vectorFault(at(1, -HALF_LARGEST), EMBEDDING_DIMENSIONS), null, 'and the largest');
    assert.equal(vectorFault(unit.map((x) => -x), EMBEDDING_DIMENSIONS), null, 'a component counts by its magnitude: one of -1 and the rest zero');
    assert.equal(vectorFault(at(0, -HALF_SMALLEST), EMBEDDING_DIMENSIONS), null, 'the smallest magnitude, negative');
    assert.deepEqual([HALF_SMALLEST, HALF_LARGEST], [2 ** -24, 65_504]);
    // Any array of numbers, a typed one too; the embedder asks for a list as well, before it asks this
    // (services/core/src/embedding/factEmbedder.ts, readVectors).
    assert.equal(vectorFault(Float32Array.from(unit), EMBEDDING_DIMENSIONS), null, 'a typed array');
    assert.equal(vectorFault(unit, 2048), 'the vector must be 2048 finite numbers', 'the width is the caller\'s');
});

// ---------------------------------------------------------------- a row's anchors, each once

const ORG = '[ORG_0123456789abcdef]';
/** `n` entries of two anchors in turn: two distinct anchors, each repeated. */
const twoRepeated = (n: number) => Array.from({ length: n }, (_, i) => (i % 2 === 0 ? PERSON : ORG));

// @lesson -- red with the list kept as sent: a row would store a tag as often as the request names it, and every row of its
// family with it, though a tag sent twice says no more than once.
test('entityAnchors are kept each once, the first of each in the order sent', () => {
    // Two people are two anchors: the same tag twice is one, two tags of a type are not.
    const other = personAnchor(1);
    const cases: ReadonlyArray<readonly [readonly string[], readonly string[]]> = [
        [[PERSON, PERSON, ORG, PERSON], [PERSON, ORG]],
        [[ORG, PERSON, ORG, PERSON], [ORG, PERSON]],
        [[PERSON, other, PERSON, other], [PERSON, other]],
        [[PERSON, ORG], [PERSON, ORG]],
    ];
    {
        for (const [sent, kept] of cases) {
            const r = parseIngestionRequest(text({ entityAnchors: [...sent] }));
            assert.equal(r.ok, true, sent.join(' '));
            if (r.ok) assert.deepEqual(r.request.entityAnchors, kept, sent.join(' '));
        }
    }
});

test('the bound of 512 anchors counts the list as sent: 513 entries of two anchors are refused, by the route\'s own count before the schema and by the schema; 512 pass, and keep the two', () => {
    {
        invalidAt(text({ entityAnchors: twoRepeated(513) }), at('entityAnchors'));
        const r = parseIngestionRequest(text({ entityAnchors: twoRepeated(512) }));
        assert.equal(r.ok, true, '512 entries');
        if (r.ok) assert.deepEqual(r.request.entityAnchors, [PERSON, ORG], '512 entries');
    }
    // The route counts the list before the schema reads it (services/core/src/http/ingestBody.ts): its refusal is its
    // own, with its own message, and not the schema's, which names the per-point ceiling.
    const over = readIngestBody({ ...text({ entityAnchors: twoRepeated(513) }), sealed: sealedFor([PERSON, ORG]) });
    assert.ok(!over.ok);
    assert.deepEqual([over.answer.status, over.answer.body], [400, refusal('invalid_request', {
        issues: [{ path: '/source/entityAnchors', code: 'too_big', message: 'a list of at most 512 entries' }],
    })]);
    const read = readIngestBody({ ...text({ entityAnchors: twoRepeated(512) }), sealed: sealedFor([PERSON, ORG]) });
    assert.equal(read.ok, true);
    if (read.ok) assert.deepEqual(read.request.entityAnchors, [PERSON, ORG]);
});

type Place = { readonly path: ReadonlyArray<string | number>; readonly schema: z.ZodTypeAny };

/** The places of a body a schema of the contract's reads, in its order, a list's own entry its second, one that takes any value left out; a kind this walk does not know fails it. */
function placesOf(schema: z.ZodTypeAny, path: Place['path'] = []): Place[] {
    const def = schema._def;
    switch (def.typeName) {
        case 'ZodOptional': case 'ZodDefault': return placesOf(def.innerType, path);
        case 'ZodEffects': return placesOf(def.schema, path);
        case 'ZodObject':
            assert.equal(def.catchall._def.typeName, 'ZodNever', `an object of members this walk does not read, at ${jsonPointer(path)}`);
            return [{ path, schema }, ...Object.entries(def.shape()).flatMap(([name, member]) => placesOf(member as z.ZodTypeAny, [...path, name]))];
        case 'ZodRecord': return [{ path, schema }, ...placesOf(def.valueType, [...path, 'member'])];
        case 'ZodArray': return [{ path, schema }, ...placesOf(def.type, [...path, 1])];
        case 'ZodString': case 'ZodNumber': case 'ZodBoolean': case 'ZodLiteral': case 'ZodEnum': return [{ path, schema }];
        case 'ZodAny': case 'ZodUnknown': return [];
        default: assert.fail(`a kind of schema this walk does not read: ${def.typeName} at ${jsonPointer(path)}`);
    }
}

/** `holder` with `value` at a place of it: what holds the place copied, or made where it is not there, and nothing else of it read. */
function withAt(holder: unknown, [step, ...rest]: Place['path'], value: unknown): unknown {
    if (step === undefined) return value;
    const copy = (Array.isArray(holder) ? [...holder] : { ...(holder as object | undefined) }) as Record<string | number, unknown>;
    copy[step] = withAt(copy[step], rest, value);
    return copy;
}

// @lesson -- red with a list of the contract's left unstopped, one added tomorrow too (services/core/src/http/ingestBody.ts, LISTS; contract.ts,
// withinBound): 182,008 issues of a body of the size the route takes. Red with one of `sealed` or `typed` counted before the contract reads the
// body, told in place of what is wrong before it; with one told a place short of its bound, in other words, or where what stands in its place
// is no list; and with an unsupported field or a zone told out of its turn.
test('@lesson a list of a masked ingest past its bound is one issue, none of its entries read, told in the contract\'s order among what else is wrong: one of the source alone and first, what was sealed before the request, an unsupported field and a zone alone', () => {
    const typed = { type: { id: `typ_${'0'.repeat(24)}`, version: 1 }, records: [{ member: 'TEST' }, { member: 'TEST' }], at: [0, 1], macs: ['A'.repeat(43), 'B'.repeat(43)] };
    const whole = { ...text({}, { writing: { zone: 0 }, typed }), sealed: sealedFor([PERSON, personAnchor(1)]) };
    assert.ok(readIngestBody(whole).ok, 'the body each fault is given is whole');

    // Each fault a value at one place, in the contract's order, with the issue the place's own schema makes of it, and the turn the route tells
    // it at: together with the others of its turn, and with none of a later one.
    type Fault = { readonly path: Place['path']; readonly value: unknown; readonly turn: number; readonly issue: { readonly code: string; readonly message?: string } };
    const SEALED = 0, UNSUPPORTED = 1, ZONE = 2, REQUEST = 3;
    const faultAt = ({ path, schema }: Place, value: unknown): Fault => {
        const { code, message } = schema.safeParse(value).error!.issues[0]!;
        return { path, value, turn: path[0] === 'sealed' ? SEALED : REQUEST, issue: { code, message } };
    };
    const [, ...request] = placesOf(TextIngestionRequestSchema); // The first is the body itself.
    const places = [...placesOf(SealedMaterialSchema, ['sealed']), ...request];
    const faults = places.flatMap((place, index): Fault[] => {
        const { path, schema } = place;
        if (!(schema instanceof z.ZodArray)) return path.slice(0, -1).reduce<any>((holder, step) => holder?.[step], whole) === undefined ? [] : [faultAt(place, null)];
        const name = jsonPointer(path);
        const bound = (schema._def.exactLength ?? schema._def.maxLength)?.value;
        assert.ok(bound !== undefined, `${name}: a list with no bound`);
        const nulls = (length: number) => Array.from({ length }, () => null);
        assert.doesNotMatch(JSON.stringify(readIngestBody(withAt(whole, path, nulls(bound)))), /too_big/, `${name}: at its bound`);
        const unread = new Proxy(nulls(bound + 1), { get: (list, key) => (key === 'length' ? list.length : assert.fail(`${name}: ${String(key)} is read`)) });
        const long = path[0] === 'source' ? { path, value: unread, turn: index - places.length, issue: { code: 'too_big', message: `a list of at most ${bound} entries` } }
            : { ...faultAt(place, nulls(bound + 1)), value: unread };
        return [faultAt(place, { length: bound + 1 }), long];
    });
    assert.ok(['/sealed/identities/1/words', '/source/entityAnchors', '/typed/macs'].every((known) => places.some(({ path }) => jsonPointer(path) === known)), 'the walk reaches every depth');
    faults.push({ path: ['writing', 'zone'], value: 841, turn: ZONE, issue: { code: 'zone_invalid' } }, ...UNSUPPORTED_FIELDS.map((path) => ({ path, value: null, turn: UNSUPPORTED, issue: { code: 'unsupported_field' } })));

    const answered = (...given: readonly Fault[]) => {
        const read = readIngestBody(given.reduce<unknown>((body, { path, value }) => withAt(body, path, value), whole));
        const turn = Math.min(...given.map((fault) => fault.turn));
        const issues = given.filter((fault) => fault.turn === turn).map(({ path, issue }) => ({ path: jsonPointer(path), ...issue }));
        assert.deepEqual(read.ok ? null : [read.answer.status, read.answer.body], [400, turn === ZONE ? refusal('zone_invalid') : refusal('invalid_request', { issues })],
            given.map((fault) => `${Array.isArray(fault.value) ? 'a list past its bound' : typeof fault.value} at ${jsonPointer(fault.path)}`).join(', '));
    };
    const holds = (one: Fault, other: Fault) => one.path.every((step, i) => step === other.path[i]);
    for (const [at, first] of faults.entries()) {
        answered(first);
        for (const next of faults.slice(at + 1)) if (!holds(first, next) && !holds(next, first)) answered(first, next);
    }
});

// @lesson -- red with the lists of a source counted where no source is, or a body's members read where there is no body
// (services/core/src/http/ingestBody.ts, readIngestBody): each throws, a 500 of the route.
test('@lesson a masked ingest with no source, or with no body at all, is refused for what it lacks', () => {
    for (const [body, lacking] of [[{ sealed: sealedFor([PERSON]) }, '/source'], [null, '/sealed'], [undefined, '/sealed']] as const) {
        const read = readIngestBody(body);
        const issues = [{ path: lacking, code: 'invalid_type', message: 'Required' }];
        assert.deepEqual(read.ok ? null : [read.answer.status, read.answer.body], [400, refusal('invalid_request', { issues })], lacking);
    }
});

// ---------------------------------------------------------------- a document sent whole, and an empty page

test('a page of a document sent whole names its version\'s pages and id, in either shape: read strictly, the page among them, the two together, never without a page nor beside an item', () => {
    const version = 'c'.repeat(32);
    {
        assert.deepEqual(provenanceOf(withMetadata({ sourceDoc: PDF, pageNumber: '7', pages: '1-3,5-10', version, docType: 'pdf' })),
            { connector: null, page: { sourceDoc: PDF, pageNumber: 7, version: { id: version, pages: [[1, 3], [5, 10]] } } });
        assert.deepEqual(provenanceOf(withMetadata({ sourceDoc: PDF, pageNumber: '7', pages: '7', version })),
            { connector: null, page: { sourceDoc: PDF, pageNumber: 7, version: { id: version, pages: [[7, 7]] } } }, 'a version of the page alone');
        accepted(withMetadata({ sourceDoc: PDF, pageNumber: '1', pages: '1-2147483647', version }), 'the list at its edge');
        for (const bad of ['1-2147483648', '0-3', '01-3', '1-1', '1-3,4-8', '3-1', '1,,7', ' 7', '1e3', '', 7]) {
            invalidAt(withMetadata({ sourceDoc: PDF, pageNumber: '1', pages: bad, version }), 'metadata.pages');
        }
        for (const bad of ['C'.repeat(32), 'c'.repeat(31), 7]) invalidAt(withMetadata({ sourceDoc: PDF, pageNumber: '1', pages: '1-3', version: bad }), 'metadata.version');
        invalidAt(withMetadata({ sourceDoc: PDF, pageNumber: '8', pages: '1-7', version }), 'metadata.pages');
        invalidAt(withMetadata({ sourceDoc: PDF, pageNumber: '4', pages: '1-3,5-8', version }), 'metadata.pages');
        invalidAt(withMetadata({ sourceDoc: PDF, pageNumber: '1', pages: '1-3' }), 'metadata.pages');
        invalidAt(withMetadata({ sourceDoc: PDF, pageNumber: '1', version }), 'metadata.pages');
        invalidAt(withMetadata({ pages: '1-7', version }), 'metadata.sourceDoc');
        invalidAt(withMetadata({ pageNumber: '1', pages: '1-7', version }), 'metadata.sourceDoc');
        invalidAt(withMetadata({ source: 'drive', externalId: 'doc-1', sourceDoc: PDF, pageNumber: '1', pages: '1-7', version }), 'metadata.pages');
        // A last page is no member: the list names a version's pages.
        invalidAt(withMetadata({ sourceDoc: PDF, pageNumber: '1', lastPage: '7' }), 'metadata');
    }
    assert.deepEqual(provenanceOf(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 7, pages: '1-10', version, docType: 'pdf' } })),
        { connector: null, page: { sourceDoc: PDF, pageNumber: 7, version: { id: version, pages: [[1, 10]] } } });
    for (const [pages, at] of [['1-6', 'source.pageMetadata.pages'], ['1-6,8', 'source.pageMetadata.pages'], ['0', 'source.pageMetadata.pages'], [10, 'source.pageMetadata.pages']] as const) {
        invalidAt(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 7, pages, version, docType: 'pdf' } }), at);
    }
    invalidAt(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 7, pages: '1-10', docType: 'pdf' } }), 'source.pageMetadata.pages');
    // A page sent alone names none.
    assert.deepEqual(provenanceOf(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 7, docType: 'pdf' } })), { connector: null, page: { sourceDoc: PDF, pageNumber: 7 } });
    // An item names no version in the typed page either, as in its metadata: the rule read on the whole request; the control, the same
    // item beside a typed page of no version.
    const item = { metadata: { source: 'drive', externalId: 'doc-1' } };
    invalidAt(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 1, pages: '1-7', version, docType: 'pdf' } }, item), 'source.pageMetadata.pages');
    assert.deepEqual(provenanceOf(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 1, docType: 'pdf' } }, item))?.page, { sourceDoc: PDF, pageNumber: 1 });
});

test('a page sent alone names the version it closes, in either shape: read strictly, never beside a version, beside an item, nor without a page', () => {
    const version = 'c'.repeat(32);
    {
        assert.deepEqual(provenanceOf(withMetadata({ sourceDoc: PDF, pageNumber: '7', closes: version })),
            { connector: null, page: { sourceDoc: PDF, pageNumber: 7, closes: version } });
        for (const bad of ['C'.repeat(32), 'c'.repeat(31), 'c'.repeat(33), '', `${version}\n`, 7]) {
            invalidAt(withMetadata({ sourceDoc: PDF, pageNumber: '7', closes: bad }), 'metadata.closes');
        }
        invalidAt(withMetadata({ sourceDoc: PDF, pageNumber: '7', pages: '1-7', version, closes: version }), 'metadata.closes');
        invalidAt(withMetadata({ closes: version }), 'metadata.sourceDoc');
        invalidAt(withMetadata({ source: 'drive', externalId: 'doc-1', sourceDoc: PDF, pageNumber: '1', closes: version }), 'metadata.pages');
    }
    assert.deepEqual(provenanceOf(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 7, closes: version, docType: 'pdf' } })),
        { connector: null, page: { sourceDoc: PDF, pageNumber: 7, closes: version } });
    invalidAt(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 7, closes: 'C'.repeat(32), docType: 'pdf' } }), 'source.pageMetadata.closes');
    invalidAt(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 7, pages: '1-7', version, closes: version, docType: 'pdf' } }), 'source.pageMetadata.closes');
    invalidAt(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 1, closes: version, docType: 'pdf' } }, { metadata: { source: 'drive', externalId: 'doc-1' } }), 'source.pageMetadata.pages');
});

test('half a page is refused, with a list or not: one of sourceDoc, pageNumber and docType without the pair, as the masker refuses it', () => {
    {
        for (const half of [{ sourceDoc: PDF }, { pageNumber: '1' }, { docType: 'pdf' }, { sourceDoc: PDF, docType: 'pdf' }, { pageNumber: '1', docType: 'pdf' }]) {
            invalidAt(withMetadata(half), 'metadata.sourceDoc');
        }
        // The permission: a whole page, with its type or without.
        accepted(withMetadata({ sourceDoc: PDF, pageNumber: '1', docType: 'pdf' }), 'a whole page');
        accepted(withMetadata({ sourceDoc: PDF, pageNumber: '1' }), 'a whole page, untyped');
    }
});

test('an empty content is a page\'s alone: accepted with a page in either shape, refused where no page is named, as min(1) refused it', () => {
    {
        const page = withMetadata({ sourceDoc: PDF, pageNumber: '3', docType: 'pdf' });
        const empty = { ...page, source: { ...(page as { source: object }).source, content: '' } };
        accepted(empty, 'an empty page');
        invalidAt(text({ content: '' }), at('content'));
        const r = refused(text({ content: '' })) as { readonly issues: ReadonlyArray<{ readonly path: string; readonly code: string; readonly message: string }> };
        assert.deepEqual(r.issues.map((i) => [i.path, i.code, i.message]), [[at('content'), 'too_small', 'Content cannot be empty']]);
    }
    accepted(text({ content: '', pageMetadata: { sourceDoc: PDF, pageNumber: 3, docType: 'pdf' } }), 'an empty page, typed');
    // A connector item's empty content is refused: an item is no page, and one beside a page supersedes by the item, nothing when it
    // writes nothing.
    invalidAt(text({ content: '' }, { metadata: { source: 'drive', externalId: 'doc-1' } }), 'source.content');
    const itemAndPage = { source: 'drive', externalId: 'doc-1', sourceDoc: PDF, pageNumber: '3' };
    invalidAt(text({ content: '' }, { metadata: itemAndPage }), 'source.content');
    invalidAt(text({ content: '', pageMetadata: { sourceDoc: PDF, pageNumber: 3, docType: 'pdf' } }, { metadata: { source: 'drive', externalId: 'doc-1' } }), 'source.content');
    const parsed = parseIngestionRequest(text({ content: '', pageMetadata: { sourceDoc: PDF, pageNumber: 3, docType: 'pdf' } }));
    assert.ok(parsed.ok);
    assert.equal(parsed.request.content, '');
});

// ---------------------------------------------------------------- the keys of the names left in clear, and the Tier 3 marks

const NS = 'fedcba9876543210';
const OTHER_NS = '0123456789abcdef';
const erasureKey = (n: number) => `ek1_${n.toString(16).padStart(64, '0')}`;
const pieceKey = (n: number) => `ec1_${n.toString(16).padStart(64, '0')}`;
const amount = (n: number, ns = NS) => `[AMOUNT_${ns}_${n}]`;
const mark = (tag: string, personal = false) => ({ tag, personal });
/** The bound of each list: what a content within the masker's bound holds at most, a character and a separator for each. */
const WRITE_LIST_BOUND = MAX_CONTENT_UNITS / 2;

test('@lesson a page\'s keys of the names left in clear and its Tier 3 marks are read into the request, each of its grammar, each once, within its bound; refused otherwise, past the bound by the route\'s own count first', () => {
    const marks = [mark(amount(1)), mark(`[DOB_${NS}_2]`, true)];
    const r = parseIngestionRequest(text({ content: `Met ${PERSON}, TEST born [DOB_${NS}_2], paid ${amount(1)}.`, erasureKeys: [erasureKey(1)], pieceKeys: [pieceKey(1), pieceKey(2)], tier3Tags: marks }));
    assert.ok(r.ok, JSON.stringify(r.ok ? null : r.rejection));
    assert.deepEqual([r.request.erasureKeys, r.request.pieceKeys, r.request.tier3Tags], [[erasureKey(1)], [pieceKey(1), pieceKey(2)], marks]);
    // Each of its grammar: a piece key where an erasure key goes, and the other way, a key cut short, a mark of a name's tag, of no flag, of a member more.
    invalidAt(text({ erasureKeys: [pieceKey(1)] }), at('erasureKeys'));
    invalidAt(text({ pieceKeys: [erasureKey(1)] }), at('pieceKeys'));
    invalidAt(text({ erasureKeys: ['ek1_TEST'] }), at('erasureKeys'));
    invalidAt(text({ erasureKeys: 'TEST' }), at('erasureKeys'));
    invalidAt(text({ tier3Tags: [mark(PERSON)] }), at('tier3Tags'));
    invalidAt(text({ tier3Tags: [{ tag: amount(1), personal: 'TEST' }] }), at('tier3Tags'));
    invalidAt(text({ tier3Tags: [{ ...mark(amount(1)), value: 'TEST' }] }), at('tier3Tags'));
    // Each once.
    invalidAt(text({ erasureKeys: [erasureKey(1), erasureKey(1)] }), at('erasureKeys'));
    invalidAt(text({ pieceKeys: [pieceKey(3), pieceKey(4), pieceKey(3)] }), at('pieceKeys'));
    invalidAt(text({ tier3Tags: [mark(amount(1)), mark(amount(1), true)] }), at('tier3Tags'));
    // Within the bound: at it read, one past it refused by the schema and, before it, by the route's count of the list as sent.
    const lists: ReadonlyArray<readonly [string, number, (n: number) => unknown]> = [
        ['erasureKeys', WRITE_LIST_BOUND, erasureKey], ['pieceKeys', WRITE_LIST_BOUND, pieceKey], ['tier3Tags', WRITE_LIST_BOUND, (n) => mark(amount(n + 1))],
    ];
    for (const [name, bound, of] of lists) {
        accepted(text({ [name]: Array.from({ length: bound }, (_, i) => of(i)) }), `${name} at its bound`);
        invalidAt(text({ [name]: Array.from({ length: bound + 1 }, (_, i) => of(i)) }), at(name));
        const over = readIngestBody({ ...text({ [name]: Array.from({ length: bound + 1 }, (_, i) => of(i)) }), sealed: sealedFor([PERSON], { namespace: NS }) });
        assert.ok(!over.ok, name);
        assert.deepEqual([over.answer.status, over.answer.body], [400, refusal('invalid_request', {
            issues: [{ path: `/source/${name}`, code: 'too_big', message: `a list of at most ${bound} entries` }],
        })], name);
    }
});

/** An entry of the vocabulary's grammar, invented: its phrase's word count, then 20 base64url characters from a number. */
const entry = (words: 1 | 2 | 3, n: number) => `${words}${n.toString(36).padStart(20, 'A')}`;

test('@lesson a page\'s vocabulary is read into the request, its entries each of their grammar, each once, in the masker\'s order, within what a page holds; refused otherwise, past the bound by the route\'s own count first', () => {
    const entries = [entry(3, 7), entry(1, 1), entry(2, 2)];
    const r = parseIngestionRequest(text({ vocabulary: entries }));
    assert.ok(r.ok, JSON.stringify(r.ok ? null : r.rejection));
    assert.deepEqual(r.request.vocabulary, entries);
    const none = parseIngestionRequest(text());
    assert.ok(none.ok);
    assert.deepEqual(none.request.vocabulary, [], 'no vocabulary, no entry');
    // Each of its grammar: a word count past three, an id, an entry cut short; each once; a list.
    for (const wrong of [['4AAAAAAAAAAAAAAAAAAAA'], [PERSON_ID], [entry(1, 1).slice(1)], [entry(1, 1), entry(2, 2), entry(1, 1)], 'TEST', [7]]) invalidAt(text({ vocabulary: wrong }), at('vocabulary'));
    // Within the bound, what a page within the masker's bound holds: at it read, one past it refused by the schema and, before it, by the route's count.
    assert.equal(MAX_TEXT_ENTRIES, (MAX_CONTENT_UNITS / 2) * 3);
    const many = (n: number) => Array.from({ length: n }, (_, i) => entry((1 + (i % 3)) as 1 | 2 | 3, i));
    accepted(text({ vocabulary: many(MAX_TEXT_ENTRIES) }), 'the vocabulary at its bound');
    invalidAt(text({ vocabulary: many(MAX_TEXT_ENTRIES + 1) }), at('vocabulary'));
    const over = readIngestBody({ ...text({ vocabulary: many(MAX_TEXT_ENTRIES + 1) }), sealed: sealedFor([PERSON], { namespace: NS }) });
    assert.ok(!over.ok);
    assert.deepEqual([over.answer.status, over.answer.body], [400, refusal('invalid_request', {
        issues: [{ path: '/source/vocabulary', code: 'too_big', message: `a list of at most ${MAX_TEXT_ENTRIES} entries` }],
    })]);
    const read = readIngestBody({ ...text({ vocabulary: entries }), sealed: sealedFor([PERSON], { namespace: NS }) });
    assert.ok(read.ok, JSON.stringify(read.ok ? null : read.answer.body));
    assert.deepEqual([read.request.vocabulary, (read.job.source as { vocabulary?: unknown }).vocabulary], [entries, entries], 'the route\'s reading, and the job it holds');
});

// @lesson -- red with the page's entries apart not read (contract.ts, uncounted): the masker's entries of a page's words past a phrase's
// bound are refused as a member no contract names, or dropped before their unit, which then vouches for none of its long words.
test('@lesson a page\'s entries apart, of its words past a phrase\'s bound, are read into the request beside its vocabulary, each of the grammar and once; the two lists together within what a page holds; refused otherwise, past the bound by the route\'s own count first', () => {
    const vocabulary = [entry(1, 1), entry(2, 2)];
    const uncounted = [entry(1, 9)];
    const r = parseIngestionRequest(text({ vocabulary, uncounted }));
    assert.ok(r.ok, JSON.stringify(r.ok ? null : r.rejection));
    assert.deepEqual([r.request.vocabulary, r.request.uncounted], [vocabulary, uncounted]);
    const none = parseIngestionRequest(text({ vocabulary }));
    assert.ok(none.ok);
    assert.deepEqual(none.request.uncounted, [], 'none apart, no entry');
    for (const wrong of [['4AAAAAAAAAAAAAAAAAAAA'], [PERSON_ID], [entry(1, 1).slice(1)], [entry(1, 9), entry(1, 9)], 'TEST', [7]]) invalidAt(text({ uncounted: wrong }), at('uncounted'));
    const many = (n: number, from = 0) => Array.from({ length: n }, (_, i) => entry(1, from + i));
    accepted(text({ vocabulary: many(MAX_TEXT_ENTRIES - 1), uncounted: many(1, MAX_TEXT_ENTRIES) }), 'the two lists at their bound together');
    invalidAt(text({ vocabulary: many(MAX_TEXT_ENTRIES), uncounted: many(1, MAX_TEXT_ENTRIES) }), at('uncounted'));
    const over = readIngestBody({ ...text({ uncounted: many(MAX_TEXT_ENTRIES + 1) }), sealed: sealedFor([PERSON], { namespace: NS }) });
    assert.ok(!over.ok);
    assert.deepEqual([over.answer.status, over.answer.body], [400, refusal('invalid_request', {
        issues: [{ path: '/source/uncounted', code: 'too_big', message: `a list of at most ${MAX_TEXT_ENTRIES} entries` }],
    })]);
    const read = readIngestBody({ ...text({ vocabulary, uncounted }), sealed: sealedFor([PERSON], { namespace: NS }) });
    assert.ok(read.ok, JSON.stringify(read.ok ? null : read.answer.body));
    assert.deepEqual([read.request.uncounted, (read.job.source as { uncounted?: unknown }).uncounted], [uncounted, uncounted], 'the route\'s reading, and the job it holds');
});

test('@lesson the marks are the content\'s Tier 3 tags of the write\'s namespace, one for each and no other: a tag left unmarked, a mark of no tag of the content and one of another namespace refused, 400; a tag of another namespace takes none', () => {
    const body = (content: string, tier3Tags: readonly unknown[]) => ({
        ...text({ content: `Met ${PERSON}, ${content}.`, ...(tier3Tags.length === 0 ? {} : { tier3Tags }) }), sealed: sealedFor([PERSON], { namespace: NS }),
    });
    const read = readIngestBody(body(`TEST paid ${amount(1)} twice, ${amount(1)}, then ${amount(2)} beside ${amount(9, OTHER_NS)}`, [mark(amount(2)), mark(amount(1))]));
    assert.ok(read.ok, JSON.stringify(read.ok ? null : read.answer.body));
    assert.deepEqual(read.request.tier3Tags, [mark(amount(2)), mark(amount(1))], 'the marks in the order the masker gave them');
    assert.equal(readIngestBody(body('TEST paid nothing', [])).ok, true, 'no tag, no mark');
    const markIssue = refusal('invalid_request', { issues: [{ path: '/source/tier3Tags', code: 'custom', message: "a mark for each of the content's Tier 3 tags of its namespace, and no other" }] });
    const refusedCases: ReadonlyArray<readonly [string, readonly unknown[], string]> = [
        [`TEST paid ${amount(1)} and ${amount(2)}`, [mark(amount(1))], 'a tag left unmarked'],
        [`TEST paid ${amount(1)}`, [], 'no mark for the one tag'],
        [`TEST paid ${amount(1)}`, [mark(amount(1)), mark(amount(2))], 'a mark of no tag of the content'],
        [`TEST paid ${amount(1, OTHER_NS)}`, [mark(amount(1, OTHER_NS))], 'a mark of another namespace'],
    ];
    for (const [content, marks, why] of refusedCases) {
        const answer = readIngestBody(body(content, marks));
        assert.ok(!answer.ok, why);
        assert.deepEqual([answer.answer.status, answer.answer.body], [400, markIssue], why);
    }
});

// @lesson -- red with a write's copy marks taken undeclared (services/core/src/http/ingestBody.ts, readIngestBody's copies): it holds that a
// write's mark copies only a tag its envelope declares it copies, of another write, as the masker made it its value.
test('@lesson a write\'s mark copies only a tag its envelope declares, of another write: admitted where declared; refused where undeclared, or of its own namespace, 400', () => {
    const copied = amount(9, OTHER_NS);
    const body = (copies: string) => ({
        ...text({ content: `Met ${PERSON}, TEST paid ${amount(1)}.`, tier3Tags: [{ ...mark(amount(1), true), copies }] }), sealed: sealedFor([PERSON], { namespace: NS }),
    });
    const read = readIngestBody(body(copied), false, [copied]);
    assert.ok(read.ok, JSON.stringify(read.ok ? null : read.answer.body));
    assert.deepEqual(read.request.tier3Tags, [{ tag: amount(1), personal: true, copies: copied }]);
    for (const [why, answer] of [['none declared', readIngestBody(body(copied))], ['another declared', readIngestBody(body(copied), false, [amount(8, OTHER_NS)])],
        ['its own namespace\'s', readIngestBody(body(amount(2)), false, [amount(2)])]] as const) {
        assert.ok(!answer.ok && answer.answer.status === 400, why);
    }
});

// @lesson -- red with the contract that reads no URL writing (contract.ts, urlWritingsV1): a page's pairs are refused as a member no schema
// names, the sealed route's 500 for every page whose URL writes a name otherwise; and red with the pairs read but not held to the anchors.
test('@lesson a page\'s URL writings are read into the request, each pair its two ids of an identity\'s grammar, each one of the anchors\' whatever type won, each pair once, within the bound; refused otherwise, past the bound by the route\'s own count first', () => {
    const ORG_ID = 'fedcba9876543210';
    const ORG = `[ORGANIZATION_${ORG_ID}]`;
    const writing = { writing: ORG_ID, inPlaceOf: PERSON_ID };
    const both = (urlWritingsV1: unknown) => text({ content: `Met ${PERSON} at ${ORG}.`, entityAnchors: [PERSON, ORG], urlWritingsV1 });
    const r = parseIngestionRequest(both([writing]));
    assert.ok(r.ok, JSON.stringify(r.ok ? null : r.rejection));
    assert.deepEqual(r.request.urlWritings, [writing]);
    // Under the claim's map, a person won by a firm: the pair names identities, never a type.
    const won = parseIngestionRequest(both([writing]), new Map([[PERSON_ID, 'ORGANIZATION'], [ORG_ID, 'ORGANIZATION']]));
    assert.ok(won.ok, JSON.stringify(won.ok ? null : won.rejection));
    assert.deepEqual([won.request.entityAnchors, won.request.urlWritings], [[`[ORGANIZATION_${PERSON_ID}]`, ORG], [writing]]);
    // Each id of the grammar, an anchor in its place refused; exactly the two members; each pair once; a list.
    for (const wrong of [[{ ...writing, writing: ORG_ID.toUpperCase() }], [{ ...writing, inPlaceOf: '0123' }], [{ ...writing, inPlaceOf: PERSON }], [{ writing: ORG_ID }],
        [{ ...writing, canonical: 'TEST' }], [writing, { ...writing }], 'TEST', [7]]) invalidAt(both(wrong), at('urlWritingsV1'));
    // Each id one of the anchors', at its own path: a pair of an identity the request tags nowhere covers no row.
    invalidAt(text({ urlWritingsV1: [writing] }), 'source.urlWritingsV1.0.writing');
    invalidAt(text({ content: `Met ${ORG}.`, entityAnchors: [ORG], urlWritingsV1: [writing] }), 'source.urlWritingsV1.0.inPlaceOf');
    // Within the bound, the anchors', as a literal: at it read, one past it refused by the schema and, before it, by the route's count.
    const people = Array.from({ length: 512 }, (_, i) => personAnchor(i));
    const idOf = (n: number) => (people[n % 512] as string).slice('[PERSON_'.length, -1);
    const pairs = (n: number) => Array.from({ length: n }, (_, i) => ({ writing: idOf(i), inPlaceOf: idOf(i + 1 + Math.floor(i / 512)) }));
    accepted(text({ entityAnchors: people, urlWritingsV1: pairs(512) }), 'the URL writings at their bound');
    invalidAt(text({ entityAnchors: people, urlWritingsV1: pairs(513) }), at('urlWritingsV1'));
    const over = readIngestBody({ ...text({ entityAnchors: people, urlWritingsV1: pairs(513) }), sealed: sealedFor(people, { namespace: NS }) });
    assert.ok(!over.ok);
    assert.deepEqual([over.answer.status, over.answer.body], [400, refusal('invalid_request', {
        issues: [{ path: '/source/urlWritingsV1', code: 'too_big', message: 'a list of at most 512 entries' }],
    })]);
    const read = readIngestBody({ ...both([writing]), sealed: sealedFor([PERSON, ORG], { namespace: NS }) });
    assert.ok(read.ok, JSON.stringify(read.ok ? null : read.answer.body));
    assert.deepEqual([read.request.urlWritings, (read.job.source as { urlWritingsV1?: unknown }).urlWritingsV1], [[writing], [writing]], 'the route\'s reading, and the job it holds');
});

// @lesson -- red with a mark's copy dropped from the request (contract.ts, tier3Marks and normalise), or read on a write that is no fact's and
// does not declare it, or of its own write (services/core/src/http/ingestBody.ts): a fact's copy of her value erased with nothing, or a page's
// mark naming any.
test('@lesson a fact\'s mark of a value copied names the other write\'s tag it copies, read into the request and its job; a write that is no fact\'s copying one its envelope does not declare, a fact copying its own write\'s or one value twice, or a copy of no Tier 3 tag, refused, 400', () => {
    const copied = { ...mark(amount(1)), copies: amount(4, OTHER_NS) };
    const body = (tier3Tags: readonly unknown[], memoryId = `8${ID.slice(1)}`) => ({
        ...text({ content: `Met ${PERSON}, TEST paid ${amount(1)} and ${amount(2)}.`, memoryId, tier3Tags }), sealed: sealedFor([PERSON], { namespace: NS }),
    });
    const read = readIngestBody(body([copied, mark(amount(2))]), true);
    assert.ok(read.ok, JSON.stringify(read.ok ? null : read.answer.body));
    assert.deepEqual([read.request.tier3Tags, (read.job.source as { tier3Tags?: unknown }).tier3Tags], [[copied, mark(amount(2))], [copied, mark(amount(2))]],
        'the route\'s reading, and the job it holds');
    const issue = (message: string) => refusal('invalid_request', { issues: [{ path: '/source/tier3Tags', code: 'custom', message }] });
    const none = readIngestBody(body([copied, mark(amount(2))], ID));
    assert.ok(!none.ok);
    assert.deepEqual([none.answer.status, none.answer.body], [400, issue('a value copied of another write, a fact\'s or one its write declares')],
        'a write that is no fact\'s, its copy undeclared');
    const itself = readIngestBody(body([{ ...copied, copies: amount(2) }, mark(amount(2))]), true);
    assert.ok(!itself.ok);
    assert.deepEqual([itself.answer.status, itself.answer.body], [400, issue('a value copied of another write, a fact\'s or one its write declares')],
        'a fact copying its own write');
    assert.equal(readIngestBody(body([copied, { ...mark(amount(2)), copies: copied.copies }]), true).ok, false, 'one value copied twice');
    invalidAt(text({ tier3Tags: [{ ...copied, copies: PERSON }] }), at('tier3Tags'));
    invalidAt(text({ tier3Tags: [copied, { ...mark(amount(2)), copies: copied.copies }] }), at('tier3Tags'));
});

// @lesson -- red with a name kept of the registry's read where no fact sends it, twice, or proposed too (services/core/src/http/ingestBody.ts
// and SealedMaterialSchema's kept): a write keeping an identity of another write's, its anchor read as its own.
test('a name kept of the registry\'s is a fact\'s alone: a write\'s body keeping one refused, 400; a fact\'s reads its anchor by it; one kept twice, or kept and proposed, refused, and an anchor neither proposed nor kept', () => {
    const OTHER = `[PERSON_${'fedcba9876543210'}]`;
    const body = { ...text({ entityAnchors: [PERSON, OTHER] }), sealed: { ...sealedFor([PERSON]), kept: [{ id: 'fedcba9876543210', type: 'PERSON' }] } };
    const write = readIngestBody(body);
    assert.ok(!write.ok);
    assert.deepEqual([write.answer.status, write.answer.body], [400, refusal('invalid_request', {
        issues: [{ path: '/sealed/kept', code: 'custom', message: 'a chat\'s fact alone keeps names of the registry\'s' }],
    })]);
    const asFact = { ...body, source: { ...body.source, memoryId: `8${ID.slice(1)}` } };
    const fact = readIngestBody(asFact, true);
    assert.ok(fact.ok, JSON.stringify(fact));
    if (fact.ok) assert.deepEqual(fact.request.entityAnchors, [PERSON, OTHER]);
    for (const kept of [[{ id: 'fedcba9876543210', type: 'PERSON' }, { id: 'fedcba9876543210', type: 'PERSON' }], [{ id: PERSON_ID, type: 'PERSON' }]]) {
        assert.equal(readIngestBody({ ...asFact, sealed: { ...asFact.sealed, kept } }, true).ok, false, JSON.stringify(kept));
    }
    assert.equal(readIngestBody({ ...asFact, sealed: sealedFor([PERSON]) }, true).ok, false, 'an anchor neither proposed nor kept');
});

// @lesson -- red with a proposed identity's word keys read of no grammar, or on an identity no person's name is (contract.ts,
// SealedMaterialSchema's words): the claim kept them, and a question read another word as the person's.
test('a proposed identity carries word keys as a person\'s name alone, eight of their grammar, each once; any other refused', () => {
    const key = (n: number) => `mw1_${n.toString(16).padStart(64, '0')}`;
    const keys = (n: number) => Array.from({ length: n }, (_, k) => key(k));
    const [identity] = sealedFor([PERSON]).identities;
    const read = (i: unknown) => readIngestBody({ ...text({ entityAnchors: [PERSON] }), sealed: { ...sealedFor([PERSON]), identities: [i] } }).ok;
    assert.deepEqual([read(identity), read({ ...identity, words: keys(8) }), read({ ...identity, type: 'ORGANIZATION' })], [true, true, true]);
    const others = [{ ...identity, type: 'ORGANIZATION', words: keys(8) }, { ...identity, words: [] }, { ...identity, words: keys(2) }, { ...identity, words: [...keys(7), key(1)] },
        { ...identity, words: keys(9) }, { ...identity, words: [...keys(7), `ml1_${'0'.repeat(64)}`] }];
    assert.deepEqual(others.map(read), others.map(() => false));
});

// @lesson -- red with a name that a card's words alone read refused, or its mark dropped (contract.ts, SealedMaterialSchema's partsOnly); red with the
// mark taken of a value, which no write reads in part.
test('a proposed name carries the mark of one read in part, true alone; a value never', () => {
    const [name] = sealedFor([PERSON]).identities;
    const read = (i: Readonly<Record<string, unknown>>) => { const body = readIngestBody({ ...text({ entityAnchors: [`[${String(i.type)}_${PERSON_ID}]`] }), sealed: { ...sealedFor([PERSON]), identities: [i] } }); return body.ok && body.sealed.identities.map((one) => one.partsOnly); };
    assert.deepEqual([read({ ...name }), read({ ...name, partsOnly: true }), read({ ...name, type: 'LOCATION', partsOnly: true })], [[undefined], [true], [true]]);
    const value = { ...name, class: 'email', type: 'EMAIL' };
    assert.deepEqual([read(value), read({ ...value, partsOnly: true }), read({ ...name, partsOnly: false })], [[undefined], false, false]);
});

// @lesson -- red with the contract taking no replacement (contract.ts, TextIngestionRequestSchema's replaces), one of no form, or one beside a
// page's or an item's provenance: the core bound nothing, bound what no memory id can, or read a page as a memory.
test('a replacement is read of its form, a memory\'s write alone: its document\'s id, why, and a version from 1 where it names one; never beside a page or an item', () => {
    const replaces = { document: `doc_${'a'.repeat(32)}`, because: 'wrong', version: 3 };
    const read = parseIngestionRequest(text({}, { replaces }));
    assert.ok(read.ok, JSON.stringify(read));
    assert.deepEqual(read.request.replaces, replaces);
    const plain = parseIngestionRequest(text());
    assert.ok(plain.ok && !('replaces' in plain.request), 'none, and no member');
    accepted(text({}, { replaces: { document: replaces.document, because: 'changed' } }), 'no version named');
    for (const bad of [{ ...replaces, document: `mem_${'a'.repeat(32)}` }, { ...replaces, because: 'outdated' }, { ...replaces, version: 0 }, { ...replaces, version: 1.5 },
        { ...replaces, version: 2_147_483_648 }, { ...replaces, extra: 1 }, { because: 'wrong' }, { document: replaces.document }]) {
        invalidAt(text({}, { replaces: bad }), 'replaces');
    }
    invalidAt(text({ pageMetadata: { sourceDoc: PDF, pageNumber: 1, docType: 'pdf' } }, { replaces }), 'replaces');
    invalidAt(text({}, { replaces, metadata: { source: 'drive', externalId: 'doc-1' } }), 'replaces');
});
