// A check's verdict on an index's tables: pass when the first row of its query says ok, and the count it read.
//
// One copy for the three that read it: `codemap check` and `codemap verify` (./cli.ts), the invariant table the generator
// writes (./generate.ts), and the sandbox the usage suites judge their two checks in (./testing/usageSandbox.ts).

import type { DatabaseSync } from 'node:sqlite';
import { runQuery } from './db.ts';
import type { Check } from './usage.ts';

/** A check's row as `codemap check` prints it. */
export type Verdict = { id: string; status: 'pass' | 'FAIL'; got: unknown; statement: string };

export function verdictOf(db: DatabaseSync, check: Check): Verdict {
    const r = runQuery(db, check.sql, [], [])[0] as { ok?: number; got?: number } | undefined;
    return { id: check.id, status: r && r.ok ? 'pass' : 'FAIL', got: r?.got ?? '?', statement: check.statement };
}
