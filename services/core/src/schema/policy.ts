// policy -- part of the schema, which is the source. Edit the table here, then run ./tools/emit-ddl: services/core/db/ddl.sql is its
// rendering. A project's exit switch for each family of tags, what of a reply asked in clear may leave in clear, on request, the default,
// or forbidden; and for a name's family its switch of release, whether a model may be shown its marked names, forbidden, the default, or
// on request. A family's row is written the first time a change names it, and a family with none holds both defaults; each change of a
// level is written with its line of core.audit_logs, in the statement that makes it (repositories/policy.ts).

import { sql } from 'drizzle-orm';
import { check, foreignKey, primaryKey, text } from 'drizzle-orm/pg-core';
import { ENTITY_TYPES, holds } from './columns.ts';
import { projects } from './core-hierarchy.ts';
import { core } from './schemas.ts';

/** The families of the exit, the tag types of gbtag/1 and the card: the masker-wire's EXIT_FAMILIES, held equal by exitSwitchColumns.test.ts. */
export const EXIT_FAMILIES = [...ENTITY_TYPES, 'AMOUNT', 'ADDRESS', 'DOB', 'CARD'] as const;

/** The families a switch may release to a model, the names: the masker-wire's RELEASE_FAMILIES, held equal by exitSwitchColumns.test.ts. */
export const RELEASE_FAMILIES = ['PERSON', 'ORGANIZATION', 'LOCATION'] as const;

/** The two levels of the clear, the switch's as a key's and an app's, and a release's: on request, or forbidden. */
export const CLEAR_LEVELS = ['on_request', 'forbidden'] as const;

/** An MCP host's app's approval for the clear, the masker-wire's HOST_APPROVALS: an administrator's, or none, unverified, its default. */
export const HOST_APPROVALS = ['approved', 'unverified'] as const;

const list = (values: readonly string[]) => `(${values.map((v) => `'${v}'`).join(',')})`;

export const exitSwitches = core.table("exit_switches", {
    projectId: holds('id', text("project_id")).notNull(), // Half of the key; FK to projects ON DELETE CASCADE.
    family: holds('closed', text("family")).notNull(), // EXIT_FAMILIES: the tag type the switch is of.
    clearPolicy: holds('closed', text("clear_policy")).notNull(), // CLEAR_LEVELS: the family's exit, as its administrator last set it.
    releasePolicy: holds('closed', text("release_policy")).notNull().default('forbidden'), // CLEAR_LEVELS: a name's release to a model, as its administrator last set it; forbidden, unless one did.
}, (t) => [
    primaryKey({ name: "exit_switches_pk", columns: [t.projectId, t.family] }),
    foreignKey({
        name: "exit_switches_project_fk",
        columns: [t.projectId],
        foreignColumns: [projects.projectId],
    }).onDelete('cascade'), // A project's deletion takes its switches.
    check("exit_switches_family_chk", sql.raw(`family IN ${list(EXIT_FAMILIES)}`)), // EXIT_FAMILIES, written from it.
    check("exit_switches_clear_policy_chk", sql.raw(`clear_policy IN ${list(CLEAR_LEVELS)}`)), // CLEAR_LEVELS, written from it.
    check("exit_switches_release_policy_chk", sql.raw(`release_policy IN ${list(CLEAR_LEVELS)}`)), // CLEAR_LEVELS, written from it.
    check("exit_switches_release_family_chk", sql.raw(`release_policy = 'forbidden' OR family IN ${list(RELEASE_FAMILIES)}`)), // No family but a name's is released, RELEASE_FAMILIES written from it.
]);
