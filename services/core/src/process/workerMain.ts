// The worker's process: its configuration from the environment and its file, the repository's .env unless its one argument names another;
// a start refused as one closed line and exit 1; SIGTERM or SIGINT ends it (own.ts, worker.ts). Its zone is UTC, refused otherwise.

import { ownProcess } from './own.ts';
import { runWorker } from './worker.ts';

ownProcess('worker', runWorker);
