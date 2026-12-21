// codemap -- the only thing an agent needs to remember about this repository: `list` names its queries, `q <name>` runs one, `sql`
// anything else; `check` and `verify` judge the invariants and the usage queries (gate 5+6), and `drift` regenerates the tree and
// compares it with the committed index (gate 4). The usage below names every option.
//
// check and verify give a verdict only on an index that describes the tree: they compare the two first, as drift does, and give no
// verdict row where they cannot vouch for it -- exit 3 where the committed index does not describe the tree, exit 4 where the comparison
// could not run, a generation handed over by --fresh made of another tree among it. --as-is skips the comparison and says so; it still
// reads the manifests. Add --tsv or --json for pipeable output.

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildDb, renderExample, runQuery } from './db.ts';
import { compareGiven, indexDrift } from './drift.ts';
import { TABLES } from './emit.ts';
import { CHECKS, USAGE } from './usage.ts';
import { verdictOf, type Verdict } from './verdict.ts';

const REPO = process.env.CODEMAP_REPO ?? process.cwd();
const INDEX = process.env.CODEMAP_INDEX ?? join(REPO, 'index');

function table(rows: Array<Record<string, unknown>>): string {
    if (rows.length === 0) return '(no rows)';
    const cols = Object.keys(rows[0]);
    const width = cols.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c] ?? '').length)));
    const cap = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s.padEnd(n));
    const lim = width.map((x) => Math.min(x, 72));
    const head = cols.map((c, i) => cap(c, lim[i])).join('  ');
    const rule = lim.map((n) => '-'.repeat(n)).join('  ');
    const body = rows.map((r) => cols.map((c, i) => cap(String(r[c] ?? ''), lim[i])).join('  '));
    return [head, rule, ...body].join('\n');
}

const given = process.argv.slice(2);
/** The directory an option names, `--keep <dir>` or `--fresh <dir>`, or undefined; both words taken out of the arguments. */
const optionDir = (name: string): string | undefined => {
    const at = given.indexOf(name);
    if (at < 0) return undefined;
    const dir = given[at + 1];
    if (dir === undefined || dir.startsWith('--')) {
        process.stderr.write(`codemap: ${name} names no directory\n`);
        process.exit(2);
    }
    given.splice(at, 2);
    return dir;
};
const KEEP = optionDir('--keep');
const FRESH = optionDir('--fresh');
const argv = given;
const TSV = argv.includes('--tsv');
const JSONOUT = argv.includes('--json');
const AS_IS = argv.includes('--as-is');
const [cmd, ...rest] = argv.filter((a) => a !== '--tsv' && a !== '--json' && a !== '--as-is');

/** Raw, unpadded output so a query can be piped into something else. */
function render(rows: Array<Record<string, unknown>>): string {
    if (JSONOUT) return rows.map((r) => JSON.stringify(r)).join('\n');
    if (!TSV) return table(rows);
    if (rows.length === 0) return '';
    const cols = Object.keys(rows[0]);
    return [cols.join('\t'), ...rows.map((r) => cols.map((c) => String(r[c] ?? '')).join('\t'))].join('\n');
}

function checkRows(want?: string): { rows: Verdict[]; bad: number } {
    const db = buildDb(INDEX);
    const rows: Verdict[] = [];
    let bad = 0;
    for (const c of CHECKS) {
        if (want && c.id !== want) continue;
        const row = verdictOf(db, c);
        if (row.status !== 'pass') bad += 1;
        rows.push(row);
    }
    if (want && rows.length === 0) {
        process.stderr.write(`unknown check "${want}" — try: codemap check\n`);
        process.exit(2);
    }
    return { rows, bad };
}

/**
 * The precondition of every verdict check and verify print: the committed index describes the tree. Returns when it does, or
 * when --as-is waives the question; exits otherwise. @lesson -- stale and unknown have opposite remedies: a comparison that cannot
 * run exits 4, not 3, for regenerating repairs neither a temp directory that cannot be made nor a dead RULE_TABLES prefix.
 */
function requireCurrentIndex(command: string): void {
    if (AS_IS) return;
    let problems: string[];
    try {
        problems = FRESH === undefined ? indexDrift(REPO, INDEX) : compareGiven(INDEX, FRESH, REPO);
    } catch (e) {
        process.stderr.write(`codemap ${command}: no verdict. The comparison of the committed index `
            + 'with the tree could not run, so whether the index is current is unknown -- not '
            + `known to be stale:\n  ${e instanceof Error ? e.message : String(e)}\n`
            + 'Repair what that names and run it again. --as-is skips the comparison and judges '
            + 'the manifests as they are, but it still reads each one, so a manifest that cannot '
            + 'be read stops it as well.\n');
        process.exit(4);
    }
    if (problems.length) {
        process.stderr.write(`${problems.join('\n')}\n\n`
            + `codemap ${command}: refused. The committed index does not describe the tree, so any `
            + 'verdict read from it would be about the last regeneration, not about what is '
            + `written now. Run ./tools/codemap-generate and ${command} again, or pass --as-is to `
            + 'judge the manifests themselves, knowing they are stale.\n');
        process.exit(3);
    }
}

/** What --as-is costs, repeated back in the output it changes. */
function asIsBanner(): void {
    if (!AS_IS) return;
    process.stdout.write(`verdict on the manifests in ${INDEX} AS THEY ARE: whether they `
        + 'describe the tree was not checked\n');
}

if (!cmd || cmd === 'list') {
    process.stdout.write(`${table(USAGE.map((u) => ({
        name: u.name,
        params: u.params.join(' ') || '-',
        example: u.example.join(' ') || '-',
        question: u.question,
    })))}\n`);
} else if (cmd === 'q') {
    const [name, ...args] = rest;
    const def = USAGE.find((u) => u.name === name);
    if (!def) {
        process.stderr.write(`unknown query "${name}" — try: codemap list\n`);
        process.exit(2);
    }
    const use = def.params.map((_, i) => args[i] ?? def.example[i] ?? '');
    process.stdout.write(`${render(runQuery(buildDb(INDEX), def.sql, use, def.params))}\n`);
} else if (cmd === 'sql') {
    process.stdout.write(`${render(runQuery(buildDb(INDEX), rest.join(' '), [], []))}\n`);
} else if (cmd === 'check') {
    // @lesson -- every invariant reads the manifests, so on a stale index a verdict is about the LAST REGENERATION, not the tree: a
    // module exporting canReadMemory outside the kernel package leaves `codemap check kernel-authorization-single-copy` at pass, exit
    // 0, until the index is regenerated, and a check run by hand has no gate 4 before it. So the verdict requires a current index, and
    // judging the committed bytes as they are -- how a delivered artifact is audited -- takes an explicit --as-is the output repeats.
    const want = rest[0];
    // Before the comparison, so a typo costs a usage message and not a generation.
    if (want && !CHECKS.some((c) => c.id === want)) {
        process.stderr.write(`unknown check "${want}" — try: codemap check\n`);
        process.exit(2);
    }
    requireCurrentIndex('check');
    const { rows, bad } = checkRows(want);
    asIsBanner();
    process.stdout.write(`${table(rows)}\n`);
    process.exit(bad ? 1 : 0);
} else if (cmd === 'verify') {
    // GATE 6. A query that does not RUN is a broken instruction, and one that runs but answers differently a stale index: both red,
    // the message says which. @lesson -- verify compares the manifests with the tree first, as check does, at the price of a generation
    // per run unless --fresh hands one over: a module exporting canReadMemory outside the kernel, not yet indexed, would otherwise print
    // `check:kernel-authorization-single-copy pass` with exit 0 where check refuses with 3. So a stale index reaches the CHANGED rows
    // below only when --as-is, which skips that comparison, asks for them.
    requireCurrentIndex('verify');
    const db = buildDb(INDEX);
    const committed = new Map<string, string>(
        readFileSync(join(INDEX, 'usage.jsonl'), 'utf8').split('\n').filter(Boolean)
            .map((l) => JSON.parse(l) as { name: string; example_output: string })
            .map((u) => [u.name, u.example_output]));

    const rows: Array<Record<string, unknown>> = [];
    let bad = 0;
    for (const u of USAGE) {
        let status = 'ok';
        let detail = '';
        try {
            const got = renderExample(runQuery(db, u.sql, u.example, u.params));
            const want = committed.get(u.name);
            if (want === undefined) { status = 'MISSING'; detail = 'not in usage.jsonl'; } else if (want !== got) {
                status = 'CHANGED';
                detail = `committed: ${want.slice(0, 60)} | now: ${got.slice(0, 60)}`;
            } else {
                detail = got.slice(0, 70);
            }
        } catch (e) {
            status = 'ERROR';
            detail = e instanceof Error ? e.message.slice(0, 90) : String(e);
        }
        if (status !== 'ok') bad += 1;
        rows.push({ item: `usage:${u.name}`, status, detail });
    }
    for (const r of checkRows().rows) {
        if (r.status !== 'pass') bad += 1;
        rows.push({ item: `check:${r.id}`, status: r.status, detail: `rows: ${r.got}` });
    }
    // The manifest inventory, by NAME and not by count. @lesson -- a count passes anything that keeps it: a manifest deleted beside an
    // undeclared extra.jsonl, or module.jsonl renamed Module.jsonl, which on a case-insensitive filesystem passes gate 4 as well, for
    // drift reads each of TABLES by its name and never lists the directory. withFileTypes, since a DIRECTORY named worker.jsonl
    // matches a basename too; isFile() holds for a manifest of no rows, zero bytes, so an empty manifest is not a missing one.
    const manifests = readdirSync(INDEX, { withFileTypes: true })
        .filter((e) => e.isFile() && e.name.endsWith('.jsonl')).map((e) => e.name).sort();
    const declared = TABLES.map((t) => `${t}.jsonl`).sort();
    const missing = declared.filter((f) => !manifests.includes(f));
    const undeclared = manifests.filter((f) => !declared.includes(f));
    // After every read, as in check, so a manifest that cannot be read leaves no banner
    // announcing a verdict that never comes.
    asIsBanner();
    process.stdout.write(`${table(rows)}\n\n${
        missing.length || undeclared.length
            ? `manifests: ${manifests.length} present, ${missing.length} missing, `
                + `${undeclared.length} undeclared`
            : `all ${declared.length} declared manifests present and nothing else`}\n`);
    for (const f of missing) process.stderr.write(`verify: declared manifest is missing: ${f}\n`);
    for (const f of undeclared) {
        process.stderr.write(`verify: ${f} is in ${INDEX} and is not a table in TABLES\n`);
    }
    if (missing.length || undeclared.length) bad += 1;
    process.exit(bad ? 1 : 0);
} else if (cmd === 'drift') {
    // GATE 4. Regenerate into a temp directory and compare the manifests byte for byte, and only them: a directory-level diff would
    // report whatever else index/ holds as a deletion on every run, and a gate always red becomes a gate always skipped. Every run
    // proves determinism too: any difference is either drift or non-determinism, and both are defects.
    const problems = indexDrift(REPO, INDEX, KEEP);
    if (problems.length) {
        process.stderr.write(`${problems.join('\n')}\n\n`
            + 'index drift: the committed index does not match the tree.\n'
            + 'Run ./tools/codemap-generate and commit the result.\n');
        process.exit(1);
    }
    process.stdout.write(`index is current: ${TABLES.length} manifests match a fresh generation\n`);
} else {
    process.stderr.write('usage: codemap [list|q <name> [args…]|sql "<SELECT …>"|check [id] [--as-is] [--fresh <dir>]|verify [--as-is] [--fresh <dir>]|drift [--keep <dir>]]\n');
    process.exit(2);
}
