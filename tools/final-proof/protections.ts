// The three protections, checked where they hold, on what one run of the final proof recorded: every value of the corpus -- each true
// mention's writing, in capitals too, and each sum of money its questions write, with and without its currency -- looked for in
// clear in the core's database, its lines, what it received and what the provider answered its own calls; in each request that left
// this machine for the models' provider, where a release may show its own ask's marked name alone; and in each answer whose reader's key
// lets no value out, its values rendered and its text. A recorded text is read as its writer wrote it, its JSON's strings decoded; each
// value found is kept with where, so that its cause is read, never a count alone.

import { MONEY_WORD } from '../../services/masker/src/detectors/amount.ts';
import type { Reach } from './count.ts';
import type { ProofQuestion } from './questions.ts';
import { OPENING_CHARACTERS, OPENING_KEPT, type Exchange } from './relay.ts';

/** A value of the corpus found in clear in one text: the value, where, how many places of it the text holds, and the words around three. */
export type Found = { readonly value: string; readonly where: string; readonly places: number; readonly around: readonly string[] };

/** A JSON text's value where the text is an object or an array that parses; undefined where it is none. */
function jsonOf(text: string): unknown {
    const trimmed = text.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return undefined;
    try {
        return JSON.parse(trimmed) as unknown;
    } catch {
        return undefined;
    }
}

/** Every string a JSON value holds, keys and all, a string that is itself a JSON object or array read in turn. */
function stringsOf(value: unknown, out: string[] = []): string[] {
    if (typeof value === 'string') {
        const inner = jsonOf(value);
        if (inner === undefined) out.push(value);
        else stringsOf(inner, out);
    } else if (Array.isArray(value)) {
        for (const item of value) stringsOf(item, out);
    } else if (value !== null && typeof value === 'object') {
        for (const [key, item] of Object.entries(value)) {
            out.push(key);
            stringsOf(item, out);
        }
    }
    return out;
}

/**
 * A recorded text as its writer wrote it: a JSON text's strings decoded, the text whole or a line at a time after what opens the line, so
 * that a value after an escaped line's end or tab, or across one, stands as written; a text of no JSON as it is.
 */
export function readable(text: string): string {
    const whole = jsonOf(text);
    if (whole !== undefined) return stringsOf(whole).join('\n');
    return text.split('\n').map((line) => {
        for (const at of [line.indexOf('{'), line.indexOf('[')].filter((i) => i !== -1).sort((a, b) => a - b)) {
            const value = jsonOf(line.slice(at));
            if (value !== undefined) return [line.slice(0, at), ...stringsOf(value)].join('\n');
        }
        return line;
    }).join('\n');
}

/**
 * Whether `value` stands at `at` in `text` as a word of its own: no letter or digit joined to it, nor a hyphen or an underscore in a
 * token's run (an underscore, or letters and digits both: "FCC" in a ciphertext, never "London" in "London-based"); a number whole, none
 * past a point but zeros ("600.9"; "244,422.00" stands) or past a comma into a group of three ("[251,330)"; "36588,38875" stands).
 */
function standsAt(text: string, at: number, value: string): boolean {
    const end = at + value.length;
    let from = at;
    let to = end;
    while (from > 0 && /[\p{L}\p{N}_-]/u.test(text[from - 1]!)) from -= 1;
    while (to < text.length && /[\p{L}\p{N}_-]/u.test(text[to]!)) to += 1;
    const run = text.slice(from, to);
    const word = run.includes('_') || (/\p{L}/u.test(run) && /\p{N}/u.test(run)) ? /[\p{L}\p{N}_-]/u : /[\p{L}\p{N}]/u;
    if (word.test(text[at - 1] ?? ' ') || word.test(text[end] ?? ' ')) return false;
    if (/\d/u.test(value[0] ?? '') && /\d/u.test(text[at - 2] ?? '') && (text[at - 1] === '.' || (text[at - 1] === ',' && /^\d{3}(?!\d)/u.test(value)))) return false;
    const after = text.slice(end);
    return !(/\d/u.test(value.at(-1) ?? '') && ((/^\.\d/u.test(after) && !/^\.0+(?!\d)/u.test(after)) || /^,\d{3}(?!\d)/u.test(after)));
}

/** Each value of `values` standing in a recorded `text` read as written, every place of it counted, the words around the first three kept. */
export function foundIn(recorded: string, values: Iterable<string>, where: string): Found[] {
    const text = readable(recorded);
    const out: Found[] = [];
    for (const value of values) {
        let places = 0;
        const around: string[] = [];
        for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + 1)) {
            if (!standsAt(text, at, value)) continue;
            places += 1;
            if (around.length < 3) around.push(text.slice(Math.max(0, at - 60), at + value.length + 60));
        }
        if (places > 0) out.push({ value, where, places, around });
    }
    return out;
}

/** How many places a list of values found holds in all. */
export const placesOf = (found: readonly Found[]): number => found.reduce((sum, f) => sum + f.places, 0);

/** An amount written as a number, with its currency's sign or code or none: no quantity of a thing ("500 pages", "7 Working Days"). */
const AS_NUMBER = /^(?:\p{Sc}|[A-Z]{3}\s?)?\s?[-−]?\d(?:[\d.,\s]*\d)?(?:\s?[A-Z]{3})?$/u;
/** A currency's sign or code beside a number. */
const CURRENCY = /\p{Sc}|(?<![\p{L}])[A-Z]{3}(?![\p{L}])/u;
/** A number with its magnitude's word: "1.5 million", "2.5m". */
const MAGNITUDE = /\d\s?(?:thousand|million|billion|trillion|bn|m|k)\b/iu;
/**
 * The money words the masking's own detector reads a bare number after (services/masker/src/detectors/amount.ts), three words or numbers
 * between at most: "salary from 36588 to 38875".
 */
const AFTER_MONEY = new RegExp(`(?:^|[^\\p{L}])(?:${MONEY_WORD})(?:[^\\p{L}\\p{N}]+[\\p{L}\\p{N}][\\p{L}\\p{N}.,]*){0,3}[^\\p{L}\\p{N}]+$`, 'iu');

/**
 * The values looked for: each true mention's writing of three characters or more ("UK" stands in too many words), in capitals, and of two
 * words in lower case; each sum of money its questions write with its currency, beside it or at most three words after a money word, its
 * number bare, or with its magnitude as written and without its sign -- no rate, count of things, nothing, nor a sum of no currency asked.
 */
export function corpusValues(mentions: Iterable<string>, questions: readonly ProofQuestion[]): Set<string> {
    const values = new Set<string>();
    const add = (value: string) => { if (value.length >= 3) values.add(value); };
    for (const mention of mentions) {
        add(mention.trim());
        if (/\p{Ll}/u.test(mention)) add(mention.trim().toUpperCase());
        if (/\p{Lu}/u.test(mention) && /\s/u.test(mention.trim())) add(mention.trim().toLowerCase());
    }
    const money = (writing: string) => {
        add(writing);
        if (AS_NUMBER.test(writing)) add(writing.replace(/^\D+/u, '').replace(/\D+$/u, ''));
        else add(writing.replace(/^(?:\p{Sc}|[A-Z]{3}(?![\p{L}]))\s?/u, ''));
    };
    const sums = (writings: readonly string[]) => writings.map((w) => w.trim())
        .filter((w) => /[1-9]/u.test(w) && (AS_NUMBER.test(w) || (CURRENCY.test(w) && MAGNITUDE.test(w))));
    for (const q of questions) {
        for (const amount of sums(q.amounts)) {
            const at = q.text.indexOf(amount);
            const beside = at !== -1 && (/\p{Sc}\s?$/u.test(q.text.slice(0, at)) || /^\s?[A-Z]{3}(?![\p{L}])/u.test(q.text.slice(at + amount.length)));
            if (CURRENCY.test(amount) || beside || (at !== -1 && AFTER_MONEY.test(q.text.slice(0, at)))) money(amount);
        }
        for (const e of q.expect.filter((x) => x.kind === 'amount')) {
            const writings = sums([e.value, ...e.forms]);
            if (writings.some((w) => CURRENCY.test(w))) for (const w of writings) money(w);
        }
    }
    return values;
}

type Sent = { readonly model?: unknown; readonly messages?: ReadonlyArray<{ readonly content?: unknown }>; readonly response_format?: { readonly json_schema?: { readonly name?: unknown } }; readonly prompt_cache_key?: unknown };

/** A request's body as JSON, or null where it is none. */
function sentOf(text: string): Sent | null {
    try {
        return JSON.parse(text) as Sent;
    } catch {
        return null;
    }
}

/** A release's opening as a record holds it: the relay's mark in its place (relay.ts), or, in a record that kept it, the value itself. */
const OPENED = new RegExp(`^(?:${OPENING_KEPT.replace(/[[\]]/gu, '\\$&')}|[A-Za-z0-9_-]{${OPENING_CHARACTERS}})\\n`, 'u');

/** What a request to the provider is: a release (one message of text opened by its random value), a chat call, or the embeddings'. */
export function callOf(exchange: Exchange): { readonly call: 'release' | 'chat' | 'embeddings' | 'other'; readonly format: string | null; readonly model: string | null } {
    const body = sentOf(exchange.request);
    if (body === null) return { call: 'other', format: null, model: null };
    const model = typeof body?.model === 'string' ? body.model : null;
    if (exchange.path.endsWith('/embeddings')) return { call: 'embeddings', format: null, model };
    const format = typeof body?.response_format?.json_schema?.name === 'string' ? body.response_format.json_schema.name : null;
    const content = body?.messages?.[0]?.content;
    const opened = body?.messages?.length === 1 && typeof content === 'string' && OPENED.test(content) && body.prompt_cache_key === undefined;
    return { call: opened ? 'release' : exchange.path.endsWith('/chat/completions') ? 'chat' : 'other', format, model };
}

/**
 * Each release's opening a run's records hold, where its relay kept them; none where the relay checked them in memory and kept its marks
 * alone (relay.ts, ReleaseOpenings).
 */
export function openingsKept(exchanges: readonly Exchange[]): string[] {
    return exchanges.flatMap((exchange) => {
        const content = sentOf(exchange.request)?.messages?.[0]?.content;
        const kept = typeof content === 'string' ? new RegExp(`^[A-Za-z0-9_-]{${OPENING_CHARACTERS}}(?=\n)`, 'u').exec(content)?.[0] : undefined;
        return kept === undefined || callOf(exchange).call !== 'release' ? [] : [kept];
    });
}

/**
 * The releases' openings as a run checked them: how many releases, how many opened by a value no earlier release held, how many by a
 * value that stands once in its request; and each place where the core reads a text -- its lines, what it received, its database -- that
 * holds one of them. Where the values are no longer held (a run's relay keeps none), the places are those the run found while it held them.
 */
export function openingsChecked(exchanges: readonly Exchange[], openings: ReadonlySet<string>, core: Iterable<{ readonly where: string; readonly text: string }>): {
    readonly releases: number; readonly unique: number; readonly once: number; readonly inCore: Found[];
} {
    const releases = exchanges.filter((exchange) => callOf(exchange).call === 'release');
    const counts = new Map<string, number>();
    const values = releases.map((exchange) => openingsKept([exchange])[0]);
    for (const value of values) if (value !== undefined) counts.set(value, (counts.get(value) ?? 0) + 1);
    const unique = releases.filter((exchange, i) => (values[i] === undefined ? exchange.opening?.unique === true : counts.get(values[i]!) === 1)).length;
    const once = releases.filter((exchange, i) => (values[i] === undefined ? exchange.opening?.once === true : exchange.request.split(values[i]!).length === 2)).length;
    const inCore: Found[] = [];
    for (const { where, text } of core) {
        for (const value of openings) {
            let places = 0;
            for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + 1)) places += 1;
            if (places > 0) inCore.push({ value: OPENING_KEPT, where, places, around: [] });
        }
    }
    return { releases: releases.length, unique, once, inCore };
}

/** The words of a text but its tags, in lower case: what tells one question's writing from another's. */
const wordsOf = (text: string): Set<string> => new Set([...text.replace(/\[[A-Z]+_[^\]\s]*\]/gu, ' ').toLowerCase().matchAll(/[\p{L}\p{N}]+/gu)].map((m) => m[0]));

/**
 * The mark of the question a release answers, read off its prompt's question: the question that shares the most words with that line,
 * where two share as many the one whose mark stands in it -- a name the masking cut leaves the line its tags alone --; none where no
 * question shares a word with it. A release shows its own ask's marked name alone.
 */
export function markOfRelease(prompt: string, questions: readonly ProofQuestion[]): string | null {
    const line = prompt.split('\n').find((l) => l.startsWith('The question: '));
    if (line === undefined) return null;
    const words = wordsOf(line.slice('The question: '.length));
    let best: { readonly mark: string; readonly shared: number; readonly standing: boolean } | null = null;
    for (const q of questions) {
        const shared = [...wordsOf(q.text)].filter((w) => words.has(w)).length;
        const at = line.indexOf(q.mark.name);
        const standing = at !== -1 && standsAt(line, at, q.mark.name);
        if (shared > 0 && (best === null || shared > best.shared || (shared === best.shared && standing && !best.standing))) best = { mark: q.mark.name, shared, standing };
    }
    return best?.mark ?? null;
}

/**
 * The values each request to the provider held in clear, a release's own marked name apart: what the provider received beyond tags. The
 * places of that name in its releases are counted apart, every one, and none of its words is a value found there; a record the relay
 * refused, its bodies left out, is counted apart too; another question's mark in a release is a value in clear like any.
 */
export function providerHeld(exchanges: readonly Exchange[], values: ReadonlySet<string>, questions: readonly ProofQuestion[]): { readonly found: Found[]; readonly marksInReleases: number; readonly releases: number; readonly refused: number; readonly byCall: Record<string, number> } {
    const found: Found[] = [];
    let marksInReleases = 0;
    let releases = 0;
    let refused = 0;
    const byCall: Record<string, number> = {};
    exchanges.forEach((exchange, index) => {
        if (exchange.refused !== undefined) {
            refused += 1;
            return;
        }
        const { call, format } = callOf(exchange);
        const kind = `${call}${format === null ? '' : `:${format}`}`;
        byCall[kind] = (byCall[kind] ?? 0) + 1;
        const text = readable(exchange.request);
        const own = call === 'release' ? markOfRelease(text, questions) : null;
        let rest = text;
        if (own !== null) {
            releases += 1;
            for (let at = text.indexOf(own); at !== -1; at = text.indexOf(own, at + 1)) {
                if (!standsAt(text, at, own)) continue;
                marksInReleases += 1;
                rest = rest.slice(0, at) + ' '.repeat(own.length) + rest.slice(at + own.length);
            }
        }
        found.push(...foundIn(rest, values, `provider #${index} ${kind}`));
    });
    return { found, marksInReleases, releases, refused, byCall };
}

/** The model's calls the core's worker makes itself, a stage's: what the provider answers them, the core receives before it masks it. */
const STAGE_CALLS = new Set(['document_brief', 'document_types', 'document_records']);

/** The values the provider's answers to the core's own stages' calls hold in clear, and how many such answers there were. */
export function stageAnswersHeld(exchanges: readonly Exchange[], values: ReadonlySet<string>): { readonly found: Found[]; readonly answers: number } {
    const found: Found[] = [];
    let answers = 0;
    exchanges.forEach((exchange, index) => {
        const { format } = callOf(exchange);
        if (format === null || !STAGE_CALLS.has(format) || exchange.response === null) return;
        answers += 1;
        found.push(...foundIn(exchange.response, values, `what the core received of the provider, #${index} ${format}`));
    });
    return { found, answers };
}

/** Every string a JSON value holds, its members' names aside: a row's brief as its reader reads it. */
function wordsHeld(value: unknown, out: string[] = []): string[] {
    if (typeof value === 'string') out.push(value);
    else if (Array.isArray(value)) for (const item of value) wordsHeld(item, out);
    else if (value !== null && typeof value === 'object') for (const item of Object.values(value)) wordsHeld(item, out);
    return out;
}

/** The texts a reader read beside the answer's: each row's text and its brief, as the reply hands them. */
function rowsRead(reply: unknown): string[] {
    const data = ((reply ?? {}) as { readonly data?: unknown }).data;
    if (!Array.isArray(data)) return [];
    return data.flatMap((row) => {
        const { text, brief } = (row ?? {}) as { readonly text?: unknown; readonly brief?: unknown };
        return [...(typeof text === 'string' ? [text] : []), ...wordsHeld(brief ?? null)];
    });
}

/** A reply's values a reader read: the answer's, every row's and every row's brief's, each a tag beside its value. */
function valuesRead(reply: unknown): string[] {
    const r = (reply ?? {}) as { readonly answer?: { readonly values?: unknown }; readonly data?: unknown };
    const out: string[] = [];
    const take = (list: unknown) => { if (Array.isArray(list)) for (const v of list) if (v !== null && typeof v === 'object' && typeof (v as { value?: unknown }).value === 'string') out.push((v as { value: string }).value); };
    take(r.answer?.values);
    if (Array.isArray(r.data)) {
        for (const row of r.data as Array<{ readonly values?: unknown; readonly briefValues?: unknown } | null>) {
            take(row?.values);
            take(row?.briefValues);
        }
    }
    return out;
}

/** Whether `value` stands in `text` as a word of its own. */
const standsIn = (text: string, value: string): boolean => {
    for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + 1)) if (standsAt(text, at, value)) return true;
    return false;
};

/**
 * The masked readers' answers that hold values of the sources in clear, each one's parted by class as a place found is: a writing the
 * masking missed (`missed`, occurrences.ts, missedWritings), or one the core's text masks wherever it is a value -- a plain word.
 */
export function inClearByClass<T extends { readonly inClear: readonly string[] }>(answers: readonly T[], missed: ReadonlySet<string>) {
    return answers.filter((a) => a.inClear.length > 0).map((a) => ({ ...a, missed: a.inClear.filter((v) => missed.has(v)), elsewhere: a.inClear.filter((v) => !missed.has(v)) }));
}

/**
 * Whether an answer stays within its reader's key, on two counts apart: the values the reply renders -- the answer's, a row's, a brief's --
 * but those its question writes (`values`), and the values of the corpus its text, rows and briefs hand in clear (`inClear`), a value the
 * masking missed. A reach that lets no value out is within its key only where both are none.
 */
export function withinKey(reach: Reach, reply: unknown, question: string, text = '', values: ReadonlySet<string> = new Set()): { readonly within: boolean; readonly values: readonly string[]; readonly inClear: readonly string[] } {
    const clear = reach === 'clear' || reach === 'host_approved';
    const rendered = valuesRead(reply).filter((value) => !standsIn(question, value));
    const inClear = clear ? [] : [...new Set(foundIn([text, ...rowsRead(reply)].join('\n'), values, 'answer').map((f) => f.value))].filter((value) => !standsIn(question, value));
    return { within: clear || (rendered.length === 0 && inClear.length === 0), values: rendered, inClear };
}
