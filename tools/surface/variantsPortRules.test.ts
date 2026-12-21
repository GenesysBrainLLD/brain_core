// The variants of the rules of rules.ts, each through the gate (variants/prove.ts; variants.test.ts says why).
//
// @lesson -- a variant that leaves the gate green where it should be red is a rule the gate does not hold.

import { proveSuite } from './variants/prove.ts';

proveSuite(import.meta.url);
