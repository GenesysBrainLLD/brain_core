// When the final proof's corpus is in (stages.ts), on the worker's lines written here: each document's newest version's own end, never a
// version before it, so that no question is asked while a document's last pages are still read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stagesEnded } from './stages.ts';

const line = (documentId: string, version: number, stage: number, state: string) =>
    `worker ${JSON.stringify({ severity: 'INFO', message: 'job_attempt_ended', documentId, version, stage, attempt: 1, state })}`;

// @lesson -- red with a document taken as ended at any version's third stage (stages.ts, stagesEnded): a document of three pages asked of
// while its last two are read, the answers counting omissions no protection and no model made.
test('@lesson a document is in once its newest version\'s third stage succeeded, or a stage of that version ended for good; a version before it says nothing', () => {
    const newest = new Map([['doc_a', 3], ['doc_b', 1]]);
    const lines = [line('doc_a', 1, 3, 'succeeded'), line('doc_a', 2, 3, 'succeeded'), line('doc_b', 1, 1, 'succeeded'), 'api {"message":"http_answered"}'];
    assert.deepEqual(stagesEnded(lines, newest), { ended: new Map(), left: ['doc_a', 'doc_b'] }, 'versions before the newest, and a first stage alone');
    const later = [...lines, line('doc_a', 3, 2, 'retried'), line('doc_a', 3, 3, 'succeeded'), line('doc_b', 1, 2, 'failed')];
    assert.deepEqual(stagesEnded(later, newest), { ended: new Map([['doc_a', 'succeeded'], ['doc_b', 'failed at stage 2']]), left: [] });
});
