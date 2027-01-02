// The doubles the lessons of the ingest by document's generation drive it with, in place of the two ports its stage runner binds:
//   - MODEL_DOUBLE, for the JSON completion port (packages/model-client/src/json.ts): it answers what the lesson scripts, and
//     records every call -- its caller, its purpose, its prompt, its schema --;
//   - MASKER_DOUBLE, for derived.mask (services/masker/src/pipeline/derived.ts, which the core never imports): it masks a derived text
//     by the rules the lesson gives -- a strict tag the source shows or the registry knows (`known`) kept, any other written REDACTED;
//     a name the source covers taking its tag (rule 1); a value the lesson names masked under its tag (rule 3); nothing else read --,
//     and records every call, so that a lesson asks of each text whether it went through it.
// Neither double reaches anything: they are functions of what the lesson hands them.

import { REDACTED, parseTags } from '../../../../../../packages/gbtag/src/index.ts';
import type { DerivedText, DerivedTextKeys } from '../../../../../../packages/masker-wire/src/index.ts';
import type { ModelCall } from '../../../model/ports.ts';
import { retyped } from '../../contract.ts';
import type { DerivedResult, DerivedSource, MaskDerived } from '../types.ts';

/** The names the doubles go by in a lesson's messages: what each stands in for. */
export const MODEL_DOUBLE = 'the model double (for the JSON completion port)';
export const MASKER_DOUBLE = 'the masker double (for derived.mask)';

/** The passages a records' prompt asks for, each with the words of it shown: its part's (records.ts, recordsPrompt), or its section's where it asks for the whole. */
export const passagesAsked = (prompt: string): Array<{ readonly ordinal: number; readonly text: string }> =>
    [...(/^<part>\n([\s\S]*)\n<\/part>$/mu.exec(prompt)?.[1] ?? prompt).matchAll(/^<passage ordinal="(\d+)" page="\d+">\n([\s\S]*?)\n<\/passage>$/gmu)]
        .map(([, ordinal, text]) => ({ ordinal: Number(ordinal), text: text! }));

/** A model that answers `answer`, or what `answer` gives of the call, and records every call. */
export function modelDouble(answer: unknown | ((call: ModelCall) => unknown)) {
    const calls: ModelCall[] = [];
    return {
        calls,
        model: {
            async completeJson(call: ModelCall): Promise<unknown> {
                calls.push(call);
                return typeof answer === 'function' ? (answer as (c: ModelCall) => unknown)(call) : structuredClone(answer);
            },
        },
    };
}

/**
 * What a lesson tells the masker double: each tag's forms a source covers, the values it masks and under what, the identities it knows,
 * and the names it keeps in clear, as derived.mask's rule 2 keeps a name its source shows in clear.
 */
export type MaskerScript = {
    readonly forms?: Readonly<Record<string, readonly string[]>>;
    readonly values?: Readonly<Record<string, string>>;
    readonly known?: readonly string[];
    readonly clear?: readonly string[];
    /** The keys of a name kept in clear, by the name: a text that holds it as a word is handed back with them -- prose as masked, any identifier of a list. */
    readonly keys?: Readonly<Record<string, DerivedTextKeys>>;
    /** The derived write's namespace, 16 hex; the n-th call's own when a function. */
    readonly namespace?: string | ((n: number) => string);
    /** The Tier 3 tags a write marks a person's, as derived.mask's tier3Tags: each its texts hold, handed back with its write. */
    readonly personal?: readonly string[];
    /** The entries of each text's vocabulary, invented of what it hands back: prose its masked text, a list its identifiers; none unless given. */
    readonly vocabulary?: (text: string) => readonly string[];
    /** The entries of what a text keeps on its source's word, which its vocabulary leaves out, invented as `vocabulary`'s; none unless given. */
    readonly kept?: (text: string) => readonly string[];
};

const escaped = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const word = (form: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(form)}(?![\\p{L}\\p{N}])`, 'giu');

/** A text cut into its strict tags and what lies between them, each piece with whether it is a tag. */
function pieces(text: string): Array<{ readonly text: string; readonly tag: boolean }> {
    const out: Array<{ text: string; tag: boolean }> = [];
    let at = 0;
    for (const tag of parseTags(text)) {
        if (tag.start > at) out.push({ text: text.slice(at, tag.start), tag: false });
        out.push({ text: text.slice(tag.start, tag.end), tag: true });
        at = tag.end;
    }
    if (at < text.length) out.push({ text: text.slice(at), tag: false });
    return out;
}

/** A masker that masks as derived.mask would on what `script` tells it (above), and records every call. */
export function maskerDouble(script: MaskerScript = {}) {
    const calls: Array<{ readonly derived: readonly DerivedText[]; readonly source: DerivedSource; results: readonly DerivedResult[] }> = [];
    const maskDerived: MaskDerived = async (derived, source) => {
        const call = { derived: structuredClone(derived), source: structuredClone(source), results: [] as readonly DerivedResult[] };
        calls.push(call);
        const shown = new Set(source.texts.flatMap((t) => parseTags(t).map((g) => t.slice(g.start, g.end))));
        const keeps = (tag: string) => shown.has(tag) || (script.known ?? []).includes(tag);
        // Rule 1 reads only the forms of the names the source covers: a tag it shows.
        const forms = Object.entries(script.forms ?? {}).filter(([tag]) => shown.has(tag))
            .flatMap(([tag, written]) => written.map((form) => [form, tag] as const)).sort((a, b) => b[0].length - a[0].length);
        const values = Object.entries(script.values ?? {}).sort((a, b) => b[0].length - a[0].length);
        const prose = (text: string): string => pieces(text).map((piece) => {
            if (piece.tag) return keeps(piece.text) ? piece.text : REDACTED;
            let out = piece.text;
            for (const [form, tag] of forms) out = out.replace(word(form), tag);
            for (const [value, tag] of values) out = out.replace(word(value), tag);
            return out;
        }).join('');
        const holds = (identifier: string): boolean => {
            const words = identifier.replaceAll('_', ' ');
            return parseTags(identifier).length > 0 || identifier.includes(REDACTED) || [...forms, ...values].some(([form]) => word(form).test(words));
        };
        const holdsClear = (identifier: string): boolean => (script.clear ?? []).some((name) => word(name).test(identifier.replaceAll('_', ' ')));
        const entriesOf = (text: string): string[] => [...(script.vocabulary?.(text) ?? [])];
        const keysOf = (texts: readonly string[]): DerivedTextKeys => {
            const named = Object.entries(script.keys ?? {}).filter(([name]) => texts.some((t) => word(name).test(t.replaceAll('_', ' '))));
            return { erasureKeys: [...new Set(named.flatMap(([, k]) => k.erasureKeys))], pieceKeys: [...new Set(named.flatMap(([, k]) => k.pieceKeys))] };
        };
        const results: DerivedResult[] = derived.map((d) => {
            if ('identifiers' in d) {
                return { identifiers: d.identifiers.map((i) => ({ holdsMasked: holds(i), holdsClear: holdsClear(i) })), ...keysOf(d.identifiers), vocabulary: entriesOf(d.identifiers.join(' ')), kept: [] };
            }
            const masked = prose(d.text);
            return { masked, ...keysOf([masked]), vocabulary: entriesOf(masked), kept: [...(script.kept?.(masked) ?? [])] };
        });
        call.results = structuredClone(results);
        const n = calls.length;
        const namespace = typeof script.namespace === 'function' ? script.namespace(n) : script.namespace ?? `d${String(n).padStart(15, '0')}`;
        const personal = (script.personal ?? []).filter((tag) => results.some((r) => 'masked' in r && r.masked.includes(tag)));
        return { results, write: { namespace, ...(script.personal === undefined ? {} : { personal }) } };
    };
    return { calls, maskDerived };
}

/**
 * A masking port as the runner hands one on (derivedWrite.ts): the texts `maskDerived` answers retyped by `types` -- the registry's types
 * of identities its write proposes, read when it answered --, and the write carrying them (types.ts, DerivedWrite).
 */
export function heldAs(maskDerived: MaskDerived, types: ReadonlyMap<string, string>): MaskDerived {
    return async (derived, source) => {
        const { results, write } = await maskDerived(derived, source);
        return { results: results.map((r) => ('masked' in r ? { ...r, masked: retyped(r.masked, types) } : r)), write: { ...write, types } };
    };
}

/** Every text a double was handed, in the order handed: what reached derived.mask. */
export const textsHanded = (calls: ReturnType<typeof maskerDouble>['calls']): string[] =>
    calls.flatMap((c) => c.derived.flatMap((d) => ('text' in d ? [d.text] : [...d.identifiers])));

/** Every masked text a double handed back, in its order: what derived.mask wrote. */
export const textsMasked = (calls: ReturnType<typeof maskerDouble>['calls']): string[] =>
    calls.flatMap((c) => c.results.flatMap((r) => ('masked' in r ? [r.masked] : [])));
