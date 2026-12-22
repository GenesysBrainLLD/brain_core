// The largest masked ingest as the budget's suites take it (services/core/src/http/bodyStructure.test.ts, which counts it, and
// services/core/src/http/bodyBudget.test.ts, which sends it): a page's -- its provenance typed, the connector item's six keys in its
// metadata --, each list of its source at its bound, the content holding a Tier 3 tag for each mark, its vocabulary's entries, counted and
// not, at theirs together, and what the masker sealed beside it at its own: 512 identities, a value each at its width, the most pieces of a
// dictionary each at the most a piece takes. The keys of the words of a person's name, which an identity may carry too, are left out
// (services/core/src/http/ingestBody.ts, LARGEST_INGEST_BODY).

import {
    MAX_DICTIONARY_BLOB_BYTES, MAX_DICTIONARY_PIECES, MAX_ENTITY_ANCHORS, MAX_MENTION_LOOKUP_PAIRS, MAX_URL_WRITINGS, MAX_WRITE_ENTRIES, MAX_WRITE_KEYS, MAX_WRITE_TIER3_TAGS,
} from '../../ingest/contract.ts';
import { blobUnder, commitmentOf } from '../../repositories/testing/maskedJob.ts';

const hex = (n: number, width: number) => n.toString(16).padStart(width, '0');

export function largestIngest() {
    const ids = Array.from({ length: MAX_ENTITY_ANCHORS }, (_, i) => hex(i, 16));
    const piece = Buffer.from(blobUnder(0, 0xab, MAX_DICTIONARY_BLOB_BYTES)).toString('base64url');
    const blob = Buffer.from(blobUnder(0)).toString('base64url');
    const namespace = 'c'.repeat(16);
    const tags = Array.from({ length: MAX_WRITE_TIER3_TAGS }, (_, i) => `[AMOUNT_${namespace}_${i + 1}]`);
    return {
        source: {
            type: 'text', content: `Met someone, paid ${tags.join(' ')}.`, memoryId: `0${'a'.repeat(31)}`, entityAnchors: ids.map((id) => `[PERSON_${id}]`), epoch: 0,
            mentionLookupV1: Array.from({ length: MAX_MENTION_LOOKUP_PAIRS }, (_, i) => ({
                key: `ml1_${hex(i, 64)}`, id: ids[i >> 1], component: i % 2 === 0 ? 'first' : 'surname', version: 1,
            })),
            urlWritingsV1: Array.from({ length: MAX_URL_WRITINGS }, (_, i) => ({ writing: ids[i % ids.length], inPlaceOf: ids[(i + 1) % ids.length] })),
            erasureKeys: Array.from({ length: MAX_WRITE_KEYS }, (_, i) => `ek1_${hex(i, 64)}`),
            pieceKeys: Array.from({ length: MAX_WRITE_KEYS }, (_, i) => `ec1_${hex(i, 64)}`),
            tier3Tags: tags.map((tag, i) => ({ tag, personal: i % 2 === 0 })),
            vocabulary: Array.from({ length: MAX_WRITE_ENTRIES - 1 }, (_, i) => `${1 + (i % 3)}${hex(i, 20)}`),
            uncounted: [`1${hex(MAX_WRITE_ENTRIES, 20)}`],
            pageMetadata: { sourceDoc: `pdf_${'b'.repeat(16)}`, pageNumber: 1, docType: 'pdf' },
        },
        metadata: { source: 'drive', externalId: 'x', container: 'c', sourceUrl: 'https://example.com/x', connectorKind: 'document', titleBlob: 't' },
        sealed: {
            identities: ids.map((id) => ({ id, class: 'name', type: 'PERSON', commitment: commitmentOf(id) })),
            namespace,
            dictionary: Array.from({ length: MAX_DICTIONARY_PIECES }, () => piece),
            values: ids.map((id) => ({ id, blob })),
            epoch: 0,
            maskedBy: '{"schema":"gbtag/1"}',
            fingerprint: 'f'.repeat(64),
            redactedLarge: 0,
        },
    };
}
