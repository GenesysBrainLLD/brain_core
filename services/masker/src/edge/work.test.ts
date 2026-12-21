// A masking's refusals as the edge answers them (edge/work.ts, maskingRefused): a page past the masker's bound -- its identities, its
// dictionary, the time its call has to read it -- the client's to send smaller, 413 content_too_long naming the cause at its member; a
// budget run out behind other calls, 503 deadline_exceeded, to send again.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { maskingRefused } from './work.ts';

// @lesson -- red with a page its masker cannot read in its call's time answered as any refusal of no answer here (edge/work.ts,
// maskingRefused): the core's defect, a 500, at the edge.
test('@lesson a page its masker cannot read in its call\'s time is answered at the edge as at the route: 413 content_too_long naming content_too_slow at its member; a budget run out, 503 deadline_exceeded', () => {
    for (const code of ['content_too_slow', 'too_many_identities'] as const) {
        const answer = maskingRefused(code, '/content');
        assert.deepEqual([answer.status, answer.problem, (answer.body as { readonly issues?: unknown }).issues, answer.refusal],
            [413, 'content_too_long', [{ path: '/content', code }], code], code);
    }
    const late = maskingRefused('deadline_passed', '/content');
    assert.deepEqual([late.status, late.problem, late.refusal], [503, 'deadline_exceeded', 'deadline_passed'], 'the control');
});
