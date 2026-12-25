// What a client does about a refusal, a closed set: problems.ts gives each code its action, and the Problem schema admits these alone
// (schemas/common.ts); and which refusals a client takes for a request that wrote nothing. A module of its own, importing nothing, so that
// the problem table reaches no schema library: the masker, which reaches no package of node_modules, answers the edge's refusals from the
// same table (services/masker/src/edge/).

/** What a client does about a refusal, a closed set: problems.ts gives each code its action. */
export const ACTIONS = [
    'fix_request', 'retry', 'use_new_idempotency_key', 'reauthenticate', 'sign_request', 'use_edge', 'seal_request', 'reseal',
    'refresh_certificates', 'restart_login', 'ask_admin', 'use_admin_session', 'use_data_session', 'close_version', 'use_new_memory_id', 'list_spaces', 'ask_rows', 'none',
] as const;

/**
 * Of the codes whose action is `retry`, those a client takes for a request that wrote nothing: the core refuses it before it writes, but for
 * a chat turn asked in clear, written before the masker renders its reply, which `masker_unavailable` may follow. Any other leaves a write
 * perhaps made: the core's deadline, what the core needs down, and a code this release does not know.
 */
export const NOTHING_WRITTEN: ReadonlySet<string> = new Set(['accounts_unavailable', 'masker_unavailable', 'rate_limited', 'request_timeout', 'space_rekeying']);
