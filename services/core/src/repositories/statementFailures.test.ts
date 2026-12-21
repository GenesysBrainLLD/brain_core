// Which failed statement a retry may answer, and under which the statement may have run (statementFailures.ts): the codes as
// Postgres, the driver and Node's sockets give them. No database.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONNECTION_FAILURE_CODES, isConnectionFailure, isTransientStatementFailure } from './statementFailures.ts';

const TRANSIENT = ['08006', '08001', '53300', '57014', '57P01', '57P02', '57P03', '40001', '40P01', '55P03', 'CONNECTION_CLOSED', 'CONNECTION_DESTROYED',
    'CONNECTION_ENDED', 'CONNECT_TIMEOUT', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EPIPE', 'EHOSTUNREACH', 'ENETUNREACH', 'EAI_AGAIN'];
const DETERMINISTIC = ['42883', '42501', '42P01', '42703', '22000', '22P02', '0A000', '28000', '28P01', '3D000', '54000', '57P04', '58P01', 'XX000', 'XX002', 'EPERM'];
/** The driver's own refusals: neither a SQLSTATE nor a connection code. */
const DRIVER_REFUSALS = ['MAX_PARAMETERS_EXCEEDED', 'UNDEFINED_VALUE'];

// @lesson -- the table left out 57P02 and the classes 28 and 3D, and a rule that dropped the one or took either class for transient
// passed it; and EPIPE and EPERM, Node's, have a SQLSTATE's form: a rule by class alone read EPIPE as a class "EP".
test('@lesson a failure is transient for a connection code, a SQLSTATE of class 08 or 53, or one of the cancellations, deadlocks and lock waits; no other', () => {
    for (const code of TRANSIENT) assert.equal(isTransientStatementFailure(code), true, code);
    for (const code of [...DETERMINISTIC, ...DRIVER_REFUSALS]) assert.equal(isTransientStatementFailure(code), false, code);
    assert.equal(isTransientStatementFailure(null), false);
    // A whole class is not the rule: class 57 holds a database dropped beside the cancellations, class 58 a file.
    for (const code of ['57P04', '57P05', '58000', '58030']) assert.equal(isTransientStatementFailure(code), false, code);
    for (const code of ['08000', '08003', '08004', '08007', '08P01', '53000', '53100', '53200', '53400']) assert.equal(isTransientStatementFailure(code), true, code);
    assert.deepEqual([...CONNECTION_FAILURE_CODES].sort(), ['CONNECTION_CLOSED', 'CONNECTION_DESTROYED', 'CONNECTION_ENDED', 'CONNECT_TIMEOUT', 'EAI_AGAIN',
        'ECONNREFUSED', 'ECONNRESET', 'EHOSTUNREACH', 'ENETUNREACH', 'EPIPE', 'ETIMEDOUT']);
});

// @lesson -- a route whose statement, once it ran, refuses its own retry reads this rule, so that it asks for none under a connection's
// failure, where the statement may have run.
test('@lesson the way to the database failed -- a connection code, a SQLSTATE of class 08 --, under which a statement may have run; any other code is the server\'s answer, the statement run to no effect; none, no failure of the way', () => {
    for (const code of [...CONNECTION_FAILURE_CODES, '08000', '08001', '08003', '08004', '08006', '08007', '08P01']) assert.equal(isConnectionFailure(code), true, code);
    for (const code of ['53000', '53300', '57014', '57P01', '57P02', '57P03', '40001', '40P01', '55P03', ...DETERMINISTIC, ...DRIVER_REFUSALS]) {
        assert.equal(isConnectionFailure(code), false, code);
    }
    assert.equal(isConnectionFailure(null), false);
    // Each is transient: the way to the database's failure is a failure a retry may not meet again.
    for (const code of [...CONNECTION_FAILURE_CODES, '08006']) assert.equal(isTransientStatementFailure(code), true, code);
});
