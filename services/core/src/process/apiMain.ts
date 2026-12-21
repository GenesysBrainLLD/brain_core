// The API's process: its configuration from the environment and its file, the repository's .env unless its one argument names another;
// a start refused as one closed line and exit 1; SIGTERM or SIGINT ends it (own.ts, api.ts). Its zone is UTC, refused otherwise.

import { runApi } from './api.ts';
import { ownProcess } from './own.ts';

ownProcess('api', runApi);
