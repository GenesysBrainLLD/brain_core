// account-port -- part of the schema, which is the source. Edit the table here, then run ./tools/emit-ddl: services/core/db/ddl.sql is
// its rendering. What the worker keeps of the account port (services/core/src/accounts/client.ts): how far it has read what the account
// service told of projects and people, when it asks again and when it tells its counts, and which worker does so now
// (repositories/accountPort.ts). No row while the port has never been on.

import { sql } from 'drizzle-orm';
import { boolean, check, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { holds } from './columns.ts';
import { core } from './schemas.ts';

/** The account port's keeping: one row, written by the worker that holds its lease and by nothing else. */
export const accountPort = core.table("account_port", {
    portId: boolean("port_id").notNull().primaryKey(), // PK, true and nothing else: the one row.
    cursor: holds('id', text("cursor")).notNull().default(''), // The service's word for how far its changes were applied, given back as it came; '' asks the whole state.
    changesDueAt: timestamp("changes_due_at", { withTimezone: true, mode: 'date' }).notNull(), // When the changes are asked next.
    countsDueAt: timestamp("counts_due_at", { withTimezone: true, mode: 'date' }).notNull(), // When the counts are told next.
    countedAt: timestamp("counted_at", { withTimezone: true, mode: 'date' }), // When the last round of counts told whole began: the next names the projects gone since; null before the first.
    leaseId: uuid("lease_id"), // The lease of the worker at it, a new one a claim: its writes name it, and a worker that lost it writes nothing.
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true, mode: 'date' }), // When another worker may take it, its holder gone.
}, () => [
    check("account_port_one_row_chk", sql`port_id`), // One row.
    check("account_port_lease_chk", sql`(lease_id IS NULL) = (lease_expires_at IS NULL)`), // A lease whole or none.
]);
