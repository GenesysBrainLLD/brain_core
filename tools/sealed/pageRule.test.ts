// A page's members read twice, by the masker (services/masker/src/envelope/payload.ts, readIngestPayload) and by the core's contract
// (services/core/src/ingest/contract.ts, parseIngestionRequest), on the same provenance: the two take and refuse the same ones, one
// reading of the rule (packages/masker-wire, pageMembersIssue), so that no half a page -- one of sourceDoc, pageNumber and docType without
// the pair -- passes the masker for the core to refuse after the model has read the page. In tools/, the two services' suites reaching
// neither the other.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseIngestionRequest } from '../../services/core/src/ingest/contract.ts';
import { MaskerRefused } from '../../services/masker/src/calls/refusal.ts';
import { readIngestPayload } from '../../services/masker/src/envelope/payload.ts';

const MEMORY_ID = `0${'a'.repeat(31)}`;
const CONTENT = 'TEST document';
const PDF = 'pdf_0123456789abcdef';
const VERSION = 'd'.repeat(32);

/** Whether the masker takes a payload of this provenance, and whether the core's contract takes it as the masker passes it on. */
function readings(provenance: Readonly<Record<string, unknown>>, content = CONTENT): { readonly masker: boolean; readonly core: boolean } {
    let masker: boolean;
    try {
        readIngestPayload(Buffer.from(JSON.stringify({ memoryId: MEMORY_ID, content, provenance })));
        masker = true;
    } catch (error) {
        if (!(error instanceof MaskerRefused)) throw error;
        masker = false;
    }
    const core = parseIngestionRequest({ source: { type: 'text', content, memoryId: MEMORY_ID, entityAnchors: [], epoch: 0 }, metadata: provenance }).ok;
    return { masker, core };
}

test('the masker and the core read a page\'s members alike: half a page refused by both, with a list or not; a whole page, its type, its version\'s list and id taken by both', () => {
    const page = { sourceDoc: PDF, pageNumber: '2' };
    const inputs: ReadonlyArray<readonly [Readonly<Record<string, unknown>>, boolean]> = [
        // Each member alone, half a page; then the three together, the positive control.
        [{ sourceDoc: PDF }, false], [{ pageNumber: '1' }, false], [{ docType: 'pdf' }, false], [{ sourceDoc: PDF, pageNumber: '1', docType: 'pdf' }, true],
        // And beside them: the pairs that are still half a page, with a list or without; the list and its id, together, the page among them.
        [{ sourceDoc: PDF, docType: 'pdf' }, false], [{ pageNumber: '1', docType: 'pdf' }, false],
        [{ sourceDoc: PDF, pages: '1-3', version: VERSION }, false], [{ pageNumber: '2', pages: '1-3', version: VERSION }, false], [{ pages: '1-3', version: VERSION }, false],
        [page, true], [{ ...page, pages: '1-3', version: VERSION }, true], [{ ...page, pages: '2', version: VERSION, docType: 'pdf' }, true],
        [{ ...page, pages: '1,3', version: VERSION }, false], [{ ...page, pages: '1-3' }, false], [{ ...page, version: VERSION }, false],
        [{ ...page, pages: '1-3,4-5', version: VERSION }, false], [{ ...page, pages: '1-3', version: VERSION.toUpperCase() }, false],
        [{ ...page, lastPage: '3' }, false],
    ];
    for (const [provenance, taken] of inputs) {
        assert.deepEqual(readings(provenance), { masker: taken, core: taken }, JSON.stringify(provenance));
    }
    // An empty content, a page's alone: the two alike again.
    assert.deepEqual(readings({ ...page, pages: '1-3', version: VERSION }, ''), { masker: true, core: true });
    assert.deepEqual(readings({ sourceDoc: PDF }, ''), { masker: false, core: false });
});

test('the masker and the core read `closes` alike: beside a page sent alone, of the version grammar, taken by both; beside a version, without a page, or of another grammar, refused by both, the masker before any detector', () => {
    const page = { sourceDoc: PDF, pageNumber: '2' };
    const inputs: ReadonlyArray<readonly [Readonly<Record<string, unknown>>, boolean]> = [
        [{ ...page, closes: VERSION }, true], [{ ...page, docType: 'pdf', closes: VERSION }, true],
        [{ ...page, pages: '1-3', version: VERSION, closes: VERSION }, false], [{ closes: VERSION }, false], [{ sourceDoc: PDF, closes: VERSION }, false],
        [{ ...page, closes: VERSION.toUpperCase() }, false], [{ ...page, closes: 'd'.repeat(31) }, false], [{ ...page, closes: 'd'.repeat(33) }, false],
        [{ ...page, closes: '' }, false], [{ ...page, closes: `${VERSION}\n` }, false], [{ ...page, closes: 7 }, false],
    ];
    for (const [provenance, taken] of inputs) {
        assert.deepEqual(readings(provenance), { masker: taken, core: taken }, JSON.stringify(provenance));
    }
});
