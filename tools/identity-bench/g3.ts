// G3 on the real database after a project's run: what the core keeps and says once its
// identity step has run. The first words of either instruction stand in no table, line or answer of the core and in no line of the
// masker; the lines of the judge's question and the proposer's headings, which a document may hold too, in no table of the step's and
// no line; no score the judge answered stands anywhere, nor, one written in few digits, as a number of its own in a table of the step's or
// a line; no name a page shows, of any length, in a value of a table of the step's or of a line, never a column's or a field's name; and
// nowhere a pair the step keeps or an equality key of its index, which its seal alone holds. Counts alone.

/** What the world keeps and says, as its `everything` reads it. */
export type Everything = { readonly tables: ReadonlyMap<string, string>; readonly coreLines: string; readonly maskerLines: string; readonly answers: string };

/**
 * What G3 found, each the needles found somewhere it must not stand, all 0: the prompts' words, the scores, the names, the pairs the step
 * keeps and the index's keys.
 */
export type G3 = {
    readonly prompts: number; readonly scores: number; readonly names: number; readonly pairs: number; readonly keys: number;
    readonly needles: { readonly scores: number; readonly names: number; readonly pairs: number; readonly keys: number };
};

/** What the step keeps under its seal, opened with the world's root: every pair it keeps, once, and every equality key of its index. */
export type Sealed = { readonly pairs: ReadonlyArray<readonly [string, string]>; readonly keys: readonly string[] };

/** The step's archives and the states of its generations, opened with the world's root (tools/sealed/testing/steps.ts, archivesOf). */
export type Opened = {
    readonly judgments: ReadonlyArray<{ readonly a: string; readonly b: string }>;
    readonly proposals: ReadonlyArray<{ readonly pairs: ReadonlyArray<readonly [string, string]> }>;
    /** A state's scores, and the pairs the persons' veto read. */
    readonly states: ReadonlyArray<{ readonly scores: ReadonlyArray<readonly [string, string, number]>; readonly apart: ReadonlyArray<readonly [string, string]> }>;
    readonly nodes: ReadonlyArray<{ readonly keys: unknown }>;
};

/** The 64 hex of every equality key a value holds, at any depth. */
const hexes = (v: unknown): string[] => (typeof v === 'string' ? (/^[0-9a-f]{64}$/u.test(v) ? [v] : []) : Array.isArray(v) ? v.flatMap(hexes)
    : v !== null && typeof v === 'object' ? Object.values(v).flatMap(hexes) : []);

/**
 * What G3 seeks in clear of what the step keeps sealed: every pair it keeps, its judgments', its proposals', its states' scores' and the
 * pairs its states keep apart -- a pair the persons' veto read stands in a state alone, never asked of the judge --, each once whatever its
 * order; and every equality key of its index.
 */
export function sealedOf(opened: Opened): Sealed {
    const pairs = new Map<string, readonly [string, string]>();
    const read = [...opened.judgments.map((j) => [j.a, j.b] as const), ...opened.proposals.flatMap((p) => p.pairs),
        ...opened.states.flatMap((s) => [...s.scores.map(([a, b]) => [a, b] as const), ...s.apart])];
    for (const [a, b] of read) pairs.set(a < b ? `${a}:${b}` : `${b}:${a}`, a < b ? [a, b] : [b, a]);
    return { pairs: [...pairs.values()], keys: opened.nodes.flatMap((n) => hexes(n.keys)) };
}

/** The lines of the judge's question and of the proposer's (services/masker/src/identity/nodes.ts and proposals.ts), in their own words. */
const PROMPT_WORDS = ['Name 1: ', 'Passage 1a: ', 'Same entity? Answer A or B.', 'PAGE:\n', '\n\nNAMES:\n'];

/** The tables a step writes: its archives, its generation, its classes' rows and their names' keys, its queue. */
export const STEP_TABLES = ['core.identity_judgments', 'core.identity_proposals', 'core.identity_keys', 'core.identity_generations', 'core.identity_roots',
    'core.identity_names', 'core.identity_steps'];

/** A text as it stands written, and as a JSON string holds it. */
const forms = (text: string): string[] => [text, JSON.stringify(text).slice(1, -1)];

/** A decimal of six digits or more after its point, as an answer's score is written; and a score of that form, whole. */
const DECIMAL = /\d\.\d{6,}/gu;
const SCORE_FORM = /^\d\.\d{6,}$/u;
/** A score of fewer digits, a tie's 0.5 among them: the corpus's own numbers hold such decimals, so it is sought where no document's text stands. */
const SHORT_SCORE = /^\d\.\d{1,5}$/u;

/** A string as a whole of its own: no letter, digit or character of a sealed blob's alphabets touching it, nor a point beside a number. */
const alone = (needle: string): RegExp =>
    new RegExp(`(?<![\\p{L}\\p{N}_+/=.-])${needle.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}(?![\\p{L}\\p{N}_+/=-]|\\.\\d)`, 'u');

/**
 * The values of a text, where a name is sought: of each line that is JSON -- a table's row, the core's lines, a line of the masker's -- its
 * strings, numbers and booleans, never a key, which is a column's or a field's name; a run of lines that are no JSON, whole. Each value
 * apart, so that no name is read across two of them.
 */
function valuesOf(text: string): string {
    const values: string[] = [];
    let raw: string[] = [];
    for (const line of text.split('\n')) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(line);
        } catch {
            raw.push(line);
            continue;
        }
        if (raw.length > 0) { values.push(raw.join('\n')); raw = []; }
        const held: unknown[] = [parsed];
        while (held.length > 0) {
            const v = held.pop();
            if (v === null) continue;
            if (typeof v !== 'object') values.push(String(v));
            else for (const inner of Object.values(v)) held.push(inner);
        }
    }
    if (raw.length > 0) values.push(raw.join('\n'));
    return values.join('\u0000');
}

/**
 * G3 of one world: `scores` every score the judge answered, as its answer wrote it, `names` every name the pages show, `instructions`
 * the judge's two instructions, `sealed` what the step's archives hold under their seal. A pair in clear is sought as the step keys it
 * and as a state's rows write it, a score's and a pair's kept apart.
 */
export function g3Of(read: Everything, scores: ReadonlySet<string>, names: ReadonlySet<string>, instructions: readonly string[],
    sealed: Sealed = { pairs: [], keys: [] }): G3 {
    const everywhere = [...read.tables.values(), read.coreLines, read.answers, read.maskerLines];
    const stepAndLines = [...STEP_TABLES.map((t) => read.tables.get(t) ?? ''), read.coreLines, read.maskerLines];
    const found = (texts: readonly string[]) => (w: string) => forms(w).some((f) => texts.some((text) => text.includes(f)));
    const prompts = instructions.map((i) => i.slice(0, 48)).filter(found(everywhere)).length + PROMPT_WORDS.filter(found(stepAndLines)).length;
    const decimals = new Set(everywhere.flatMap((text) => text.match(DECIMAL) ?? []));
    const scored = [...scores].filter((s) => SCORE_FORM.test(s) || SHORT_SCORE.test(s));
    const standsAlone = (texts: readonly string[]) => (needle: string) => forms(needle).some((f) => { const re = alone(f); return texts.some((text) => re.test(text)); });
    const scoreHits = scored.filter((s) => (SCORE_FORM.test(s) ? decimals.has(s) : standsAlone(stepAndLines)(s))).length;
    const named = [...names].filter((n) => n.trim() !== '');
    const values = stepAndLines.map(valuesOf);
    const nameHits = named.filter((n) => ([...n].length >= 4 ? found(values)(n) : standsAlone(values)(n))).length;
    const anywhere = (needle: string) => everywhere.some((text) => text.includes(needle));
    const pairs = sealed.pairs.filter(([a, b]) => [`${a}:${b}`, `${b}:${a}`, `["${a}","${b}"`, `["${b}","${a}"`].some(anywhere)).length;
    const keys = [...new Set(sealed.keys)];
    return {
        prompts, scores: scoreHits, names: nameHits, pairs, keys: keys.filter(anywhere).length,
        needles: { scores: scored.length, names: named.length, pairs: sealed.pairs.length, keys: keys.length },
    };
}
