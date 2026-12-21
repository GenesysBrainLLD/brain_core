// A NER port that answers each window with the real model's recorded answer for that window's text, and refuses a window it holds no
// answer for: a lesson that replays the real runtime's spans can then never pass on a window the runtime did not read. Its spans are the
// runtime's answer as the adapter gives it, UTF-16 code units of the window's text, end exclusive, each checked against the surface the
// recording wrote beside it; a reading the recording gives is given whatever its score, as the runtime gave it -- the runtime answers
// each label past its own threshold.
//
// Deterministic: no clock, no randomness; every call is recorded.

import { TAG_TYPE, type Reading } from '../../categories.ts';
import { NER_MODEL } from '../model.ts';
import type { NerIdentity, NerPort, NerSpan } from '../port.ts';

/** One reading of a recorded answer: its start and end in UTF-16 code units, its category, its score, and the surface it covers. */
export type RecordedReading = readonly [start: number, end: number, category: Reading, score: number, surface: string];

/** A window's text and the real model's readings of it. */
export type RecordedWindow = { readonly text: string; readonly spans: readonly RecordedReading[] };

/** A window the recording holds no answer for: the lesson asked the model something the runtime never read. */
export class UnrecordedWindow extends Error {
    constructor(text: string) {
        super(`no recorded answer for the window ${JSON.stringify(text.length > 80 ? `${text.slice(0, 80)}...` : text)}`);
    }
}

const RECORDED_IDENTITY: NerIdentity = {
    model: NER_MODEL.model,
    revision: NER_MODEL.revision,
    threshold: NER_MODEL.threshold,
    labels: NER_MODEL.labelsVersion,
    runtime: 'recorded',
};

/** The port, over windows recorded by their text: a span whose offsets do not cover its surface is refused when the port is made. */
export function recordedNer(windows: readonly RecordedWindow[]): NerPort & { readonly calls: string[][] } {
    const answers = new Map<string, NerSpan[]>();
    for (const window of windows) {
        const spans = window.spans.map(([start, end, category, score, surface]) => {
            if (window.text.slice(start, end) !== surface) throw new Error(`a recorded span does not cover its surface: ${JSON.stringify(surface)}`);
            return { start, end, category, type: TAG_TYPE[category], score };
        });
        answers.set(window.text, spans);
    }
    const calls: string[][] = [];
    return {
        calls,
        identity: RECORDED_IDENTITY,
        maxChars: NER_MODEL.limits.maxChars,
        async detect(texts) {
            calls.push([...texts]);
            return texts.map((text) => {
                const spans = answers.get(text);
                if (spans === undefined) throw new UnrecordedWindow(text);
                return spans.map((s) => ({ ...s }));
            });
        },
    };
}
