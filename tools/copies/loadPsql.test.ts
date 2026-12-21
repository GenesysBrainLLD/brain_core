// The restore's data step (load.ts) on a double of psql, for what the runner's cluster never does (load.test.ts proves the load on it): a
// child's input fed as the child reads it and closed when the child ends; psql run with the record's environment and nothing on its input,
// refused with its code and its last words; the load's script, its refusals before any write, a copy's psql that fails, a psql that stops
// midway or cannot start. The double answers each statement as the lesson's variables say, and writes down what each run was asked.
//
// @lesson -- red where the input runs ahead of the child or on after its end, where a pipe's error ends the process, where psql runs with
// another environment or an input, where a refusal loses its code or its words, where the Spaces' trigger is toggled past their rows, the
// rows are counted against the copy's outside its transaction or the sequences set before them, where a load goes on past tables, a
// sequence or a count of the copy it cannot read, or a copy's psql that failed, or where a load whose psql stops or cannot start reads on.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { fed, loadData, psqlText, type Pg } from './load.ts';

const DOUBLE = `#!/bin/sh
PATH=$PATH:/usr/bin:/bin
statement=
while [ $# -gt 0 ]; do
    if [ "$1" = -c ]; then statement=$2; fi
    shift
done
table=\${statement##*FROM core.}
table=\${table%%)*}
case $statement in
    '') what=script ;;
    *shobj_description*) what=mark ;;
    *string_agg*) what=tables ;;
    *"relkind = 'S'"*) what=sequences ;;
    *last_value*) what=sequence ;;
    'COPY ('*) what="copy $table" ;;
    *'count(*)'*) what=counts ;;
    *) what=$statement ;;
esac
if [ -n "$DOUBLE_RECORD" ]; then echo "$PGDATABASE $what" >> "$DOUBLE_RECORD"; fi
case $what in
    script)
        if [ "$DOUBLE_LOAD" = stops ]; then
            while IFS= read -r line; do
                case $line in 'COPY '*) echo 'psql:<stdin>:7: ERROR:  the double stops' >&2; exit 3 ;; esac
            done
        fi
        cat > "$DOUBLE_RECORD.script" ;;
    mark) echo 'genesysbrain schema TEST-the-double' ;;
    tables)
        if [ -n "$DOUBLE_TABLES_FILE" ]; then cat "$DOUBLE_TABLES_FILE"; else printf '%s\\n' "$DOUBLE_TABLES"; fi
        if [ "$DOUBLE_GONE" = yes ]; then rm -f "$0"; fi ;;
    sequences) echo receipt_tickets ;;
    sequence) printf '%s\\n' "$DOUBLE_SEQUENCE" ;;
    'copy '*)
        if [ "$DOUBLE_COPY" = floods ]; then echo $$ > "$DOUBLE_RECORD.pid"; trap '' PIPE; fi
        printf '%s row\\n' "$table"
        case $DOUBLE_COPY in
            fails) echo "ERROR:  the double's copy fails" >&2; exit 1 ;;
            wordy) printf '%4500s' '' | tr ' ' w >&2; exit 1 ;;
            floods) head -c 8388608 /dev/zero; exec sleep 20 ;;
        esac ;;
    counts) printf '%s\\n' "$DOUBLE_COUNTS" ;;
    'the password') printf '%s\\n' "\${PGPASSWORD-unset}" ;;
    'the input') if [ -c /dev/stdin ]; then echo nothing; else echo 'a pipe'; fi ;;
    killed) kill -9 $$ ;;
    'an error') printf "psql:<stdin>:1: ERROR:  the double's error\\nCONTEXT:  the double's context\\n" >&2; exit 3 ;;
    'last words') printf 'the double says\\nits last words\\n' >&2; exit 2 ;;
    'many words') printf '%4500s' '' | tr ' ' w >&2; exit 1 ;;
esac
`;

const root = mkdtempSync(join(tmpdir(), 'gb-load-'));
after(() => rmSync(root, { recursive: true, force: true }));
/** A folder holding the double as psql, of its own. */
const binOf = (name: string): string => {
    const bin = join(root, name);
    mkdirSync(bin);
    writeFileSync(join(bin, 'psql'), DOUBLE, { mode: 0o700 });
    return bin;
};
const bin = binOf('bin');
// psql is looked up in the double's folder alone, never in the system's, where a machine may hold a real one: the double adds them
// to its own PATH for the tools it runs.
const PATH = bin;
const TABLES = 'clusters|project_id,cluster_id\nprojects|project_id,owner_id';
/** One side of a load as the double answers it: two tables, a sequence at 5, their counts; what each run was asked written to `record`. */
const side = (database: string, record: string, more: Readonly<Record<string, string>> = {}): Pg => ({ PATH, PGDATABASE: database,
    DOUBLE_RECORD: record, DOUBLE_TABLES: TABLES, DOUBLE_SEQUENCE: '5|t', DOUBLE_COUNTS: '3|2', ...more });
const asked = (record: string, what: RegExp): string[] => readFileSync(record, 'utf8').split('\n').filter((l) => what.test(l));
/** Whether the process is gone within ten seconds. */
const gone = async (pid: number): Promise<boolean> => {
    for (let i = 0; i < 500; i += 1) {
        try {
            process.kill(pid, 0);
        } catch {
            return true;
        }
        await sleep(20);
    }
    return false;
};

test('@lesson a child\'s input fed as the child reads it: no piece pulled before the one before has drained, the input ended after', async () => {
    const read: string[] = [];
    const pulled: number[] = [];
    const stdin = new Writable({ highWaterMark: 1, write(chunk: Buffer, _encoding, done) { setImmediate(() => { read.push(chunk.toString()); done(); }); } });
    async function* input(): AsyncGenerator<string> {
        for (const piece of ['one', 'two', 'three']) {
            pulled.push(read.length);
            yield piece;
        }
    }
    await fed(stdin, input(), new Promise(() => undefined), () => false);
    assert.deepEqual(pulled, [0, 1, 2], 'each piece pulled once the child read the one before');
    assert.deepEqual([read, stdin.writableEnded], [['one', 'two', 'three'], true]);
});

test('@lesson a child that ends first reads no more: its input closed at the next piece, the pipe\'s error no crash', async () => {
    const written: string[] = [];
    const stdin = new Writable({ write(chunk: Buffer, _encoding, done) { written.push(chunk.toString()); done(Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })); } });
    let pulled = 0;
    async function* input(): AsyncGenerator<string> {
        while (pulled < 100) {
            pulled += 1;
            yield `piece ${pulled}\n`;
        }
    }
    let over = false;
    const ended = new Promise<number>((resolve) => { setTimeout(() => { over = true; resolve(3); }, 10); });
    await fed(stdin, input(), ended, () => over);
    assert.deepEqual([written, pulled], [['piece 1\n'], 2]);
});

test('@lesson psql runs with the record\'s environment, an empty entry taking its variable away, and nothing on its input', async () => {
    assert.equal(await psqlText({ PATH, PGPASSWORD: '' }, 'the password'), 'unset');
    assert.equal(await psqlText({ PATH, PGPASSWORD: 'TEST password' }, 'the password'), 'TEST password');
    assert.equal(await psqlText({ PATH }, 'the input'), 'nothing');
});

test('@lesson psql refused with its code, 127 where it cannot start, found nowhere or with no descriptor left for its pipes, 1 where a signal ended it, and its words: the last that says ERROR, FATAL or psql:, else its last line, of its last 4000 characters', async () => {
    await assert.rejects(psqlText({ PATH: join(root, 'nothing') }, 'SELECT 1'), { message: 'psql ended 127: ' });
    // Started by a process of few descriptors, every one of them taken: Node gives the child no stream at all, and its start fails.
    const full = `import { closeSync, openSync } from 'node:fs';
        import { psqlText } from ${JSON.stringify(join(import.meta.dirname, 'load.ts'))};
        const taken = [];
        try { for (;;) taken.push(openSync('/dev/null', 'r')); } catch { /* none is left */ }
        const answer = psqlText({ PATH: ${JSON.stringify(PATH)} }, 'SELECT 1');
        for (const fd of taken) closeSync(fd);
        console.log(await answer.catch((e) => e.message));`;
    const ran = spawnSync('/bin/sh', ['-c', 'ulimit -n 256 && exec "$0" --input-type=module -e "$1"', process.execPath, full], { encoding: 'utf8', timeout: 60_000 });
    assert.deepEqual([ran.status, ran.stdout], [0, 'psql ended 127: \n'], ran.stderr);
    await assert.rejects(psqlText({ PATH }, 'killed'), { message: 'psql ended 1: ' });
    await assert.rejects(psqlText({ PATH }, 'an error'), { message: 'psql ended 3: psql:<stdin>:1: ERROR:  the double\'s error' });
    await assert.rejects(psqlText({ PATH }, 'last words'), { message: 'psql ended 2: its last words' });
    await assert.rejects(psqlText({ PATH }, 'many words'), { message: `psql ended 1: ${'w'.repeat(4000)}` });
});

test('@lesson the load\'s script: the Spaces\' trigger always enabled for their rows alone, then as the schema made it; inside its transaction, after the rows, each table counted against the copy\'s, the sequences set last', async () => {
    const record = join(root, 'record-script');
    assert.deepEqual(await loadData(side('source', record), side('target', record)), { tables: 2, rows: 5, counts: { clusters: 3, projects: 2 } });
    const script = readFileSync(`${record}.script`, 'utf8').split('\n');
    assert.deepEqual(script.filter((l) => /TRIGGER|CONSTRAINTS core|^COPY|^\\\.$| row$/.test(l)), [
        'ALTER TABLE core.clusters ENABLE ALWAYS TRIGGER clusters_lexicon_made;', 'SET CONSTRAINTS core.clusters_lexicon_made IMMEDIATE;',
        'COPY core.clusters (project_id,cluster_id) FROM STDIN;', 'clusters row', '\\.',
        'ALTER TABLE core.clusters ENABLE TRIGGER clusters_lexicon_made;', 'SET CONSTRAINTS core.clusters_lexicon_made DEFERRED;',
        'COPY core.projects (project_id,owner_id) FROM STDIN;', 'projects row', '\\.',
    ]);
    // The copy's counts, read from it before the load, checked once every deferred check has run; a sequence, which no rollback takes back, set after.
    assert.deepEqual(script.slice(script.lastIndexOf('\\.') + 1).map((l) => l.replace(/^(UPDATE core\.upkeep_asks|    run_horizon) .*$/, '$1')), [
        'UPDATE core.upkeep_asks', '    run_horizon', 'ANALYZE;', 'SET CONSTRAINTS ALL IMMEDIATE;',
        'DO $$ DECLARE differ pg_catalog.text[] := \'{}\'; BEGIN',
        'IF (SELECT count(*) FROM core.clusters) <> 3 THEN differ := differ || \'clusters\'::pg_catalog.text; END IF;',
        'IF (SELECT count(*) FROM core.projects) <> 2 THEN differ := differ || \'projects\'::pg_catalog.text; END IF;',
        'IF pg_catalog.cardinality(differ) > 0 THEN RAISE EXCEPTION \'the database\'\'s rows are not the copy\'\'s: %\', pg_catalog.array_to_string(differ, \', \'); END IF;',
        'END $$;', 'SELECT pg_catalog.setval(\'core.receipt_tickets\', 5, true);', 'COMMIT;', '',
    ]);
    assert.deepEqual(asked(record, /counts$/), ['source counts'], 'counted on the copy\'s side alone, outside the script');
});

test('@lesson refused before any write: the copy\'s tables not the database\'s, a schema with no Spaces\' table, a sequence not answered as a number and t or f, a table not counted', async () => {
    let n = 0;
    const refused = async (why: RegExp, source: Readonly<Record<string, string>>, target: Readonly<Record<string, string>> = {}): Promise<void> => {
        const record = join(root, `record-refused-${n += 1}`);
        await assert.rejects(loadData(side('source', record, source), side('target', record, target)), why);
        assert.deepEqual(asked(record, / (script|copy)/), [], 'no script, no row read');
    };
    await refused(/the copy's tables are not the database's/, { DOUBLE_TABLES: 'clusters|project_id,cluster_id,cluster_name\nprojects|project_id,owner_id' });
    const spaceless = { DOUBLE_TABLES: 'projects|project_id,owner_id' };
    await refused(/the schema holds no Spaces' table/, spaceless, spaceless);
    for (const answer of ['5', 'x|t']) await refused(/a sequence of the copy was not read/, { DOUBLE_SEQUENCE: answer });
    for (const answer of ['3|x', '3', '3|', '']) await refused(/a table of the copy was not counted/, { DOUBLE_COUNTS: answer });
});

test('@lesson a copy\'s psql that fails fails the load with its last words, of its last 4000 characters', async () => {
    const fails = join(root, 'record-fails');
    await assert.rejects(loadData(side('source', fails, { DOUBLE_COPY: 'fails' }), side('target', fails)), { message: 'the copy\'s rows were not read: ERROR:  the double\'s copy fails' });
    const wordy = join(root, 'record-wordy');
    await assert.rejects(loadData(side('source', wordy, { DOUBLE_COPY: 'wordy' }), side('target', wordy)), { message: `the copy's rows were not read: ${'w'.repeat(4000)}` });
});

test('@lesson a load whose psql stops reads no other table, and stops the copy\'s psql', async () => {
    const record = join(root, 'record-stops');
    await assert.rejects(loadData(side('source', record, { DOUBLE_COPY: 'floods' }), side('target', record, { DOUBLE_LOAD: 'stops' })),
        { message: 'psql ended 3: psql:<stdin>:7: ERROR:  the double stops' });
    const pid = Number(readFileSync(`${record}.pid`, 'utf8'));
    const stopped = await gone(pid);
    if (!stopped) process.kill(pid, 'SIGKILL');
    assert.deepEqual(asked(record, / copy /), ['source copy clusters'], 'no table read after the stop');
    assert.equal(stopped, true, 'the copy\'s psql stopped');
});

test('@lesson a load whose psql cannot start reads no table, and is refused as 127', async () => {
    const record = join(root, 'record-gone');
    const own = binOf('gone');
    // A table named past what the input's stream holds before it waits, Node's 64 KiB: the input waits at the script's lock, where the
    // failed start is known, before any copy; its name within what one argument holds on Linux, 128 KiB, for the copy's count.
    const tables = join(root, 'tables-gone');
    writeFileSync(tables, `clusters|project_id,cluster_id\n${'x'.repeat(65_600)}|project_id\n`);
    await assert.rejects(loadData(side('source', record, { DOUBLE_TABLES_FILE: tables }), { ...side('target', record, { DOUBLE_TABLES_FILE: tables }),
        PATH: own, DOUBLE_GONE: 'yes' }), { message: 'psql ended 127: ' });
    assert.deepEqual(asked(record, / (script|copy)/), []);
});
