// The variants of the sites of views.ts and gate.ts, of a schema's vocabulary and of the gate's conditions,
// each through the gate (variants/prove.ts; variants.test.ts says why).
//
// @lesson -- a variant that leaves the gate green where it should be red is a rule the gate does not hold.

import { proveSuite } from './variants/prove.ts';

proveSuite(import.meta.url);
