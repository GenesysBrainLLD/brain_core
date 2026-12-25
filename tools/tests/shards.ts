// The test files split into shards, each run by a job of its own, balanced by each file's time on the slowest machine the runner was seen
// to be (durations.json: its `measured` says how, and each entry names its source, the runner's runs or an estimate, with its day): the
// remote runner is two vCPUs, so the tests' time is split across jobs that run at once. GENESYSBRAIN_CI_SHARD=i/N gives a run the files of
// shard i of N; unset, every file, as ./tools/ci runs them. The partition is a pure function of the files found (files.ts) and the committed
// table, so every shard computes the same one from the same checkout; what proves the shards ran every file once is tools/tests/summary.ts.
// LONGEST FIRST, TO THE LEAST LOADED: each file, by its duration descending and then by path, goes to the shard whose load is least, the
// lower shard on a tie, an order every runner draws alike; a file the table does not know -- a suite written since it was made -- is
// refused, named: each file is given its own time, drawn from the runner's runs or estimated (tools/tests/table.ts), never a mean.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const SHARD_VARIABLE = 'GENESYSBRAIN_CI_SHARD';

/** Shard `index` of `count`, both from 1. */
export type Shard = { readonly index: number; readonly count: number };

/**
 * The part of a run that is no shard: the suites that run the Python SDK, on the real core and as its package, which every shard
 * skips with its reason -- the shards have no Python -- and the workflow's python-sdk job runs, where GENESYSBRAIN_PYTHON names an
 * interpreter with the anchor's environment. GENESYSBRAIN_CI_SHARD=python.
 */
export const PYTHON_PART = 'python';

/**
 * The python part's suites: every test file that imports tools/clients/testing/python.ts, the one reader of GENESYSBRAIN_PYTHON among the
 * tests, at any depth -- tools/tests/shards.test.ts holds the list to them, and holds every other file of the tree from naming the variable.
 */
export const PYTHON_FILES: readonly string[] = Object.freeze(['tools/clients/pythonSdk.test.ts', 'tools/final-proof/runPython.test.ts', 'tools/rehearsal/python.test.ts', 'tools/release/packagesPython.test.ts']);

/** `i/N` with 1 <= i <= N; anything else is refused, never read as every file or as none. */
export function parseShard(text: string): Shard {
    const m = /^([1-9][0-9]*)\/([1-9][0-9]*)$/.exec(text);
    if (m === null || Number(m[1]) > Number(m[2])) {
        throw new Error(`${SHARD_VARIABLE}=${JSON.stringify(text)} names no shard: a shard is i/N, 1 <= i <= N`);
    }
    return { index: Number(m[1]), count: Number(m[2]) };
}

/** Where an entry's time comes from: the runner's runs, or an estimate on a developer's machine; its day, and what it is drawn from. */
export type Source = { readonly kind: 'runner' | 'estimated'; readonly date: string; readonly from: string };

/**
 * Each file's time on the slowest machine the runner was seen to be, in seconds, its source's name, each source and how it was made, the
 * code an estimate was made at (its digest's 8 hex, table.ts), and what a shard's job spends before its first test and after its last,
 * `setup` and `teardown`, each the slowest seen, which the tests job's limit holds beside its files' time (shards.test.ts).
 */
export type Durations = {
    readonly measured: string; readonly setup: number; readonly teardown: number; readonly seconds: ReadonlyMap<string, number>;
    readonly sources: ReadonlyMap<string, Source>; readonly sourceOf: ReadonlyMap<string, string>; readonly codes: ReadonlyMap<string, string>;
};

export const DURATIONS = 'tools/tests/durations.json';

const KINDS: ReadonlySet<unknown> = new Set(['runner', 'estimated']);

export function readDurations(repo: string): Durations {
    const parsed = JSON.parse(readFileSync(join(repo, DURATIONS), 'utf8')) as { measured?: unknown; sources?: unknown; setup?: unknown; teardown?: unknown; files?: unknown };
    const span = (s: unknown): s is number => typeof s === 'number' && Number.isFinite(s) && s >= 0;
    const fields = (o: unknown): o is Record<string, unknown> => typeof o === 'object' && o !== null;
    if (typeof parsed.measured !== 'string' || !fields(parsed.sources) || !span(parsed.setup) || !span(parsed.teardown) || !fields(parsed.files)) {
        throw new Error(`${DURATIONS}: expected {"measured": "...", "sources": {"<name>": {"kind": "runner" | "estimated", "date": "<YYYY-MM-DD>", "from": "..."}, ...}, `
            + '"setup": <seconds>, "teardown": <seconds>, "files": {"<file>": {"seconds": <seconds>, "source": "<name>", "code": "<its code\'s 8 hex>"}, ...}}');
    }
    const sources = new Map<string, Source>();
    for (const [name, source] of Object.entries(parsed.sources)) {
        const { kind, date, from }: Record<string, unknown> = fields(source) ? source : {};
        if (!KINDS.has(kind)) throw new Error(`${DURATIONS}: the source ${JSON.stringify(name)} is neither the runner's nor an estimate`);
        // A day the calendar holds, as YYYY-MM-DD: Date reads 2026-02-30 as March's second day, which its own text then denies.
        const said = typeof date === 'string' ? date : '';
        const day = Date.parse(`${said}T00:00:00Z`);
        if (Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== said) throw new Error(`${DURATIONS}: the source ${JSON.stringify(name)} has no day`);
        if (typeof from !== 'string' || from.trim() === '') throw new Error(`${DURATIONS}: the source ${JSON.stringify(name)} says not what it is drawn from`);
        sources.set(name, { kind: kind as Source['kind'], date: said, from });
    }
    const seconds = new Map<string, number>();
    const sourceOf = new Map<string, string>();
    const codes = new Map<string, string>();
    for (const [file, entry] of Object.entries(parsed.files)) {
        if (!fields(entry) || typeof entry.source !== 'string') throw new Error(`${DURATIONS}: ${file} names no source`);
        if (!span(entry.seconds)) throw new Error(`${DURATIONS}: ${file} has no duration`);
        if (!sources.has(entry.source)) throw new Error(`${DURATIONS}: ${file} names the source ${JSON.stringify(entry.source)}, which the table does not hold`);
        if (entry.code !== undefined && (typeof entry.code !== 'string' || !/^[0-9a-f]{8}$/.test(entry.code))) throw new Error(`${DURATIONS}: ${file} names no code's digest`);
        seconds.set(file, entry.seconds);
        sourceOf.set(file, entry.source);
        if (entry.code !== undefined) codes.set(file, entry.code);
    }
    return { measured: parsed.measured, setup: parsed.setup, teardown: parsed.teardown, seconds, sources, sourceOf, codes };
}

/** A shard as the rule plans it: its files, sorted, and their seconds by the table. */
export type Planned = { readonly files: string[]; readonly seconds: number };

/** The `count` shards by the rule above, each with its seconds. Every file is in exactly one; a file the table does not know is refused. */
export function planned(files: readonly string[], seconds: ReadonlyMap<string, number>, count: number): Planned[] {
    const unknown = [...new Set(files)].filter((file) => !seconds.has(file)).sort();
    if (unknown.length > 0) {
        throw new Error(`no time for ${unknown.join(', ')} in ${DURATIONS}: each test file is given its own, drawn from the runner's runs or estimated `
            + '(tools/tests/table.ts), never a mean');
    }
    const cost = (file: string): number => seconds.get(file)!;
    const order = [...new Set(files)].sort((a, b) => cost(b) - cost(a) || (a < b ? -1 : a > b ? 1 : 0));
    const shards = Array.from({ length: count }, () => ({ load: 0, files: [] as string[] }));
    for (const file of order) {
        let least = 0;
        for (let i = 1; i < count; i++) if (shards[i].load < shards[least].load) least = i;
        shards[least].files.push(file);
        shards[least].load += cost(file);
    }
    return shards.map((s) => ({ files: s.files.sort(), seconds: s.load }));
}

/** The files in `count` shards, each sorted, by the rule above. Every file is in exactly one. */
export function partition(files: readonly string[], seconds: ReadonlyMap<string, number>, count: number): string[][] {
    return planned(files, seconds, count).map((shard) => shard.files);
}
