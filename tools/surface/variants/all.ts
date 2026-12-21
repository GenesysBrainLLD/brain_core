// The surface gate's negative controls, gathered from their modules by origin, each id declared once.

import { MUTATIONS } from './mutations.ts';
import { PORT_CONDITIONS } from './portConditions.ts';
import { PORT_RULES } from './portRules.ts';
import { PORT_SCHEMAS } from './portSchemas.ts';
import { PORT_VIEWS } from './portViews.ts';
import { SERIES22 } from './series22.ts';
import { VARIANTS22 } from './variants22.ts';
import type { Variant } from './types.ts';

export { MUTATIONS, PORT_CONDITIONS, PORT_RULES, PORT_SCHEMAS, PORT_VIEWS, SERIES22, VARIANTS22 };

/**
 * Every variant, each id once (the check below): the mutations, each red for a rule; the series on the views and the roles, every
 * operation declared renamed; the variants each with its control -- then one for each site of views.ts and gate.ts, rule of rules.ts,
 * check of jsonSchema.ts and condition of the gate that none of those and no test of the gate proves.
 */
export const ALL_VARIANTS: readonly Variant[] = [...MUTATIONS, ...SERIES22, ...VARIANTS22, ...PORT_VIEWS, ...PORT_RULES, ...PORT_SCHEMAS, ...PORT_CONDITIONS];

const seen = new Set<string>();
for (const variant of ALL_VARIANTS) {
    if (seen.has(variant.id)) throw new Error(`variant ${variant.id} is declared twice`);
    seen.add(variant.id);
}
