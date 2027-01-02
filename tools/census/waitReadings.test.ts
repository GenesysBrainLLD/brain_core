// The readings of the waits on a database's locks: every module whose SQL reads one -- pg_stat_activity's wait columns, the view of the
// locks, a lock not yet held, the backends the server says block one -- reads it through the lessons' readings
// (services/core/src/repositories/testing/waits.ts) or is declared below with the backend it names, so that no lesson reads any backend's
// wait: an autovacuum's, another pool's. The lessons' connections are the lesson's by the one address they derive theirs from; a statement's
// text, which the server shows from its Parse before it runs, is no proof that it ran. The code is read by the compiler's parser and the
// SQL on the server's own tokens (sqlWrites.ts): a case, a space, a comment or a quote hides nothing. The names read are assembled here,
// so that this census reads none of its own texts.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

import { tokens, type Token } from './sqlWrites.ts';
import { moduleTexts, sourceOf, tree } from './tree.ts';

/** pg_stat_activity's wait columns: the kind of a wait and its event, a lock's by its name ('advisory', 'transactionid', ...). */
const EVENT = ['wait', 'event'].join('_');
const COLUMNS: ReadonlySet<string> = new Set([EVENT, `${EVENT}_type`]);
const BLOCKERS = ['pg', 'blocking', 'pids'].join('_');
/** The view of the locks, read for a lock asked and not yet held or for one held: whose, the reading says. */
const VIEW = ['pg', 'locks'].join('_');
/** A lock the view of the locks shows asked and not yet held, in any spelling of its column: by any alias, negated or compared. */
const GRANTED = ['gran', 'ted'].join('');
const UNGRANTED_AFTER = /^(= false|< > true|! = true|is false|is not true)( |$)/;

/** A name as Postgres reads it: a word folded to lower case, a quoted one as written; null for any other token. */
const nameOf = (token: Token | undefined): string | null => (token !== undefined && (token.kind === 'word' || token.kind === 'quoted') ? token.text : null);

/** The texts a module hands the server, by the compiler's parser -- its strings and templates, never its comments or its code --, each read
 * on the server's own tokens: comments and spaces out, a word in any case, a name quoted as written. */
const sqlOf = (path: string, text: string): Token[][] => moduleTexts(sourceOf(path, text)).map((each) => tokens(each.body));

/** Whether `sql` reads a wait on a lock or a lock: a wait column, the blockers' function called, the view of the locks as a relation, or a
 * lock not yet held, in a text that reads a relation -- a title's prose reads none. */
function readsAWait(sql: readonly Token[]): boolean {
    const relation = sql.some((token) => token.kind === 'word' && token.text === 'from');
    return sql.some((token, i) => {
        const name = nameOf(token);
        if (name === null) return false;
        if (COLUMNS.has(name)) return true;
        if (name === BLOCKERS) return sql[i + 1]?.text === '(';
        if (name === VIEW) {
            const before = nameOf(sql[i - 1]) === null && sql[i - 1]?.text === '.' && nameOf(sql[i - 2]) === 'pg_catalog' ? sql[i - 3] : sql[i - 1];
            return before !== undefined && ['from', 'join', ','].includes(before.text);
        }
        if (name !== GRANTED || !relation) return false;
        const before = sql.slice(Math.max(0, i - 3), i).map((t) => t.text);
        return before.at(-1) === 'not' || (before.at(-1) === '.' && before.at(-3) === 'not') || UNGRANTED_AFTER.test(sql.slice(i + 1, i + 4).map((t) => t.text).join(' '));
    });
}

/** The modules that may read a wait so, each by why. */
const DECLARED: Readonly<Record<string, string>> = {
    'services/core/src/repositories/testing/waits.ts': 'the lessons\' one reading of the waits on what a lesson holds',
    'services/core/src/process/ends.test.ts': 'a pool of its own, by its application name, and the statement under test, by its text',
    'services/core/src/repositories/spaceLexicons.test.ts': 'the REINDEX under test, by its statement',
    'services/core/src/repositories/testing/stageWorld.ts': 'a VACUUM\'s wait on a page\'s pin, by its statement',
    'services/core/src/http/appRoutes.test.ts': 'the blockers of the waiters the lessons\' reading found, by their pids',
    'tools/creation/creation.test.ts': 'the blockers of the waiters the lessons\' reading found, by their pids',
    'services/core/src/repositories/documentStageGate.test.ts': 'a wait on the one backend it names, by its pid',
    'services/core/src/repositories/spaceWriteFactsOfKey.test.ts': 'the transaction under test, by its backend or the one that blocks it',
    'services/core/src/worker/ingestWorker.test.ts': 'the backends the one it names blocks, by its pid',
    'services/core/src/repositories/testing/waits.test.ts': 'its controls: the backends that block one it names, by its pid, a wait queued where its lesson means',
    'services/core/src/repositories/administration.test.ts': 'the locks its own transaction holds, by its own backend',
    'services/core/src/repositories/people.test.ts': 'the advisory locks its own transaction holds, by its own backend',
    'services/core/src/repositories/spaceCascades.test.ts': 'the locks the product\'s transaction holds, by its backend\'s pid',
    'services/core/src/repositories/erasureMarkWriters.test.ts': 'the locks one backend it names holds, granted, by its pid',
    'services/core/src/repositories/listening.test.ts': 'a sleep\'s wait, no lock\'s, of the one backend its statement names',
    'services/core/src/repositories/testing/heldRelay.test.ts': 'a row\'s wait of the one backend its statement names, by its event',
    'services/core/src/repositories/indexRebuild.test.ts': 'the locks its own transaction holds, by its own backend',
    'services/core/src/repositories/indexRebuild.ts': 'no lesson: whatever holds the table of an index to rebuild, or a snapshot, which its rebuild would wait for',
    'services/core/src/repositories/spaceReservation.ts': 'no lesson: whoever waits for the table that the one backend it names vacuums',
    'services/core/src/repositories/spaceReservation.test.ts': 'the locks its own transaction holds, by its own backend; and a sleep\'s wait, no lock\'s, of the one it names, by its pid',
    'tools/db/service-role.ts': 'no lesson: whether the one backend it names, which takes the upkeep\'s turn, waits behind a Space\'s making, by its pid',
    'tools/watch/database.ts': 'no lesson: the watch\'s check of the statements its database holds waiting on a lock, any backend\'s, as it tells them',
};

/** The wait columns as code reads them off a row: by their names, or as a client's camel case gives them. */
const FIELDS: ReadonlySet<string> = new Set([...COLUMNS].flatMap((name) => [name, name.replace(/_(\w)/g, (_, letter: string) => letter.toUpperCase())]));

/** Whether `source`'s code reads a wait column off a row: by a property, by a string's index, or by a name a pattern binds. */
function codeReadsAWait(source: ts.SourceFile): boolean {
    let found = false;
    const visit = (node: ts.Node): void => {
        if (ts.isPropertyAccessExpression(node) && FIELDS.has(node.name.text)) found = true;
        const at = ts.isElementAccessExpression(node) ? bare(node.argumentExpression) : null;
        if (at !== null && ts.isStringLiteralLike(at) && FIELDS.has(at.text)) found = true;
        if (ts.isBindingElement(node) && FIELDS.has((node.propertyName ?? node.name).getText().replace(/^['"`]|['"`]$/g, ''))) found = true;
        if (!found) ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/** The modules of `files` that read a wait on a lock, or a lock, in the SQL they hand the server, or a wait column in their code off the
 * backends their SQL reads. */
const readers = (files: ReadonlyMap<string, string>): string[] => [...files].filter(([path]) => /\.(ts|mts|cts|js|mjs|cjs)$/.test(path))
    .filter(([path, text]) => {
        const texts = sqlOf(path, text);
        return texts.some(readsAWait) || (texts.some((sql) => sql.some((token) => nameOf(token) === ACTIVITY)) && codeReadsAWait(sourceOf(path, text)));
    }).map(([path]) => path).sort();

// @lesson -- red with a lesson that reads any backend's wait on a lock (a count of the database's waiting backends): an autovacuum's wait
// or another pool's statement, waiting beside it, read as the wait the lesson holds for, and the lesson going on before its own came; and
// red with such a reading read past for its case, a space, a comment or a quote.
test('every module that reads a wait on a lock reads the waits on what a lesson holds, or one backend it names, declared with why', () => {
    assert.deepEqual(readers(tree().files), Object.keys(DECLARED).sort());
    // The controls: a reading of any backend's wait, planted, is named, in any case, spacing, comment or quoting the server reads alike; a
    // name the server reads otherwise, a comment, a title's words and a file of prose are not.
    const planted = new Map([['services/core/src/planted.test.ts', `await s.sql\`SELECT 1 FROM pg_stat_activity WHERE datname = \${s.name} AND ${EVENT}_type = 'Lock'\`;\n`],
        ['services/core/src/byEvent.test.ts', `await s.sql\`SELECT 1 FROM pg_stat_activity WHERE datname = \${s.name} AND ${EVENT} = 'advisory'\`;\n`],
        ['services/core/src/locks.test.ts', `await s.sql\`SELECT 1 FROM ${VIEW} lk WHERE NOT lk.${GRANTED} AND lk.locktype = 'advisory'\`;\n`],
        ['services/core/src/compared.test.ts', `await s.sql\`SELECT 1 FROM locks_seen WHERE ${GRANTED} = false\`;\n`],
        ['services/core/src/held.test.ts', `await s.sql\`SELECT mode FROM ${VIEW} WHERE pid = pg_backend_pid()\`;\n`],
        ['services/core/src/blocked.test.ts', `await s.sql\`SELECT 1 FROM pg_stat_activity WHERE cardinality(${BLOCKERS}(pid)) > 0\`;\n`],
        ['services/core/src/capitals.test.ts', `export const statement = "SELECT pid FROM pg_stat_activity WHERE ${EVENT.toUpperCase()}_TYPE = 'Lock'";\n`],
        ['services/core/src/blockers.test.ts', `export const statement = "SELECT ${BLOCKERS.toUpperCase()} (pid) FROM pg_stat_activity";\n`],
        ['services/core/src/quoted.test.ts', `export const statement = 'SELECT 1 FROM pg_catalog . "${VIEW}" , pg_class WHERE NOT /* held */ x . ${GRANTED.toUpperCase()}';\n`],
        ['services/core/src/elsewhere.test.ts', `export const statement = 'SELECT "${EVENT.toUpperCase()}" FROM other; -- ${EVENT}';\ntest('a wait read in ${VIEW}, a lock not ${GRANTED}', () => {});\n`],
        ['docs/notes.md', `\`SELECT ${EVENT}_type FROM pg_stat_activity\`\n`],
        ['services/core/src/joined.test.ts', `export const statement = 'SELECT 1 FROM pg_stat_activity a JOIN ${VIEW} l ON l.pid = a.pid';\n`],
        ['services/core/src/listed.test.ts', `export const statement = 'SELECT 1 FROM pg_class c, ${VIEW} l WHERE l.relation = c.oid';\n`],
        ...[`NOT ${GRANTED}`, `${GRANTED} <> true`, `${GRANTED} != true`, `${GRANTED} IS FALSE`, `${GRANTED} IS NOT TRUE`, `NOT s.${GRANTED}`, `${GRANTED}`, `${GRANTED} = true`]
            .map((where, i) => [`services/core/src/asked${i}.test.ts`, `export const statement = 'SELECT 1 FROM seen s WHERE ${where}';\n`] as [string, string]),
        ['services/core/src/notCalled.test.ts', `export const statement = 'SELECT 1 AS ${BLOCKERS} FROM seen';\n`],
        ['services/core/src/catalog.test.ts', `export const statement = 'SELECT mode FROM pg_catalog.${VIEW} WHERE pid = 1';\n`],
        ['services/core/src/quotedColumn.test.ts', `export const statement = 'SELECT 1 FROM seen WHERE "${EVENT}_type" = 1';\n`],
        ['services/core/src/inCode.test.ts', `const rows = await s.sql\`SELECT * FROM ${ACTIVITY}\`;\nconst waiting = rows.filter((r) => r.${EVENT}_type === 'Lock');\n`],
        ['services/core/src/camel.test.ts', `const rows = await s.sql\`SELECT * FROM ${ACTIVITY}\`;\nconst waiting = rows.filter((r) => r['waitEventType'] === 'Lock');\n`],
        ['services/core/src/notBackends.test.ts', `const rows = await s.sql\`SELECT * FROM seen\`;\nconst waiting = rows.filter((r) => r.${EVENT}_type === 'Lock');\n`],
        ['services/core/src/bound.test.ts', `const rows = await s.sql\`SELECT * FROM ${ACTIVITY}\`;\nconst waiting = rows.filter(({ ${EVENT}_type }) => ${EVENT}_type === 'Lock');\n`],
        ['services/core/src/renamed.test.ts', `const rows = await s.sql\`SELECT * FROM ${ACTIVITY}\`;\nconst [{ waitEventType: kind }] = rows;\n`],
        ['services/core/src/parenthesized.test.ts', `const rows = await s.sql\`SELECT * FROM ${ACTIVITY}\`;\nconst waiting = rows.filter((r) => r[('waitEventType')] === 'Lock');\n`]]);
    assert.deepEqual(readers(planted), ['asked0', 'asked1', 'asked2', 'asked3', 'asked4', 'asked5', 'blocked', 'blockers', 'bound', 'byEvent', 'camel', 'capitals', 'catalog',
        'compared', 'held', 'inCode', 'joined', 'listed', 'locks', 'parenthesized', 'planted', 'quoted', 'quotedColumn', 'renamed'].map((name) => `services/core/src/${name}.test.ts`).sort(),
        'a lock held, read so, a name the blockers\' function is not called by, and a wait column read off rows of no backend, none');
});

/** The lessons' modules that read the cluster's address from the environment, each by why. */
const ADDRESS_READERS: Readonly<Record<string, string>> = {
    'services/core/src/repositories/testing/scratchDatabase.ts': 'the suites\' one address (maintenanceUrl), which names their connections the lesson\'s',
    'tools/db/check.test.ts': 'gate 13\'s address, set and restored around a lesson of what psql is handed',
};

const ADDRESS: ReadonlySet<string> = new Set([['DATABASE', 'URL'].join('_'), ['GENESYSBRAIN', 'DB', 'PORT'].join('_')]);

/** `e` read through what hides nothing of it: parentheses, a non-null or a type's assertion. */
function bare(e: ts.Expression): ts.Expression {
    while (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isTypeAssertionExpression(e)) e = e.expression;
    return e;
}

/** The property `e` reads, by a name or a string's index, of what it reads it of; null for anything else. */
function property(e: ts.Expression): { readonly of: ts.Expression; readonly name: string } | null {
    const read = bare(e);
    if (ts.isPropertyAccessExpression(read)) return { of: read.expression, name: read.name.text };
    if (ts.isElementAccessExpression(read) && ts.isStringLiteralLike(bare(read.argumentExpression))) return { of: read.expression, name: (bare(read.argumentExpression) as ts.StringLiteralLike).text };
    return null;
}

/** Whether `e` is the environment of the process, `process.env`, in any form the compiler reads alike. */
function environment(e: ts.Expression): boolean {
    const read = property(e);
    return read !== null && read.name === 'env' && ts.isIdentifier(bare(read.of)) && (bare(read.of) as ts.Identifier).text === 'process';
}

/** Whether `source` reads the cluster's address from the environment: by a property, an index, or a name taken from it whole. */
function readsTheAddress(source: ts.SourceFile): boolean {
    let found = false;
    const visit = (node: ts.Node): void => {
        const read = ts.isExpression(node) ? property(node) : null;
        if (read !== null && ADDRESS.has(read.name) && environment(read.of)) found = true;
        if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name) && node.initializer !== undefined && environment(node.initializer)
            && node.name.elements.some((element) => ADDRESS.has((element.propertyName ?? element.name).getText().replace(/^['"`]|['"`]$/g, '')))) found = true;
        if (!found) ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
}

/** The lessons and testing modules of `files` that read the cluster's address from the environment. */
const addressReaders = (files: ReadonlyMap<string, string>): string[] => [...files]
    .filter(([path, text]) => /(\.test\.ts|\/testing\/[^/]+\.ts)$/.test(path) && readsTheAddress(sourceOf(path, text))).map(([path]) => path).sort();

// @lesson -- red with a lesson that opens a client on an address it read from the environment: its connections none of the lesson's, the
// waits on what they hold unread (waits.ts), and the lesson going on before the wait it was to see; and red with such a reading read past
// for its parentheses, its index or its name taken whole.
test('no lesson reads the cluster\'s address from the environment but the suites\' one address, which names their connections the lesson\'s', () => {
    assert.deepEqual(addressReaders(tree().files), Object.keys(ADDRESS_READERS).sort());
    // The controls: an address read from the environment in a lesson, planted, in any form, is named; one in a tool, not a lesson's, and
    // another variable, are not.
    const [url, port] = [...ADDRESS];
    const read = `process.env.${url}`;
    const planted = new Map([['services/core/src/planted.test.ts', `const url = ${read} ?? 'postgresql://';\n`],
        ['tools/sealed/testing/planted.ts', `const url = new URL(${read}!);\n`], ['tools/db/planted.ts', `const url = ${read};\n`],
        ['services/core/src/indexed.test.ts', `const url = (process).env [ "${url}" ];\n`], ['services/core/src/whole.test.ts', `const { ${port}: port } = process['env'];\n`],
        ['services/core/src/other.test.ts', `const home = process.env.HOME;\nconst url = env.${url};\nconst its = config.env.${url};\nconst odd = process.other.${url};\n`],
        ['services/core/src/short.test.ts', `const { ${url} } = process.env;\n`],
        ['services/core/src/quotedName.test.ts', `const { '${url}': url } = process.env;\n`]]);
    assert.deepEqual(addressReaders(planted), ['services/core/src/indexed.test.ts', 'services/core/src/planted.test.ts', 'services/core/src/quotedName.test.ts', 'services/core/src/short.test.ts',
        'services/core/src/whole.test.ts', 'tools/sealed/testing/planted.ts']);
});

const ACTIVITY = ['pg', 'stat', 'activity'].join('_');
/** The column of a backend's statement's text, and what reads it by its text: a match of a pattern, its start, its place. Its name is
 * assembled in every text of this census, so that the census reads none of its own. */
const QUERY = ['que', 'ry'].join('');
const MATCHES = /^(not )?(like|ilike|similar to|~ \*|~|! ~ \*|! ~)( |$)/;

/** The lessons' modules that read a backend by its statement's text alone, each with its readings, by what each reads, and why none proves a run. */
const TEXT_READERS: Readonly<Record<string, readonly [readings: readonly string[], why: string]>> = {
    'services/core/src/process/ends.test.ts': [[`${QUERY} like '%oauth_refresh_tokens%'`, `${QUERY} like '%oauth_refresh_tokens%'`, `${QUERY} not like '%${ACTIVITY}%'`,
        `${QUERY} not like 'LOCK%'`, `${QUERY} not like 'LOCK%'`], 'the sessions that last asked a statement, counted once their requests were answered or gone'],
    'services/core/src/repositories/listening.test.ts': [[`${QUERY} like <hole>`], 'the backend of a LISTEN, chosen by its statement to end it'],
    'services/core/src/repositories/planCompilation.test.ts': [[`starts_with(${QUERY}, 'LISTEN ')`], 'the backend of a LISTEN, named by its statement once it has run'],
    'services/core/src/repositories/spaceLexicons.test.ts': [[`${QUERY} like 'REINDEX INDEX CONCURRENTLY%'`, `${QUERY} like 'REINDEX INDEX CONCURRENTLY%'`],
        'the REINDEX under test, chosen by its statement to cancel it'],
    'services/core/src/worker/ingestWorker.test.ts': [[`${QUERY} like 'LISTEN %'`], 'the backend of a LISTEN, chosen by its statement to end it'],
};

/** What `sql` reads a backend by its statement's text by: a pattern matched, its start or its place in it, each with what it is read for. */
function byText(sql: readonly Token[]): string[] {
    const found: string[] = [];
    const operand = (token: Token | undefined) => (token === undefined ? '' : token.kind === 'string' ? `'${token.text}'` : token.kind === 'hole' ? '<hole>' : token.text);
    sql.forEach((token, i) => {
        const name = nameOf(token);
        const match = name === QUERY ? MATCHES.exec(sql.slice(i + 1, i + 5).map((t) => t.text).join(' ')) : null;
        if (match !== null) found.push(`${QUERY} ${match[0].trim()} ${operand(sql[i + 1 + match[0].trim().split(' ').length])}`);
        if ((name === 'starts_with' || name === 'strpos') && sql[i + 1]?.text === '(' && nameOf(sql[i + 2]) === QUERY) found.push(`${name}(${QUERY}, ${operand(sql[i + 4])})`);
        if (name === 'position' && sql[i + 1]?.text === '(') {
            const close = sql.findIndex((t, j) => j > i && t.text === ')');
            if (sql.slice(i, close).some((t, j, inside) => t.text === 'in' && nameOf(inside[j + 1]) === QUERY)) found.push(`position(${operand(sql[i + 2])} in ${QUERY})`);
        }
    });
    return found;
}

/** The lessons and testing modules of `files` that read pg_stat_activity, with the readings of a backend by its statement's text alone. */
const textReaders = (files: ReadonlyMap<string, string>): Record<string, string[]> => Object.fromEntries([...files]
    .filter(([path]) => /(\.test\.ts|\/testing\/[^/]+\.ts)$/.test(path))
    .map(([path, text]) => [path, sqlOf(path, text)] as const)
    .filter(([, texts]) => texts.some((sql) => sql.some((token) => nameOf(token) === ACTIVITY)))
    .map(([path, texts]) => [path, texts.filter((sql) => !sql.some((token) => COLUMNS.has(nameOf(token) ?? ''))).flatMap(byText).sort()] as const)
    .filter(([, readings]) => readings.length > 0).sort(([a], [b]) => (a < b ? -1 : 1)));

// @lesson -- red with a lesson that reads a statement's text as the proof it runs (listening.test.ts, sleeping): the server shows the text
// from the statement's Parse, before its Execute, and the lesson goes on before the statement runs; and red with such a reading read past
// for its case, or swapped for another at the same count.
test('a lesson reads a backend by its statement with its wait, or declares why its reading is no proof that the statement runs', () => {
    assert.deepEqual(textReaders(tree().files), Object.fromEntries(Object.entries(TEXT_READERS).map(([path, [readings]]) => [path, [...readings].sort()])));
    // The controls: a reading by the text alone, planted, in any case, is read by what it reads; the same with its wait, and one in a tool,
    // not a lesson's, are not.
    const reading = (wait: string, by = `${QUERY} LIKE 'SELECT pg_catalog.pg_sleep(%'`) => `await s.sql\`SELECT 1 FROM ${ACTIVITY} WHERE datname = \${s.name}${wait} AND ${by}\`;\n`;
    const starts = `await s.sql\`SELECT pid FROM ${ACTIVITY} WHERE ${['starts', 'with'].join('_')}(${QUERY}, 'LISTEN ')\`;\n`;
    // Each way of matching a text, its start or its place, read alike.
    const ways = [`${QUERY} ILIKE 'x'`, `${QUERY} NOT LIKE 'x'`, `${QUERY} SIMILAR TO 'LISTEN%'`, `${QUERY} ~* 'x'`, `${QUERY} ~ 'x'`, `${QUERY} !~* 'x'`, `${QUERY} !~ 'x'`,
        `${QUERY} LIKE pattern_column`, `strpos(${QUERY}, 'LISTEN') > 0`, `position('LISTEN' in ${QUERY}) > 0`];
    const planted = new Map([['services/core/src/planted.test.ts', reading('')], ['services/core/src/waited.test.ts', reading(` AND ${EVENT}_type = 'Timeout'`)],
        ['services/core/src/starts.test.ts', starts], ['tools/db/planted.ts', reading('')],
        ['services/core/src/lower.test.ts', reading('', `${QUERY.toUpperCase()} like 'select pg_sleep%'`) + reading('', `"${QUERY}" NOT ILIKE 'x'`)],
        ['services/core/src/ways.test.ts', ways.map((way) => reading('', way)).join('')],
        ['services/core/src/noActivity.test.ts', `await s.sql\`SELECT 1 FROM seen WHERE ${QUERY} LIKE 'x'\`;\n`]]);
    assert.deepEqual(textReaders(planted), { 'services/core/src/lower.test.ts': [`${QUERY} like 'select pg_sleep%'`, `${QUERY} not ilike 'x'`],
        'services/core/src/planted.test.ts': [`${QUERY} like 'SELECT pg_catalog.pg_sleep(%'`], 'services/core/src/starts.test.ts': [`starts_with(${QUERY}, 'LISTEN ')`],
        'services/core/src/ways.test.ts': [`${QUERY} ilike 'x'`, `${QUERY} not like 'x'`, `${QUERY} similar to 'LISTEN%'`, `${QUERY} ~ * 'x'`, `${QUERY} ~ 'x'`, `${QUERY} ! ~ * 'x'`,
            `${QUERY} ! ~ 'x'`, `${QUERY} like pattern_column`, `strpos(${QUERY}, 'LISTEN')`, `position('LISTEN' in ${QUERY})`].sort() });
});
