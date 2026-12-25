// The keeper of ./tools/release-clients's run (check.ts, keep): `keeper.ts <folder>`, as the command's own process starts it, its stdin that
// process's alone. It outlives that process: the command killed, its stdin ends, and it ends the ways, and takes away what they left.

import { keep } from './check.ts';

process.exitCode = await keep(String(process.argv[2]));
// A reader that takes none of the last lines keeps no command.
setTimeout(() => process.exit(), 1_000).unref();
