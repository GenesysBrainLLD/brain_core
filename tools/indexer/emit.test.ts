// Determinism is what gate 4 rests on: CI regenerates the index and fails on a diff,
// which only means something if the same tree always produces the same bytes. These
// assert the three rules emit.ts enforces.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SCHEMA, TABLES, writeTable, type Row } from './emit.ts';

function emit(table: string, rows: Row[]): string {
    const dir = mkdtempSync(join(tmpdir(), 'emit-'));
    try {
        writeTable(dir, table, rows);
        return readFileSync(join(dir, `${table}.jsonl`), 'utf8');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const a: Row = { from_module: 'a.ts', to_module: 'b.ts', kind: 'import' };
const b: Row = { from_module: 'b.ts', to_module: 'c.ts', kind: 'import' };

test('insertion order does not reach the output', () => {
    assert.equal(emit('edge', [a, b]), emit('edge', [b, a]));
});

test('duplicates collapse, so a fact appears once however many times it is seen', () => {
    assert.equal(emit('edge', [a, a, a]).trim().split('\n').length, 1);
});

test('column order is the declared order, not the object key order', () => {
    const line = emit('edge', [{ kind: 'import', to_module: 'b.ts', from_module: 'a.ts' }]).trim();
    assert.equal(line, '{"from_module":"a.ts","to_module":"b.ts","kind":"import"}');
});

test('a missing column is written as null rather than omitted', () => {
    const line = emit('edge', [{ from_module: 'a.ts', to_module: 'b.ts' }]).trim();
    assert.equal(line, '{"from_module":"a.ts","to_module":"b.ts","kind":null}');
});

test('an undeclared column throws instead of being silently dropped', () => {
    assert.throws(() => emit('edge', [{ ...a, weight: 3 }]), /undeclared column "weight"/);
});

test('an unknown table throws', () => {
    assert.throws(() => emit('not_a_table', []), /no schema declared/);
});

test('an empty table is an empty file, not a missing one', () => {
    // "A measure with no rows has no row" — but the FILE still exists, so a reader can
    // tell "nothing here" from "this table was never generated".
    assert.equal(emit('route', []), '');
});

test('every declared table has at least one column and the list is the public one', () => {
    assert.deepEqual(TABLES, Object.keys(SCHEMA));
    for (const [table, cols] of Object.entries(SCHEMA)) {
        assert.ok(cols.length > 0, `${table} has no columns`);
        assert.equal(new Set(cols).size, cols.length, `${table} repeats a column`);
    }
});
