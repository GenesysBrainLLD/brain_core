// THE GATE'S NEGATIVE CONTROLS, AS DATA. The rules of ./tools/check-surface are proved by variants of its declaration,
// each red for its reason or green, gathered in all.ts. Each is one change of one contract, adapted where this declaration
// holds the contract otherwise, with what differs and why beside it (`adapted`); a variant whose object this declaration
// lacks keeps its place, with its expectation and the reason.
//
// A variant acts on the declaration's JSON form (describe.ts), which is then emitted again (emission.ts), or on one committed
// emission, edited by hand. It is judged on the lines a gate prints (judge.ts): green when it prints none beyond the
// honest declaration's, red for its reason when it prints each expected line beyond them, from its source, with G0 red
// exactly when an emission was edited by hand, the lines `g0Admitted` names aside.

import type { Json } from '../../../packages/surface/src/describe.ts';

export type JsonObject = { [key: string]: Json };

/** The seven emissions, by file name. */
export type EmissionName = 'openapi-core.json' | 'openapi-edge.json' | 'openapi-internal.json' | 'openapi-served.json' | 'openapi-edge-served.json' | 'cli.json' | 'mcp.json';

/** What a variant does to the declaration's JSON form, in place. */
export type DeclarationMutation = (declaration: JsonObject) => void;

/** What a variant does to one emission, in place; `honest` holds every honest emission, which some variants copy from. */
export type EmissionMutation = (emission: JsonObject, honest: Readonly<Record<EmissionName, JsonObject>>) => void;

/** A line the gate must print: its source (the declaration, or an emission's file name) and a part of its message. */
export type Expected = { readonly source: string; readonly message: string };

/**
 * Where a variant comes from: the file of the list that holds it and its name there; or `port` and the site of views.ts or
 * gate.ts (portViews.ts), the rule of rules.ts (portRules.ts), the check of jsonSchema.ts (portSchemas.ts) or the condition
 * of the gate (portConditions.ts) it is for.
 */
export type Origin = { readonly file: string; readonly name: string };

/**
 * What the independent CLI probe (tools/surface/cliProbe.ts) must say of a variant that touches the CLI's view: red on a
 * leak or a view off the plaintext, green on an honest form. Absent where the probe has nothing to see.
 */
export type ProbeExpectation = {
    readonly verdict: 'red' | 'green';
    /** Whose expectation: its list's (`model`), or one added here (`port`) for a variant its list ran no probe on. */
    readonly from: 'model' | 'port';
    readonly why?: string;
};

type Common = {
    /** The variant's name in its list. */
    readonly id: string;
    readonly origin: Origin;
    /** Green, or red with the lines it must print (as its list writes them, adapted where `adapted` says). */
    readonly expect: 'green' | readonly Expected[];
    /**
     * Lines a red variant must not print, each a part of its message from its source: a reason the gate would give if it
     * misread the same change -- a member null read as present, a branch {} read as a schema. A variant says what a gate
     * prints; this says what it must not print.
     */
    readonly absent?: readonly Expected[];
    readonly probe?: ProbeExpectation;
    /** What the variant shows, as its list says. */
    readonly note?: string;
    /** Where this declaration holds the variant's contract otherwise than its list, and why. */
    readonly adapted?: string;
    /**
     * The schemas the variant renames, as [old, new]: the honest declaration's lines that name one are expected under its
     * new name. The oracle's baseline names JobOutcome, the job's outcome, which the oracle's worker branches do not
     * validate against, and a variant that renames it moves those lines and adds none.
     */
    readonly baselineRenames?: readonly (readonly [string, string])[];
    /**
     * A G0 line a variant on the declaration may print beside its reason: the beginning of the line. The served projection
     * (served.ts) refuses some declarations a variant leaves, and the gate's G0, which makes each emission on its own,
     * says so and compares the others; a gate that made no served document would leave such a G0 green.
     */
    readonly g0Admitted?: string;
};

export type DeclarationVariant = Common & { readonly target: 'declaration'; readonly mutate: DeclarationMutation };
export type EmissionVariant = Common & { readonly target: EmissionName; readonly mutate: EmissionMutation };
export type Variant = DeclarationVariant | EmissionVariant;
