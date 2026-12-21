// Part of the schema, which is the source.
//
// One service = one deployable = ONE SCHEMA OWNER. One entry here: core, which owns
// every table; the masker owns none.
// A Postgres schema per service is the half of the boundary a developer cannot route
// around with an import — see grants.sql.

import { pgSchema } from 'drizzle-orm/pg-core';

export const core = pgSchema("core");
