// The masker's process: its configuration from the environment, a start refused as one closed line and a non-zero exit, SIGTERM or SIGINT
// closing it, what is in flight answered; an error nothing caught, or a stdout whose reader has gone, one closed line and exit 1, as the
// core's processes end (packages/line-writer, ownTheEnd). compose.ts holds all of it but what only a process owns. `TZ=UTC` as the core's
// server wants it, refused otherwise. Its lines go to stdout. Started beside its runtimes, as a deploy starts the three, it waits for their
// identities first (runtimeIdentity.ts); a stop told meanwhile ends it there, with nothing started.

import { ownTheEnd } from '../../../../packages/line-writer/src/index.ts';
import { createMaskerLogger } from '../log/maskerLogger.ts';
import { runMasker } from './compose.ts';
import { BESIDE_ITS_RUNTIMES, besideItsRuntimes } from './runtimeIdentity.ts';

const end = ownTheEnd((why, _error, sink) => { createMaskerLogger({ sink }).process('CRITICAL', 'masker_failed', { why }); });
const environment = process.argv.slice(2).includes(BESIDE_ITS_RUNTIMES) ? await besideItsRuntimes(process.env, end.told) : process.env;

if (end.told.aborted) end.exit(0);
else end.exit(await runMasker({
    environment,
    uid: process.getuid?.() ?? -1,
    started: (server) => {
        if (end.told.aborted) void server.close();
        else end.told.addEventListener('abort', () => { void server.close(); }, { once: true });
    },
}));
