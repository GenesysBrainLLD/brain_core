// A project's exit switches hold the families and the levels the masker answers a clear request by, the names a model may be released,
// and an MCP host's app its approval (packages/masker-wire/src/policy.ts, EXIT_FAMILIES, RELEASE_FAMILIES, CLEAR_LEVELS and
// HOST_APPROVALS): the schema writes its CHECKs where the DDL's emission reads their text (services/core/src/schema/emit.ts reads no module
// outside this directory), so the lists are held equal here, and each CHECK to the list it is written from.

import assert from 'node:assert/strict';
import test from 'node:test';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { CLEAR_LEVELS as WIRE_LEVELS, EXIT_FAMILIES as WIRE_FAMILIES, HOST_APPROVALS as WIRE_APPROVALS, RELEASE_FAMILIES as WIRE_RELEASE } from '../../../../packages/masker-wire/src/index.ts';
import { apps } from './identity-access.ts';
import { CLEAR_LEVELS, EXIT_FAMILIES, HOST_APPROVALS, RELEASE_FAMILIES, exitSwitches } from './policy.ts';

const checksOf = (table: Parameters<typeof getTableConfig>[0]) => new Map(getTableConfig(table).checks.map((c) => [c.name, new PgDialect().sqlToQuery(c.value).sql]));
const listed = (values: readonly string[]) => values.map((value) => `'${value}'`).join(',');

test('@lesson the exit switches\' families, the names they release and their levels and a host\'s approvals are the wire\'s, in its order, and each CHECK is written from its list', () => {
    assert.deepEqual([...EXIT_FAMILIES], [...WIRE_FAMILIES]);
    assert.deepEqual([...RELEASE_FAMILIES], [...WIRE_RELEASE]);
    assert.deepEqual([...CLEAR_LEVELS], [...WIRE_LEVELS]);
    assert.deepEqual([...HOST_APPROVALS], [...WIRE_APPROVALS]);
    const checks = checksOf(exitSwitches);
    assert.equal(checks.get('exit_switches_family_chk'), `family IN (${listed(WIRE_FAMILIES)})`);
    assert.equal(checks.get('exit_switches_clear_policy_chk'), `clear_policy IN (${listed(WIRE_LEVELS)})`);
    assert.equal(checks.get('exit_switches_release_policy_chk'), `release_policy IN (${listed(WIRE_LEVELS)})`);
    assert.equal(checks.get('exit_switches_release_family_chk'), `release_policy = 'forbidden' OR family IN (${listed(WIRE_RELEASE)})`);
    assert.equal(checksOf(apps).get('apps_clear_approval_chk'), `(kind = 'mcp_client') = (clear_approval IS NOT NULL) AND clear_approval IN (${listed(WIRE_APPROVALS)})`);
});
