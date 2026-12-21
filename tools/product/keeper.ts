// The keeper of ./tools/up's processes (up.ts, keep): `keeper.ts <folder> [<settings' file>]`, as the command's own process starts it, its
// stdin that process's alone. It outlives that process: the command killed, its stdin ends, and it ends what it started in their order, as
// told to stop -- what the core holds answered, its lines still read. Killed itself, their signs of life keep that order without it.

import { keep } from './up.ts';

process.exitCode = await keep(String(process.argv[2]), process.argv[3]);
// A reader that takes none of the last lines keeps no command.
setTimeout(() => process.exit(), 1_000).unref();
