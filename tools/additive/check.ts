// GATE 14 — an additive table declares its type and carries its evidence.
//
// One broad test ("show the mechanism and the property it lacks") justifies any normalisation anyone happens to like, so the standard
// is a CLOSED set of three types, each with its own evidence, and what is checked is the TYPE rather than the table:
//   A — a property the mechanism in use cannot express: the mechanism, the property NAMED, where the requirement comes from, and a
//       test that EXERCISES it, whose file this gate resolves, that clause being the one a sentence most easily meets;
//   B — a form the index already shows repeated: the rows that merge, and the proof the form is identical rather than merely similar;
//   C — a decision of the design, stated in the entry: what the table is decided for, and why it is MINIMAL.
// Performance is not one of them: before traffic, telemetry or a corpus it is not falsifiable. This gate holds that the ports and the
// additive tables partition the schema, every port a frozen one (FROZEN_PORTS), and that the evidence each type owes is no placeholder.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoFiles } from '../files.ts';
import { invokedAsScript } from '../script.ts';
import { scrub } from '../text.ts';

export const MANIFEST = 'services/core/db/additive-tables.json';
export const DDL = 'services/core/db/ddl.sql';

/** The three types, and nothing else: a fourth is a change of the standard, not of an entry. */
export const TYPES = ['A', 'B', 'C'] as const;
export type Type = (typeof TYPES)[number];

/**
 * The evidence each type owes, by field name. `replaces` is deliberately absent: a table may legitimately replace nothing, as a
 * type-C table a decision brings often does, so requiring it would only teach people to write "n/a".
 */
export const REQUIRED: Record<Type, string[]> = {
    A: ['mechanism', 'missing_property', 'requirement_source', 'property_test'],
    B: ['merges', 'identical_form'],
    C: ['decision', 'minimality'],
};

/**
 * The shortest an answer can be and still be an answer, a crude proxy for substance. It catches the failure this gate exists for —
 * a field filled in with "see above", "n/a" or the table's own name — and cannot catch a confident paragraph that is wrong: that
 * takes a person reading it.
 */
export const MIN_EVIDENCE = 80;

/**
 * The ports, each with its collection: the only tables a port may be, each naming only its own collection. The set may lose a pair,
 * never gain or change one (check.test.ts holds each pair to the commit that brought it). An entry whose table is not a port fails
 * this gate until it is deleted, in the commit that removes the table, since a name left here would let a new table of it in.
 */
export const FROZEN_PORTS: Readonly<Record<string, string>> = Object.freeze({
    audit_logs: 'audit_logs',
    cluster_members: 'clusterMembers',
    clusters: 'clusters',
    memories: 'memories',
    projects: 'projects',
    users: 'users',
});

export type Entry = {
    table?: unknown; type?: unknown; purpose?: unknown;
    merges?: unknown; property_test?: unknown; supersedes_column?: unknown;
    [k: string]: unknown;
};
export type Manifest = {
    table_count?: unknown; port_count?: unknown; ports?: unknown;
    port_sources?: unknown; additive?: unknown;
};

/** The table names the DDL creates, read off the file, as gate 13 reads them. */
export function tablesInDdl(sql: string): string[] {
    return [...scrub(sql).matchAll(/^CREATE TABLE "core"\."([^"]+)" \($/gm)].map((m) => m[1]).sort();
}

/**
 * Columns of one table in the DDL, so a superseded column can be shown to still exist and a declared count held to the table.
 * The body ends at the table's own closing line, which a partitioned table follows with its PARTITION BY: ended at `);` alone,
 * it would run on into the next table and count that table's columns as its own.
 */
export function columnsOf(sql: string, table: string): string[] {
    const body = scrub(sql);
    const re = new RegExp(`^CREATE TABLE "core"\\."${table}" \\(\\n([\\s\\S]*?)^\\)(?: PARTITION BY [^;]*)?;$`, 'm');
    const m = re.exec(body);
    if (!m) return [];
    return [...m[1].matchAll(/^\s{4}"([^"]+)" /gm)].map((x) => x[1]);
}

const UNITS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
    'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** A count below a hundred in one word, the tens hyphenated -- "nineteen", "thirty-four" --, or undefined. */
function belowHundred(word: string): number | undefined {
    const [tens = '', unit, more] = word.split('-');
    const t = TENS.indexOf(tens);
    if (more !== undefined || (t === -1 && unit !== undefined)) return undefined;
    if (t === -1) return UNITS.includes(tens) ? UNITS.indexOf(tens) + 1 : undefined;
    const u = unit === undefined ? -1 : UNITS.indexOf(unit);
    return unit === undefined ? (t + 2) * 10 : u >= 0 && u < 9 ? (t + 2) * 10 + u + 1 : undefined;
}

/**
 * A count in English words, as a minimality is prose -- "six", "thirty-four", "one hundred and two" --, read as the number it names,
 * of any size: a unit's thousands, a unit's hundreds, and "and" before what is left below a hundred; undefined for any other text.
 */
export function countInWords(text: string): number | undefined {
    const words = text.toLowerCase().split(' ');
    let count = 0;
    let at = 0;
    for (const [word, times] of [['thousand', 1000], ['hundred', 100]] as const) {
        const unit = UNITS.indexOf(words[at] ?? '');
        if (unit >= 0 && unit < 9 && words[at + 1] === word) {
            count += (unit + 1) * times;
            at += 2;
        }
    }
    const and = at > 0 && words[at] === 'and';
    if (and) at++;
    if (at < words.length) {
        const rest = belowHundred(words[at] as string);
        if (rest === undefined) return undefined;
        count += rest;
        at++;
    } else if (and) {
        return undefined;
    }
    return at === words.length && count > 0 ? count : undefined;
}

export function check(repo: string, frozen: Readonly<Record<string, string>> = FROZEN_PORTS): string[] {
    const failures: string[] = [];
    const manifestPath = join(repo, MANIFEST);
    const ddlPath = join(repo, DDL);

    if (!existsSync(ddlPath)) return [`${DDL} is absent, so there is no schema to classify`];
    if (!existsSync(manifestPath)) {
        return [`${MANIFEST} is absent: every table in the schema is unclassified, and an `
            + 'additive table cannot be told from a port'];
    }

    let manifest: Manifest;
    try { manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest; }
    catch (e) { return [`${MANIFEST} is not JSON: ${(e as Error).message}`]; }

    const ports = Array.isArray(manifest.ports) ? manifest.ports.map(String) : null;
    const additive = Array.isArray(manifest.additive) ? (manifest.additive as Entry[]) : null;
    if (!ports) failures.push(`${MANIFEST}: "ports" is not a list`);
    if (!additive) failures.push(`${MANIFEST}: "additive" is not a list`);
    if (!ports || !additive) return failures;

    const ddl = readFileSync(ddlPath, 'utf8');
    const inDdl = tablesInDdl(ddl);
    if (inDdl.length === 0) {
        return [`${DDL} declares no table, so this gate would pass by checking nothing`];
    }

    // 1. The two sets PARTITION the schema. This is the half that catches a table which
    //    simply appeared: unclassified is a failure, not a default.
    const names = additive.map((e) => String(e.table ?? ''));
    const classified = new Set([...ports, ...names]);
    const unclassified = inDdl.filter((t) => !classified.has(t));
    if (unclassified.length) {
        failures.push(`${unclassified.length} table(s) in the schema are neither declared a port nor `
            + `declared additive, so they arrived without a justification: ${unclassified.join(', ')}`);
    }
    // And the other direction, so an entry cannot outlive the table it describes.
    const stray = [...classified].filter((t) => !inDdl.includes(t)).sort();
    if (stray.length) {
        failures.push(`${stray.length} classified table(s) are not in the schema — delete the `
            + `entry rather than leaving it: ${stray.join(', ')}`);
    }
    const overlap = ports.filter((t) => names.includes(t));
    if (overlap.length) failures.push(`declared both a port and additive: ${overlap.join(', ')}`);
    for (const t of [...new Set(ports.filter((p, i) => ports.indexOf(p) !== i))].sort()) {
        failures.push(`${MANIFEST}: ${t}: declared a port twice`);
    }

    // 2. A port is one of the frozen ports, and names the collection frozen with it. This is what
    //    stops the standard being opt-in: a table that declares no justification claims to be a
    //    port by saying nothing, and a collection's name is a claim as well.
    const sources = (manifest.port_sources ?? null) as Record<string, unknown> | null;
    if (!sources || typeof sources !== 'object') {
        failures.push(`${MANIFEST}: "port_sources" is missing, so a port cannot be told from a table that `
            + 'merely did not declare itself');
    } else {
        const outside = ports.filter((t) => !Object.hasOwn(frozen, t)).sort();
        if (outside.length) {
            failures.push(`${outside.length} table(s) are declared ports and are not among the `
                + `${Object.keys(frozen).length} ports frozen with their collection, `
                + 'so they are additive tables that did not say so: declare each one '
                + 'additive, with its type, A, B or C, and the evidence that type owes (REQUIRED in tools/additive/check.ts): '
                + `${outside.join(', ')}`);
        }
        for (const t of ports.filter((p) => Object.hasOwn(frozen, p)).sort()) {
            const named: unknown = Object.hasOwn(sources, t) ? sources[t] : undefined;
            if (named !== frozen[t]) {
                failures.push(`${t} is a frozen port of ${JSON.stringify(frozen[t])}, and port_sources names `
                    + `${named === undefined || named === '' ? 'nothing' : JSON.stringify(named)}: `
                    + 'a frozen port keeps the collection it was frozen with');
            }
        }
        const unknown = Object.keys(sources).filter((t) => !ports.includes(t)).sort();
        if (unknown.length) {
            failures.push(`port_sources names ${unknown.length} table(s) that are not declared ports: ${unknown.join(', ')}`);
        }
    }
    // And the other direction, as for a classified table above: a frozen entry cannot outlive
    // its port. If it could, a table dropped today could return under its old name as a
    // port, with a source collection that is not the new table's.
    const gone = Object.keys(frozen).filter((t) => !ports.includes(t)).sort();
    if (gone.length) {
        failures.push(`FROZEN_PORTS in tools/additive/check.ts names ${gone.length} table(s) the manifest no `
            + 'longer declares a port: delete each entry in the commit that removes the table or declares it '
            + `additive, so that no new table of that name enters as a port: ${gone.join(', ')}`);
    }

    // 3. The counts the manifest states about itself, so a hand edit of one list shows up.
    if (manifest.table_count !== inDdl.length) {
        failures.push(`${MANIFEST} says the schema has ${String(manifest.table_count)} tables; the DDL creates ${inDdl.length}`);
    }
    if (manifest.port_count !== ports.length) {
        failures.push(`${MANIFEST} says ${String(manifest.port_count)} ports and lists ${ports.length}`);
    }

    // 4. Every additive table declares one of the three types and carries its evidence.
    const seen = new Set<string>();
    for (const e of additive) {
        const table = String(e.table ?? '');
        const at = `${MANIFEST}: ${table || '<unnamed>'}`;
        if (!table) { failures.push(`${MANIFEST}: an additive entry has no table name`); continue; }
        if (seen.has(table)) failures.push(`${at}: declared twice`);
        seen.add(table);

        const type = String(e.type ?? '');
        if (!(TYPES as readonly string[]).includes(type)) {
            failures.push(`${at}: type "${type}" is not one of ${TYPES.join(' | ')} — the set is closed, `
                + 'so a table that fits none of them is a table that does not enter');
            continue;
        }

        for (const field of REQUIRED[type as Type]) {
            const v = e[field];
            if (field === 'merges') {
                // B means a form repeated N times. One is not a repetition, and the whole
                // claim is aggregate: without the list there is nothing to check.
                if (!Array.isArray(v) || v.length < 2) {
                    failures.push(`${at}: type B needs "merges" to name at least two collections, got `
                        + `${Array.isArray(v) ? String(v.length) : 'nothing'}`);
                }
                continue;
            }
            const text = typeof v === 'string' ? v.trim() : '';
            if (!text) { failures.push(`${at}: type ${type} requires "${field}", which is empty`); continue; }
            // `property_test` is a path, so length says nothing about it. It is held to a
            // stricter rule below instead: the file has to exist and has to name the table.
            if (field !== 'property_test' && text.length < MIN_EVIDENCE) {
                failures.push(`${at}: "${field}" is ${text.length} characters, under the ${MIN_EVIDENCE} this `
                    + 'gate treats as an answer rather than a placeholder');
            }
        }

        // 5. Type A owes a test that EXERCISES the property. A table existing is not a
        //    test of the property that justifies it: such a test passes by construction.
        //    So the file has to exist, and it has to mention the table.
        if (type === 'A') {
            const rel = String(e.property_test ?? '');
            const abs = join(repo, rel);
            if (rel && !existsSync(abs)) {
                failures.push(`${at}: property_test names ${rel}, which is not in this repository`);
            } else if (rel) {
                const body = readFileSync(abs, 'utf8');
                if (!body.includes(table)) {
                    failures.push(`${at}: property_test ${rel} never mentions ${table}, so it is not testing it`);
                }
            }
        }

        // 6. A superseded column is a transition, and a transition has to be visible. The
        //    column an entry names must still exist, and nothing outside the schema
        //    definition may read it (supersededReads), so the denormalised survivor
        //    cannot quietly become a second authorisation rule.
        if (e.supersedes_column !== undefined) {
            const spec = String(e.supersedes_column);
            const [owner, column] = spec.split('.');
            if (!owner || !column) {
                failures.push(`${at}: supersedes_column "${spec}" is not table.column`);
            } else if (!columnsOf(ddl, owner).includes(column)) {
                failures.push(`${at}: supersedes_column ${spec} is not in the schema. Dropping it is a `
                    + 'decision, not a tidy-up — declare it or keep the column');
            }
        }

        // 7. A type-C minimality opens with its table's count of columns, and the count is the DDL's. The text accounts for the
        //    columns one by one, so a column the table gains moves the DDL's count past the text's, and the entry is red until
        //    the text names it. An empty minimality is refused above, and so is a table the schema lacks, which has no count.
        const minimality = typeof e.minimality === 'string' ? e.minimality.trim() : '';
        if (type === 'C' && minimality && inDdl.includes(table)) {
            const words = /^(.+?) columns?\b/.exec(minimality)?.[1];
            const declared = words === undefined ? undefined : countInWords(words);
            const counted = columnsOf(ddl, table).length;
            if (declared === undefined) {
                failures.push(`${at}: "minimality" does not open with its count of columns in words, as "Six columns", `
                    + `and the DDL creates the table with ${counted}`);
            } else if (declared !== counted) {
                failures.push(`${at}: "minimality" counts ${declared} columns, and the DDL creates the table with ${counted}`);
            }
        }
    }

    return failures;
}

/**
 * Reads of a superseded column from anywhere but the schema that defines it, apart from check() since it walks the tree. A
 * denormalised column kept beside the table that supersedes it is two places holding one authorisation fact, and a duplicated
 * authorisation rule is the most direct way to a hole: the day something reads the column, this is red.
 */
export function supersededReads(repo: string, files: string[]): string[] {
    const manifestPath = join(repo, MANIFEST);
    if (!existsSync(manifestPath)) return [];
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as Manifest;
    const additive = Array.isArray(manifest.additive) ? (manifest.additive as Entry[]) : [];
    const out: string[] = [];
    for (const e of additive) {
        if (e.supersedes_column === undefined) continue;
        const [, column] = String(e.supersedes_column).split('.');
        if (!column) continue;
        const camel = column.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
        for (const f of files) {
            const body = readFileSync(join(repo, f), 'utf8');
            if (!new RegExp(`\\b(${column}|${camel})\\b`).test(body)) continue;
            out.push(`${f} reads ${String(e.supersedes_column)}, which ${String(e.table)} supersedes. `
                + `Read ${String(e.table)}: the column is kept beside it, to be read by nothing`);
        }
    }
    return out;
}

/**
 * The files the rule above applies to: product sources, never the schema or a test. Listed by repoFiles, as the other text gates
 * list theirs: its `-z` leaves a name git would quote unquoted, ending in `.ts`, and it lists a conflicted path once, for supersededReads
 * emits a line per file. tools/files.test.ts drives each gate's own enumerator, so a gate that stops delegating fails the suite.
 */
export function scannedFiles(repo: string): string[] {
    return repoFiles(repo).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')
        && !f.startsWith('services/core/src/schema/') && !f.startsWith('tools/'));
}

// Run as a script, not when imported, compared as real paths (../script.ts).
if (invokedAsScript(import.meta.filename)) {
    const repo = process.env.SCHEMA_REPO ?? process.cwd();
    const failures = [...check(repo), ...supersededReads(repo, scannedFiles(repo))];
    if (failures.length) {
        process.stderr.write(`${failures.join('\n')}\n\ncheck-additive: ${failures.length} failure(s)\n`);
        process.exit(1);
    }
    const manifest = JSON.parse(readFileSync(join(repo, MANIFEST), 'utf8')) as Manifest;
    const additive = (manifest.additive as Entry[]).map((e) => `${String(e.table)}=${String(e.type)}`);
    process.stdout.write(`check-additive: clean. ${String(manifest.table_count)} tables classified, `
        + `${String(manifest.port_count)} ports and ${additive.length} additive `
        + `(${additive.join(', ')}); every port one of the ${Object.keys(FROZEN_PORTS).length} frozen, `
        + 'with its frozen collection; every type declared, every evidence field present.\n');
}
