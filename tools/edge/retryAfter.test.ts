// The wait a refusal names, at both doors: each code whose step has its caller ask again after Retry-After carries one, whoever makes the
// refusal and whatever else it says, and no other code does (packages/surface/src/problems.ts, waits). The core's problem and the edge's, each
// built by its one maker; a write the gate refuses while its Space is rekeyed; and what the core refused, as the edge passes it on.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { EDGE_CODES, PROBLEMS, type ProblemCode } from '../../packages/surface/src/problems.ts';
import { refusedWrite } from '../../services/core/src/http/ingestRoute.ts';
import { RETRY_AFTER_SECONDS, problem as coreProblem, refused } from '../../services/core/src/http/problem.ts';
import { EDGE_RETRY_AFTER_SECONDS, problem as edgeProblem } from '../../services/masker/src/edge/answers.ts';
import { passedOn } from '../../services/masker/src/edge/work.ts';

const CODES = Object.keys(PROBLEMS) as ProblemCode[];
/** The codes whose step, as the table writes it, tells its reader to wait for the header. */
const WAITING = CODES.filter((code) => /after Retry-After/u.test(PROBLEMS[code].nextStep));
const waitOf = (answer: { readonly headers?: Readonly<Record<string, string>> | undefined }): string | undefined => answer.headers?.['retry-after'];

// @lesson -- red with a wait given by a list of the codes, or by each route that remembers it (services/core/src/http/problem.ts;
// services/masker/src/edge/answers.ts): `space_rekeying` tells its reader to ask again after a header no door sends.
test('@lesson a refusal whose step names Retry-After carries it at each door, by the table: the two doors\' own, a Space\'s rekeying, and what the core refused as the edge passes it on; a longer wait that its maker knows is kept, and no other refusal has one', () => {
    assert.ok(WAITING.includes('space_rekeying') && WAITING.includes('deadline_exceeded') && WAITING.length >= 5, WAITING.join(', '));
    for (const code of CODES) {
        const [core, edge] = WAITING.includes(code) ? [String(RETRY_AFTER_SECONDS), String(EDGE_RETRY_AFTER_SECONDS)] : [undefined, undefined];
        assert.deepEqual([waitOf(coreProblem(code)), waitOf(refused(code, { detail: 'TEST' })), waitOf(edgeProblem(code))], [core, core, edge], code);
        if (WAITING.includes(code)) assert.deepEqual([waitOf(coreProblem(code, {}, { 'retry-after': '61' })), waitOf(edgeProblem(code, {}, { 'retry-after': '61' }))], ['61', '61'], `${code}: its maker's own`);
        // At the edge a code its operation declares passes with its wait; one it does not is the edge's 503, with its own, or its 500.
        const { status } = PROBLEMS[code];
        const passed = passedOn({ status, code } as Parameters<typeof passedOn>[0], new Set(CODES));
        assert.equal(waitOf(passed), edge, `${code}, passed on`);
        const unlisted = passedOn({ status, code } as Parameters<typeof passedOn>[0], new Set());
        assert.equal(waitOf(unlisted), status === 503 ? String(EDGE_RETRY_AFTER_SECONDS) : undefined, `${code}, undeclared`);
    }
    assert.equal(waitOf(refusedWrite({ ok: false, reason: 'space_rekeying', currentEpoch: 3 } as unknown as Parameters<typeof refusedWrite>[0])), String(RETRY_AFTER_SECONDS), 'a write refused while its Space is rekeyed');
    assert.ok(EDGE_CODES.length > 0 && EDGE_CODES.filter((code) => WAITING.includes(code as ProblemCode)).every((code) => waitOf(edgeProblem(code as ProblemCode)) !== undefined));
});
