// The double of the NER every suite of the masker runs on. It stubs what the model finds -- the names and values a test gives it, each
// with what the model reads it as -- and never what the model refuses or how it fails, which it does as the real model behind the adapter
// does (services/masker/ner-runtime/server.py): a double that read what the real one refuses would make every suite on it vacuous. Its
// offsets are UTF-16 code units, as the adapter maps the runtime's code points. A surface is found at every occurrence, as gliner2 2.1.0
// marks it (measured: eleven occurrences of four names, eleven spans; `occurrences: 'first'` stands for a model that marks a name once),
// and in any case, since the library lowercases every word before its tokenizer. A text longer than maxChars is refused, never cut short,
// and so is one holding a lone surrogate, which the tokenizer cannot encode (measured: the library fails on it; the runtime answers 413);
// a refusal holds for the whole call. A reading under its reading's threshold (READING_THRESHOLD) or scored past 1 is no answer of the
// runtime: the adapter refuses an answer that holds one, NerUnavailable, as the double does. An aborted call rejects with NerTimedOut, at
// the abort, even when the double was told to hang. Deterministic: no clock, no randomness; every call is recorded.

import { TAG_TYPE, type Reading } from '../../categories.ts';
import type { NameType } from '../../entities.ts';
import { NER_MODEL, READING_THRESHOLD } from '../model.ts';
import { wordsSpaced } from '../spaced.ts';
import { NerRefused, NerTimedOut, NerUnavailable, type NerIdentity, type NerPort, type NerSpan } from '../port.ts';

export type DoubleName = { readonly surface: string; readonly category: Reading; readonly score?: number };

/** Three letters a number names, 0 to 17,575: what tells invented names apart where a digit would be read as a detector's value. */
export const letters = (n: number): string => String.fromCharCode(97 + Math.floor(n / 676) % 26, 97 + Math.floor(n / 26) % 26, 97 + n % 26);

/** A name a suite gives by its tag type, read as the category that type stands for here: a person, an organization, a city. */
export function nameOf(surface: string, type: NameType, score?: number): DoubleName {
    const category: Reading = type === 'PERSON' ? 'person' : type === 'ORGANIZATION' ? 'organization' : 'city';
    return { surface, category, ...(score === undefined ? {} : { score }) };
}

export type NerDoubleOptions = {
    /** The names and values the double finds, each at every occurrence (or the first) of its surface, as a whole word in any case. */
    readonly names?: readonly DoubleName[];
    readonly occurrences?: 'every' | 'first';
    /** Every reading, as the runtime gives them: two readings of one stretch both. By default one span per stretch, longest first. */
    readonly overlapping?: boolean;
    /** The longest text read whole; the runtime's own by default. */
    readonly maxChars?: number;
    /**
     * `unavailable`: every call rejects with NerUnavailable. `hang`: no call answers until its signal aborts. `timeout`: every call rejects with
     * NerTimedOut, as the adapter's own bound on a request does, its caller's signal not aborted.
     */
    readonly fail?: 'unavailable' | 'hang' | 'timeout';
    readonly identity?: NerIdentity;
};

export type NerDoubleCall = { readonly kind: 'detect'; readonly texts: readonly string[] };

const DOUBLE_IDENTITY: NerIdentity = {
    model: NER_MODEL.model,
    revision: NER_MODEL.revision,
    threshold: NER_MODEL.threshold,
    labels: NER_MODEL.labelsVersion,
    runtime: 'double',
};

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const WORD = /[\p{L}\p{N}\p{M}_]/u;

/**
 * The text in lowercase, and for each of its units the offset of the code point of the text it came from: a lowercase may be longer than
 * its letter ("İ" is two units), so an index of the lowercase is not one of the text. The whole text is lowercased at once; a final sigma,
 * the one mapping that reads its neighbours, keeps its length.
 */
function lowered(text: string): { readonly lower: string; readonly from: readonly number[] } {
    const from: number[] = [];
    for (let i = 0; i < text.length;) {
        const ch = String.fromCodePoint(text.codePointAt(i) as number);
        for (let k = ch.toLowerCase().length; k > 0; k--) from.push(i);
        i += ch.length;
    }
    from.push(text.length);
    const lower = text.toLowerCase();
    if (lower.length !== from.length - 1) throw new Error('the double cannot map this text\'s lowercase back to it');
    return { lower, from };
}

function find(text: string, names: readonly DoubleName[], first: boolean, overlapping: boolean): NerSpan[] {
    const { lower, from } = lowered(text);
    // A match of the lowercase that starts or ends inside the lowercase of one code point is no match of the text.
    const boundary = (j: number) => j === 0 || j === lower.length || from[j - 1] !== from[j];
    const found: NerSpan[] = [];
    // Longer surfaces first, so that "Alice Walker" is taken before "Alice" inside it.
    // A surface as written, and as the model is sent it, its words spaced (ner/spaced.ts, wordsSpaced).
    const forms = names.flatMap((name) => {
        const spaced = wordsSpaced(name.surface)?.text;
        return spaced === undefined || spaced === name.surface ? [name] : [name, { ...name, surface: spaced }];
    });
    for (const name of forms.sort((a, b) => b.surface.length - a.surface.length)) {
        const needle = name.surface.toLowerCase();
        if (needle.length === 0) continue;
        for (let j = lower.indexOf(needle); j >= 0; j = lower.indexOf(needle, j + 1)) {
            if (!boundary(j) || !boundary(j + needle.length)) continue;
            const at = from[j];
            const end = from[j + needle.length];
            if ((at > 0 && WORD.test(text[at - 1])) || (end < text.length && WORD.test(text[end]))) continue;
            if (found.some((s) => at < s.end && s.start < end && (!overlapping || s.category === name.category))) continue;
            found.push({ start: at, end, type: TAG_TYPE[name.category], category: name.category, score: name.score ?? 0.99 });
            if (first) break;
        }
    }
    return found.sort((a, b) => a.start - b.start || a.end - b.end);
}

function untilAborted(signal: AbortSignal): Promise<never> {
    return new Promise((_, reject) => {
        if (signal.aborted) reject(new NerTimedOut());
        signal.addEventListener('abort', () => reject(new NerTimedOut()), { once: true });
    });
}

export function nerDouble(options: NerDoubleOptions = {}): NerPort & { readonly calls: NerDoubleCall[] } {
    const maxChars = options.maxChars ?? NER_MODEL.limits.maxChars;
    const names = options.names ?? [];
    const first = options.occurrences === 'first';
    const calls: NerDoubleCall[] = [];
    return {
        calls,
        identity: options.identity ?? DOUBLE_IDENTITY,
        maxChars,
        async detect(texts, signal) {
            calls.push({ kind: 'detect', texts: [...texts] });
            if (signal.aborted) throw new NerTimedOut();
            if (options.fail === 'unavailable') throw new NerUnavailable();
            if (options.fail === 'timeout') throw new NerTimedOut();
            if (texts.some((t) => t.length > maxChars || LONE_SURROGATE.test(t))) throw new NerRefused();
            if (options.fail === 'hang') await untilAborted(signal);
            const answers = texts.map((t) => find(t, names, first, options.overlapping === true));
            if (answers.some((spans) => spans.some((s) => !(s.score >= READING_THRESHOLD.get(s.category)! && s.score <= 1)))) throw new NerUnavailable();
            return answers;
        },
    };
}
