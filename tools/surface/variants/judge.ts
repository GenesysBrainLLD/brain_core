// A variant judged on the lines a gate prints, "<source>: <where>: <message>", against the lines it prints on the honest
// declaration (the baseline): green when the variant prints none beyond them; red for its reason when each expected line
// is among those beyond them, from its source, and G0 is red exactly when an emission was edited by hand, the lines
// `g0Admitted` names aside.

import type { Variant } from './types.ts';

export type Verdict = {
    readonly asExpected: boolean;
    /** The lines beyond the baseline. */
    readonly extra: readonly string[];
    /** The baseline's lines the variant no longer prints. */
    readonly gone: readonly string[];
    /** The expected lines not found beyond the baseline, as "<source>: <message>". */
    readonly missing: readonly string[];
    /** The lines printed that the variant says must not be (its `absent`), as printed. */
    readonly unwanted: readonly string[];
    /** Whether G0, the equality of the emissions, is red. */
    readonly g0: boolean;
    /** Why the verdict is not the expected one, when it is not. */
    readonly why: string;
};

const G0 = 'G0: ';

/** A baseline line under the variant's renames of a schema. */
function underRenames(line: string, renames: readonly (readonly [string, string])[]): string {
    let out = line;
    for (const [old, renamedTo] of renames) {
        out = out.replace(new RegExp(`#/components/schemas/${old}(?![A-Za-z0-9_])`, 'g'), `#/components/schemas/${renamedTo}`);
    }
    return out;
}

export function judge(variant: Variant, lines: readonly string[], baseline: readonly string[]): Verdict {
    const base = new Set(baseline.map((line) => underRenames(line, variant.baselineRenames ?? [])));
    const printed = new Set(lines);
    const extra = lines.filter((line) => !base.has(line));
    const gone = [...base].filter((line) => !printed.has(line));
    const g0 = lines.some((line) => line.startsWith(G0));
    if (variant.expect === 'green') {
        const asExpected = extra.length === 0;
        return { asExpected, extra, gone, missing: [], unwanted: [], g0, why: asExpected ? '' : `green expected, ${extra.length} line(s) beyond the baseline` };
    }
    const missing = variant.expect
        .filter((e) => !extra.some((line) => line.startsWith(`${e.source}: `) && line.includes(e.message)))
        .map((e) => `${e.source}: ${e.message}`);
    const wantG0 = variant.target !== 'declaration';
    const admitted = variant.g0Admitted;
    const g0Lines = lines.filter((line) => line.startsWith(G0));
    // One projection makes both served documents, the core's and the edge's: a refusal admitted of the one is the other's.
    const admittedLines = admitted === undefined ? [] : [admitted, admitted.replace('openapi-served.json', 'openapi-edge-served.json')];
    const g0AsAdmitted = !wantG0 && admitted !== undefined && g0Lines.length > 0 && g0Lines.every((line) => admittedLines.some((prefix) => line.startsWith(prefix)));
    const unwanted = extra.filter((line) => (variant.absent ?? []).some((e) => line.startsWith(`${e.source}: `) && line.includes(e.message)));
    const reasons: string[] = [];
    if (missing.length > 0) reasons.push(`${missing.length} expected line(s) not printed beyond the baseline`);
    if (unwanted.length > 0) reasons.push(`${unwanted.length} line(s) printed that the variant says must not be`);
    if (g0 !== wantG0 && !g0AsAdmitted) reasons.push(`G0 ${g0 ? 'red' : 'green'}, expected ${wantG0 ? 'red' : 'green'}`);
    return { asExpected: reasons.length === 0, extra, gone, missing, unwanted, g0, why: reasons.join('; ') };
}
