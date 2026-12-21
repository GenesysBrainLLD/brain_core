// The series, with a rename of each operation declared, and the variants of the gate's rules each with its control, each
// through the gate (variants/prove.ts; variants.test.ts says why).
//
// @lesson -- a variant that leaves the gate green where it should be red is a rule the gate does not hold.

import { proveSuite } from './variants/prove.ts';

proveSuite(import.meta.url);
