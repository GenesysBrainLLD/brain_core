// A counter's control in a lesson's hands (counting.ts, Control): its counts as the lesson spends them, its routes as the run asked them,
// and, where a lesson gives one, another reading in the place of its own.

import { asJson } from '../contracts.ts';
import type { Control } from '../counting.ts';
import type { Counts } from '../counter.ts';

export const CAPS = { model: 120, vectors: 80 };

export function counted(instead: (reads: number) => unknown = () => undefined) {
    const counts: { -readonly [K in keyof Counts]: Counts[K] } = {
        counter: 'c1', started: '2026-12-17T10:00:00.000Z', run: null, state: 'closed', caps: CAPS, model: 0, vectors: 0, callers: { core: 0, masker: 0, release: 0 }, byFormat: {}, pending: 0,
        refused: { closed: 0, unread: 0, cap: 0, stopped: 0, no_model_path: 0 }, failed: [],
    };
    const routes: string[] = [];
    let reads = 0;
    const control: Control = async (route, body) => {
        routes.push(route.replace(/\?.*/, ''));
        if (route === '/open') Object.assign(counts, { run: asJson(body).run, state: 'open' });
        if (route === '/end') counts.state = 'ended';
        if (route.startsWith('/counts?')) reads += 1;
        const given = route.startsWith('/counts?') ? instead(reads) : undefined;
        return { status: 200, body: structuredClone(given === undefined ? counts : given) };
    };
    /** Calls sent on: the core's of the model, the masker's for vectors, and the release's. */
    const spend = (model: number, vectors: number, release = 0): void => {
        const { core, masker, release: released } = counts.callers;
        Object.assign(counts, {
            model: counts.model + model + release, vectors: counts.vectors + vectors, byFormat: { search_answer: counts.model + model + release },
            callers: { core: core + model, masker: masker + vectors, release: released + release },
        });
    };
    return { control, counts, routes, spend };
}
