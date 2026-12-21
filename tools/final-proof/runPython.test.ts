// The final proof's Python SDK leg on the doubles (testing/proofWorld.ts), in the Python suites' job (tools/tests/shards.ts, PYTHON_FILES):
// the question asked from the Python SDK under each reach, with and without its mark, its text the SDK's own shown_text. Skipped where
// no interpreter is named (GENESYSBRAIN_PYTHON), as the other Python suites are.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PYTHON, PYTHON_MISSING } from '../clients/testing/python.ts';
import { provenOnDoubles } from './testing/proofWorld.ts';

// @lesson -- red with the Python SDK's text read otherwise than its reader reads it (tools/final-proof/askPython.py; the SDK's shown_text):
// a value withheld by the reader's key counted as left out, or one shown counted as a tag; a masked text holding a value, or an answer
// that reads right, counted otherwise.
test('@lesson the proof\'s Python leg on the doubles: the clear reads the person and the date, a masking key the person\'s tag, its cone at the default level the words of no rendering, marked or not, each omission the reader\'s key\'s', {
    skip: PYTHON === '' ? PYTHON_MISSING : false, timeout: 300_000,
}, async (t) => {
    const { cells } = await provenOnDoubles(t, ['python_sdk'], PYTHON);
    const held = (name: string) => Object.fromEntries(Object.entries(cells.find((c) => c.cell === name)?.outcomes ?? {}).filter(([, n]) => n > 0));
    for (const marked of ['unmarked', 'marked']) {
        assert.deepEqual(held(`python_sdk clear ${marked}`), { shown: 2 }, `clear ${marked}`);
        assert.deepEqual(held(`python_sdk levels_mask ${marked}`), { shown: 1, tag_left: 1 }, `levels_mask ${marked}`);
        assert.deepEqual(held(`python_sdk cone_default ${marked}`), { shown: 1, withheld: 1 }, `cone_default ${marked}`);
    }
    assert.ok(cells.every((c) => c.protections.none === 0 && c.outsideKey === 0 && c.inClear === 0), JSON.stringify(cells));
    assert.deepEqual(cells.filter((c) => c.readable !== (/ clear /u.test(c.cell) ? c.asks : 0)).map((c) => c.cell), [], 'an answer in clear reads right, a masked one never');
});
