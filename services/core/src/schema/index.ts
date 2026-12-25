// The schema's single entry point. The emitter reads every table
// from here, so a table missing here is missing from the DDL: gate 15 refuses a module of
// this directory whose tables this file leaves out.

export * from './schemas.ts';
export * from './clear-vocabulary.ts';
export * from './core-hierarchy.ts';
export * from './identity-access.ts';
export * from './identity-operations.ts';
export * from './identity-steps.ts';
export * from './ingest-queue.ts';
export * from './masking-registry.ts';
export * from './person-erasures.ts';
export * from './end-users.ts';
export * from './conversations.ts';
export * from './person-requests.ts';
export * from './release-audits.ts';
export * from './deletion-audits.ts';
export * from './account-port.ts';
export * from './policy.ts';
export * from './upkeep.ts';
export * from './columns.ts';

/** The services that own a schema: core alone, which owns every table; the masker owns none. */
export const SCHEMA_OWNERS = ["core"] as const;
