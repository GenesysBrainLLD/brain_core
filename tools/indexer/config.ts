// Scan surface and the declarative path → (service, layer, owner) tables.
//
// Everything here is data, not logic: the mapping can be audited without reading the
// walker. It also holds the only hand-written path lists in the generator — THREE of
// them, SERVICE_RULES, LAYER_RULES and OWNER_RULES — which makes this file the only
// place the generator can drift the way a hand-maintained registry drifts. All three
// are registered in RULE_TABLES below and generate.ts fails loudly on an entry that
// points at nothing, naming the list and the entry: unchecked, a renamed directory would
// leave its rule a silent no-op and its modules a wider prefix's plausible WRONG label.

/** Directories never scanned, matched as path segments. */
export const EXCLUDED_SEGMENTS = ['node_modules', 'dist', 'build', 'coverage', '.git', '.github'];

/** Roots walked, repo-relative. The three deployable roots, plus the tooling. */
export const SCAN_ROOTS = ['services', 'packages', 'apps', 'tools'];

/**
 * The endings the walk takes as a module, `.d.ts` aside. Here rather than in generate.ts so that
 * services/core/src/repositories/coreMemoriesInSqlText.test.ts can read it: gate 2 follows an import of
 * generate.ts to ts-morph, a devDependency it refuses to a module that is not a test; this file imports nothing.
 */
export const SCAN_EXT = ['.ts', '.tsx', '.mts', '.cts', '.mjs', '.cjs', '.js', '.jsx'];

/**
 * First match wins. `service` is the deployable that ships the module, core and masker both
 * listed. `tooling` is not a deployable: it ships with nothing and is scanned because the
 * index that answers "if I change this, what else breaks" is worth less if it cannot see the gates.
 */
export const SERVICE_RULES: Array<[prefix: string, service: string]> = [
    ['services/core/', 'core'],
    ['services/masker/', 'masker'],
    ['packages/', 'shared-package'],
    ['apps/', 'client-app'],
    ['tools/', 'tooling'],
];

/** First match wins. `layer` is the architectural band inside the service. */
export const LAYER_RULES: Array<[prefix: string, layer: string]> = [
    ['services/core/src/schema/', 'schema'],
    ['services/core/src/repositories/', 'data'],
    // The whole package: the database client is data, as the repositories are. The two boundary
    // rules that name ^packages/db/src/ are about who may import the ORM and the driver, not
    // about labels, and they keep that granularity.
    ['packages/db/', 'data'],
    ['packages/kernel-contract/', 'contract'],
    ['packages/kernel-authorization/', 'authorization'],
    // authentication, NOT authorization. The two are separate concerns and the whole
    // identity model rests on not confusing them: this package proves who a subject is,
    // and packages/kernel-authorization decides what that subject may do.
    ['packages/auth-server/', 'authentication'],
    ['services/', 'service'],
    ['packages/', 'contract'],
    ['apps/', 'client-app'],
    ['tools/indexer/', 'index'],
    ['tools/', 'gate'],
];

/**
 * owner answers "can I write here without colliding": a shared-kernel bucket is its modules' owner, in the place
 * of their directory. kernel-contract holds contracts that decide nothing, so shareable; kernel-authorization ONE
 * copy, the serial bucket, for a duplicated authorization rule is the most direct way to produce a hole.
 */
export const OWNER_RULES: Array<[prefix: string, owner: string]> = [
    ['packages/kernel-contract/', 'kernel-contract'],
    ['packages/kernel-authorization/', 'kernel-authorization'],
    ['services/core/src/schema/', 'core/schema'],
];

/**
 * The three hand-written tables above, each beside its name, for the staleness check in
 * generate.ts. A path table added to this file and left out of here is unchecked, so
 * config.test.ts asserts that every exported *_RULES table appears here.
 */
export const RULE_TABLES: Array<[list: string, rules: Array<[string, string]>]> = [
    ['SERVICE_RULES', SERVICE_RULES],
    ['LAYER_RULES', LAYER_RULES],
    ['OWNER_RULES', OWNER_RULES],
];

/** A test file carrying this marker encodes a lesson, not a specification. */
export const LESSON_MARKER = '@lesson';
