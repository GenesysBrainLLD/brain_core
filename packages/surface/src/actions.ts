// What a client does about a refusal, a closed set: problems.ts gives each code its action, and the Problem schema admits these alone
// (schemas/common.ts). A module of its own, importing nothing, so that the problem table reaches no schema library: the masker, which
// reaches no package of node_modules, answers the edge's refusals from the same table (services/masker/src/edge/).

/** What a client does about a refusal, a closed set: problems.ts gives each code its action. */
export const ACTIONS = [
    'fix_request', 'retry', 'use_new_idempotency_key', 'reauthenticate', 'sign_request', 'use_edge', 'seal_request', 'reseal',
    'refresh_certificates', 'restart_login', 'ask_admin', 'use_admin_session', 'use_data_session', 'close_version', 'use_new_memory_id', 'list_spaces', 'ask_rows', 'none',
] as const;
