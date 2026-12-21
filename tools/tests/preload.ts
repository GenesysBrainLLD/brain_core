// Preloaded with --require into every Node process of a test run, and every worker of one, before any module of a test: the
// runner hands it to node --test on its command line and in NODE_OPTIONS (tools/tests/run.ts), the CI to every gate and to the
// tests (tools/ci), and the confinement it installs to every process a test starts (tools/tests/confinement.ts, which says why
// --require and not --import, and what the confinement does not cover).

import { confine } from './confinement.ts';

confine();
