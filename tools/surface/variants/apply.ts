// A variant applied: the declaration's JSON form it leaves, and the emissions as they would be committed -- emitted again
// from the mutated form, or the honest ones with one edited by hand. What a gate takes (tools/surface/gate.ts, GateInput)
// and what the oracle reads from a folder are both made from this.

import { SURFACE } from '../../../packages/surface/src/declaration.ts';
import { describe, type DeclarationDocument } from '../../../packages/surface/src/describe.ts';
import { EMISSIONS, buildCli, buildDocument, buildMcp, canonical, emit } from '../../../packages/surface/src/emission.ts';
import { projectDocument } from '../../../packages/surface/src/served.ts';
import type { EmissionName, JsonObject, Variant } from './types.ts';

/** The honest declaration's JSON form. */
export function honestDeclaration(): DeclarationDocument {
    return describe(SURFACE);
}

/** The honest emissions, as objects. */
export function honestEmissions(): Record<EmissionName, JsonObject> {
    return emit(honestDeclaration()) as Record<EmissionName, JsonObject>;
}

export type Applied = {
    /** The declaration's JSON form after the variant: the honest one, for a variant on an emission. */
    readonly declaration: DeclarationDocument;
    /** Each emission's text as committed: canonical JSON, one trailing newline. */
    readonly committed: Readonly<Record<EmissionName, string>>;
    /**
     * Where the emitter refused the mutated declaration: emit() threw, and each emission was built alone; one that could not
     * be built is committed as it was, the honest one, as a declaration the emitter refuses leaves the committed files.
     */
    readonly refused?: { readonly emit: string; readonly emissions: Readonly<Partial<Record<EmissionName, string>>> };
};

/** Why a variant could not be applied: its mutation found the declaration otherwise than it expects. */
export class NotApplied extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'NotApplied';
    }
}

function message(error: unknown): string {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

function texts(emissions: Readonly<Record<EmissionName, JsonObject>>): Record<EmissionName, string> {
    const out = {} as Record<EmissionName, string>;
    for (const name of EMISSIONS) out[name] = canonical(emissions[name]);
    return out;
}

/** Each emission built alone, as emit() builds it, where emit() as a whole refused. */
function emitEach(declaration: DeclarationDocument, honest: Readonly<Record<EmissionName, string>>, refusal: string): Applied {
    const committed: Record<EmissionName, string> = { ...honest };
    const refused: Partial<Record<EmissionName, string>> = {};
    const build = (name: EmissionName, make: () => JsonObject) => {
        try {
            committed[name] = canonical(make());
        } catch (error) {
            refused[name] = message(error);
        }
    };
    const planes = (declaration.planes ?? {}) as Record<string, JsonObject>;
    for (const [plane, spec] of Object.entries(planes)) {
        const name = spec.document as EmissionName;
        if ((EMISSIONS as readonly string[]).includes(name)) build(name, () => buildDocument(declaration, plane));
    }
    build('openapi-served.json', () => buildDocument(projectDocument(declaration), 'core'));
    build('openapi-edge-served.json', () => buildDocument(projectDocument(declaration), 'edge'));
    build('cli.json', () => buildCli(declaration));
    build('mcp.json', () => buildMcp(declaration));
    return { declaration, committed, refused: { emit: refusal, emissions: refused } };
}

/** `variant` applied to the honest declaration. */
export function applyVariant(variant: Variant): Applied {
    const declaration = honestDeclaration();
    const honest = texts(emit(declaration) as Record<EmissionName, JsonObject>);
    if (variant.target === 'declaration') {
        try {
            variant.mutate(declaration);
        } catch (error) {
            throw new NotApplied(`the mutation: ${message(error)}`);
        }
        try {
            return { declaration, committed: texts(emit(declaration) as Record<EmissionName, JsonObject>) };
        } catch (error) {
            return emitEach(declaration, honest, message(error));
        }
    }
    const objects = emit(declaration) as Record<EmissionName, JsonObject>;
    const edited = structuredClone(objects[variant.target]);
    try {
        variant.mutate(edited, objects);
    } catch (error) {
        throw new NotApplied(`the mutation: ${message(error)}`);
    }
    return { declaration, committed: { ...honest, [variant.target]: canonical(edited) } };
}
