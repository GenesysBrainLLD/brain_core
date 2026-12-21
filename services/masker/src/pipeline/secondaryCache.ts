// The cache of a document's secondary texts: what the model is asked of a text alone -- a switched-off container's in the second reading
// (pipeline/mask.ts), a name's run, a column's label and value (pipeline/alone.ts) --, kept for the pages of one document's session
// (calls/sessions.ts), so that a text the document writes again -- a heading, an organization's name on every page -- is read by the model
// once. THE KEY: an imprint of the model's identity and of the exact text handed the model -- SHA-256 of the two, each written as its length
// in UTF-8 bytes, a colon and its bytes; the identity as the stamp records the model (maskedBy.ts): the port's identity and the pinned
// description's configuration --, never the clear text. Another model, or the same text read otherwise, is another key. THE VALUE: the
// model's spans for that text as the port gave them, frozen, never a decision: which of them the container decides for, the profile, the
// registry and the rest of the page decide again at every occurrence, as without the cache. THE PROPERTY: every page is masked exactly as
// without it, since the runtime reads each text of a call alone (services/masker/ner-runtime/server.py, detect_all): a text's spans are the
// same whatever other texts its call carries; a call the model fails writes nothing. It logs nothing: its counts are the call's line's.

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { canonicalJson } from '../canonicalJson.ts';
import { configurationOf, NER_MODEL } from '../ner/model.ts';
import type { NerIdentity, NerPort, NerSpan } from '../ner/port.ts';

/**
 * The most texts one session's cache holds; past it, the oldest written goes first. The development corpus holds at most 205 in a session,
 * with the organizations switched off. Provisional, to the final benchmark.
 */
export const SECONDARY_TEXTS_MOST = 1024;

/** What a cache did, since it was made: texts asked, sent to the model, answered by it, written out by its bound, and emptied by its session. */
export type SecondaryCounts = { readonly asked: number; readonly sent: number; readonly answered: number; readonly evicted: number; readonly dropped: number };

/** The imprint of a text the model reads under its identity: the key. */
export function imprintOf(identity: NerIdentity, text: string): string {
    const hash = createHash('sha256');
    for (const part of [canonicalJson({ ...identity, configuration: configurationOf(NER_MODEL) }), text]) {
        const bytes = Buffer.from(part, 'utf8');
        hash.update(`${bytes.byteLength}:`);
        hash.update(bytes);
    }
    return hash.digest('hex');
}

const frozen = (spans: readonly NerSpan[]): readonly NerSpan[] => Object.freeze(spans.map((s) => Object.freeze({ ...s })));

export class SecondaryCache {
    readonly #entries = new Map<string, readonly NerSpan[]>();
    readonly #most: number;
    #asked = 0;
    #sent = 0;
    #answered = 0;
    #evicted = 0;
    #dropped = 0;

    constructor(most: number = SECONDARY_TEXTS_MOST) {
        if (!Number.isSafeInteger(most) || most < 1) throw new RangeError('a cache holds one text at least');
        this.#most = most;
        // The instance frozen too, its private fields still its own: no caller redefines what a later page of the session reads.
        Object.freeze(this);
    }

    /**
     * The model's spans of each text, in the order given, as port.detect gives them: those the cache holds from it, the others asked of the
     * model in one call -- each text once -- and written. Rejects as port.detect does, and then writes nothing.
     */
    async read(port: NerPort, texts: readonly string[], signal: AbortSignal): Promise<readonly (readonly NerSpan[])[]> {
        const keys = texts.map((t) => imprintOf(port.identity, t));
        const answers: Array<readonly NerSpan[] | undefined> = keys.map((k) => this.#entries.get(k));
        this.#asked += texts.length;
        const missing = new Map<string, number>();
        answers.forEach((held, i) => {
            if (held !== undefined) this.#answered += 1;
            else if (!missing.has(keys[i] as string)) missing.set(keys[i] as string, i);
        });
        if (missing.size === 0) return answers as readonly (readonly NerSpan[])[];
        const order = [...missing.values()];
        const got = await port.detect(order.map((i) => texts[i] as string), signal);
        this.#sent += order.length;
        const fetched = new Map<string, readonly NerSpan[]>();
        order.forEach((i, k) => {
            const spans = frozen(got[k] ?? []);
            fetched.set(keys[i] as string, spans);
            this.#write(keys[i] as string, spans);
        });
        return answers.map((held, i) => held ?? (fetched.get(keys[i] as string) as readonly NerSpan[]));
    }

    #write(key: string, spans: readonly NerSpan[]): void {
        if (this.#entries.has(key)) return;
        while (this.#entries.size >= this.#most) {
            this.#entries.delete(this.#entries.keys().next().value as string);
            this.#evicted += 1;
        }
        this.#entries.set(key, spans);
    }

    /** Every text dropped, its session's word: an erasure in the project, the document's end. */
    clear(): void {
        this.#dropped += this.#entries.size;
        this.#entries.clear();
    }

    counts(): SecondaryCounts {
        return { asked: this.#asked, sent: this.#sent, answered: this.#answered, evicted: this.#evicted, dropped: this.#dropped };
    }
}
Object.freeze(SecondaryCache.prototype);
Object.freeze(SecondaryCache);
