// `gb export`'s folder (apps/cli/src/commands/export.ts) over a core of the test's own, which answers as the operations declare: what each
// file holds, masked and in clear; a stopped export going on with nothing read twice; a document changed or deleted while it runs right in it;
// the files' modes; a folder of another export refused. On the real core, through the CLI: tools/clients/cliExport.test.ts. Invented names only.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { exportProject, type ExportAsk } from '../../apps/cli/src/commands/export.ts';
import { GenesysBrainError } from '../../packages/sdk/src/index.ts';

type Json = Record<string, unknown>;
type Doc = { version: number; changes: number; space: string; types: string[]; texts: string[]; deleted?: boolean };

const SPACE = `space_${'a'.repeat(24)}`;
const PERSON = '[PERSON_00000000000000aa]';
const HELD = '[CARD_00000000000000bb_1]';
const TYPE = `typ_${'1'.repeat(24)}`;

/** A core of one Space, one type and one conversation: its documents are the test's to change, its calls counted, a call told before it answers. */
function core(docs: Record<string, Doc>) {
    const calls: Array<readonly [string, Json]> = [];
    const hooks: { before?: (operation: string, input: Json) => void } = {};
    const catalog = { name: 'role_held' };
    let clock = 1_000_000;
    let ticket = 0;
    const order = new Map<string, number>();
    const stamp = (id: string): void => { ticket += 1; order.set(id, ticket); };
    for (const id of Object.keys(docs)) stamp(id);
    const writing = { written_at: '2026-01-02', order: 1, source: 'document', speaker: null, mine: true, app: null, host: null };
    const inClear = (data: Json, clear: boolean): Json => {
        const text = JSON.stringify(data);
        const values = [...(text.includes(PERSON) ? [{ tag: PERSON, value: 'TEST Ada "Q" Vale' }] : []), ...(text.includes(HELD) ? [{ tag: HELD, reason: 'not_output' }] : [])];
        return { data: { ...data, ...(clear && values.length > 0 ? { values } : {}) }, presentation: clear ? { requested: 'x', effective: 'x' } : { requested: 'masked', effective: 'masked' } };
    };
    const answer = (operation: string, input: Json): unknown => {
        const clear = (input.consent as { mode?: string } | undefined)?.mode === 'clear';
        switch (operation) {
            case 'listSpaces': return { data: [{ spaceId: SPACE, name: 'TEST' }] };
            case 'listTypes': return { data: [{ typeId: TYPE, name: catalog.name, version: 1 }], nextCursor: null };
            case 'listConversations': return { data: [{ conversationId: `conv_${'c'.repeat(24)}`, spaceId: SPACE, lastPosition: 2 }], nextCursor: null };
            case 'readMaskedHistory': return { data: [{ position: 1, role: 'turn', text: `TEST ask ${PERSON}` }], nextCursor: null, presentation: { effective: 'masked' } };
            case 'readHistory': return { data: [{ position: 1, role: 'turn', text: `TEST ask ${PERSON}`, values: [{ tag: PERSON, value: 'TEST Ada "Q" Vale' }] }], nextCursor: null, presentation: { effective: 'x' } };
            case 'readChanges': {
                const from = Number(input.cursor ?? 0);
                const items = Object.entries(docs).filter(([id, doc]) => order.get(id)! > from && !(from === 0 && doc.deleted === true)).sort(([a], [b]) => order.get(a)! - order.get(b)!)
                    .map(([documentId, doc]) => ({ documentId, spaceId: doc.space, change: doc.deleted === true ? 'deleted' : 'stage', changes: doc.changes, typeIds: doc.types }));
                return { items, cursor: String(ticket), nextPollMs: 2_000, truncated: false, narrowed: false, reread: false, fromStart: input.cursor === undefined };
            }
            case 'toolRead': {
                const doc = docs[input.doc as string];
                if (doc === undefined || doc.deleted === true) return inClear({ error: '"doc" names no document this reader may read' }, clear);
                const n = input.passage as number;
                // Its last passage in two parts, a row longer than a reply: a passage a page.
                const row = { passage: n, text: doc.texts[n - 1] };
                const base = { document: input.doc, page: n * 2, last_page: doc.texts.length * 2, version: doc.version, ...writing };
                if (n < doc.texts.length) return inClear({ ...base, complete: true, ...(n === 1 ? { brief: { title: `TEST of ${PERSON}` }, period: null } : {}), passages: [row] }, clear);
                const text = JSON.stringify(row);
                const from = input.cursor === undefined ? 0 : 5;
                return inClear({ ...base, passages: [], complete: from > 0, ...(from > 0 ? {} : { next_cursor: [n, 5, 'd'] }),
                    part: { row: [n], from, characters: text.length, text: from > 0 ? text.slice(5) : text.slice(0, 5) } }, clear);
            }
            case 'toolRecords': {
                const rows = Object.entries(docs).filter(([, doc]) => doc.deleted !== true && doc.types.includes(TYPE)).map(([id, doc]) => ({ unit: `TEST ${id.slice(-1)}`, sources: doc.version,
                    front: { holder: [{ value: PERSON, day: null, day_is: 'bound', said_by: [{ id: [SPACE, `mem_${id}`] }] }] }, next_change: null }));
                return inClear({ type: catalog.name, returned: rows.length, complete: true, rows }, clear);
            }
            case 'toolUnitHistory': return inClear({ total: 2, complete: true, rows: [{ id: input.record, statement: `TEST ${PERSON} paid ${HELD}` }] }, clear);
            default: throw new Error(operation);
        }
    };
    const ask = (out: string, over: Partial<ExportAsk> = {}): ExportAsk => ({
        client: { call: async (operation, input) => { hooks.before?.(operation, input as Json); calls.push([operation, input as Json]); return answer(operation, input as Json); } },
        out, endpoint: 'https://test.example', project: `prj_${'0'.repeat(24)}`, asker: 'app:TEST', endUser: null, consent: 'masked', version: 'TEST', patient: true,
        signal: new AbortController().signal, now: () => clock, sleep: async (ms) => { clock += ms; }, say: () => {}, ...over,
    });
    return { calls, hooks, catalog, ask, stamp };
}

const id = (n: number): string => `doc_${String(n).padStart(32, '0')}`;
const world = (): Record<string, Doc> => ({
    [id(1)]: { version: 1, changes: 3, space: SPACE, types: [TYPE], texts: [`TEST ${PERSON} opened`, `TEST ${HELD} shut`] },
    [id(2)]: { version: 2, changes: 4, space: SPACE, types: [TYPE], texts: ['TEST plain'] },
});
function folder(t: TestContext): string {
    const dir = mkdtempSync(join(tmpdir(), 'gb-export-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return join(dir, 'TEST-out');
}
const lines = (out: string, name: string): Json[] => readFileSync(join(out, name), 'utf8').split('\n').slice(0, -1).map((line) => JSON.parse(line) as Json);
const textsOf = (line: Json): unknown[] => (line.pages as Array<{ passages: Array<{ text: string }> }>).flatMap((page) => page.passages.map((passage) => passage.text));

test('an export holds the Spaces, the types, each document whole, the units with their statements and the conversations, each file counted and digested, 0600 in folders 0700', async (t) => {
    const at = core(world());
    const out = folder(t);
    const { manifest } = await exportProject(at.ask(out));
    assert.deepEqual([manifest.format, manifest.settled, manifest.documents, manifest.conversations, manifest.presented], ['genesysbrain-export/1', true, 2, 1, ['masked']]);
    assert.deepEqual(readdirSync(out).sort(), ['conversations', 'documents', 'manifest.json', 'records', 'spaces.jsonl', 'types.jsonl'], 'no state and no part is left');
    const [first, second] = lines(out, `documents/${SPACE}.jsonl`);
    assert.deepEqual([first!.document, first!.brief, (first!.pages as Json[]).map((page) => page.page), textsOf(first!)],
        [id(1), { title: `TEST of ${PERSON}` }, [2, 4], [`TEST ${PERSON} opened`, `TEST ${HELD} shut`]], 'pages with no passage between them, a passage in parts joined');
    assert.deepEqual([second!.version, textsOf(second!)], [2, ['TEST plain']]);
    assert.deepEqual(lines(out, 'records/role_held.jsonl').map((unit) => (unit.history as unknown[] | undefined)?.length ?? 0), [0, 1], 'the statements where a unit has more than one source');
    assert.deepEqual(lines(out, `conversations/conv_${'c'.repeat(24)}.jsonl`).map((line) => line.text ?? line.lastPosition), [2, `TEST ask ${PERSON}`]);
    const files = manifest.files as Record<string, { lines: number; sha256: string }>;
    for (const [name, { lines: count, sha256 }] of Object.entries(files)) {
        const bytes = readFileSync(join(out, name));
        assert.deepEqual([bytes.toString().split('\n').length - 1, createHash('sha256').update(bytes).digest('hex'), statSync(join(out, name)).mode & 0o777], [count, sha256, 0o600], name);
    }
    assert.deepEqual(['', 'documents', 'records', 'conversations'].map((name) => statSync(join(out, name)).mode & 0o777), [0o700, 0o700, 0o700, 0o700]);
});

test('asked in clear, each text holds the values let out in their tags\' places, and the line names each tag held back and why', async (t) => {
    const out = folder(t);
    await exportProject(core(world()).ask(out, { consent: 'clear' }));
    const [first] = lines(out, `documents/${SPACE}.jsonl`);
    assert.deepEqual([first!.brief, textsOf(first!), first!.withheld], [{ title: 'TEST of TEST Ada "Q" Vale' }, ['TEST TEST Ada "Q" Vale opened', `TEST ${HELD} shut`], [{ tag: HELD, reason: 'not_output' }]]);
    const [one, two] = lines(out, 'records/role_held.jsonl');
    assert.deepEqual([one!.withheld, two!.withheld, (two!.history as Json[])[0]!.statement], [undefined, [{ tag: HELD, reason: 'not_output' }], `TEST TEST Ada "Q" Vale paid ${HELD}`]);
    assert.equal(lines(out, `conversations/conv_${'c'.repeat(24)}.jsonl`)[1]!.text, 'TEST ask TEST Ada "Q" Vale');
});

// @lesson -- red with the parts read left out of what a run again looks at (export.ts, #documents): the first document was read twice.
test('@lesson an export stopped goes on where it stopped: what it read is not read again, and its folder takes no other export', async (t) => {
    const at = core(world());
    const out = folder(t);
    at.hooks.before = (operation, input) => {
        if (operation === 'toolRead' && input.doc === id(2)) throw new GenesysBrainError({ code: 'TEST', action: 'none', retryable: false, title: 'TEST', status: 500 });
    };
    await assert.rejects(exportProject(at.ask(out)), { code: 'TEST' });
    assert.ok(!readdirSync(out).includes('manifest.json'), 'unfinished: no manifest');
    delete at.hooks.before;
    await assert.rejects(exportProject(at.ask(out, { consent: 'clear' })), { code: 'usage' }, 'another consent is another export');
    at.calls.length = 0;
    const { manifest } = await exportProject(at.ask(out));
    assert.deepEqual([manifest.settled, manifest.documents], [true, 2]);
    assert.ok(!at.calls.some(([operation, input]) => operation === 'toolRead' && input.doc === id(1)), 'the first document was read before the stop');
    assert.ok(!at.calls.some(([operation]) => operation === 'readMaskedHistory'), 'and so was the conversation');
    await assert.rejects(exportProject(at.ask(out)), { code: 'usage' }, 'a finished one takes nothing more');
    const other = folder(t);
    rmSync(other, { recursive: true, force: true });
    writeFileSync(other, 'TEST');
    await assert.rejects(exportProject(at.ask(other)), GenesysBrainError, 'a file is no folder');
});

// @lesson -- red with the feed read once (export.ts, run): the version replaced and the document deleted stayed in the export.
test('@lesson a document changed or deleted while the export runs is right in it, and its types\' units are read again', async (t) => {
    const docs: Record<string, Doc> = { ...world(), [id(3)]: { version: 1, changes: 3, space: SPACE, types: [TYPE], texts: ['TEST gone'] } };
    const at = core(docs);
    const out = folder(t);
    let done = false;
    at.hooks.before = (operation) => {
        if (operation !== 'toolRecords' || done) return;
        done = true;
        Object.assign(docs[id(2)]!, { version: 3, changes: 7, texts: ['TEST new'] });
        docs[id(3)]!.deleted = true;
        at.stamp(id(2));
        at.stamp(id(3));
    };
    const { manifest } = await exportProject(at.ask(out));
    assert.deepEqual([manifest.settled, manifest.documents, manifest.deletedMeanwhile], [true, 2, 1]);
    assert.deepEqual(lines(out, `documents/${SPACE}.jsonl`).map((line) => [line.document, line.version, textsOf(line).at(-1)]), [[id(1), 1, `TEST ${HELD} shut`], [id(2), 3, 'TEST new']]);
    assert.equal(at.calls.filter(([operation]) => operation === 'toolRecords').length, 2);
});

// @lesson -- red with the records' files of an earlier run kept whatever the catalog now names (export.ts, #finish): an erasure renames a type
// whose name holds the person's, and the export begun before it kept the units under the name erased.
test('@lesson a type renamed between two runs of an export leaves no file under its old name; a file longer than one read is digested whole', async (t) => {
    const docs = world();
    docs[id(2)]!.texts = [`TEST ${'long '.repeat(300_000)}`];
    const at = core(docs);
    const out = folder(t);
    at.hooks.before = (operation) => {
        if (operation === 'readChanges' && at.calls.some(([called]) => called === 'toolRecords')) throw new GenesysBrainError({ code: 'TEST', action: 'none', retryable: false, title: 'TEST', status: 500 });
    };
    await assert.rejects(exportProject(at.ask(out)), { code: 'TEST' });
    assert.deepEqual(readdirSync(join(out, 'records')), ['role_held.jsonl'], 'the control: its units written before the stop');
    delete at.hooks.before;
    at.catalog.name = 'redacted_1';
    const { manifest } = await exportProject(at.ask(out));
    assert.deepEqual([manifest.settled, readdirSync(join(out, 'records')), lines(out, 'records/redacted_1.jsonl').length], [true, ['redacted_1.jsonl'], 2]);
    const bytes = readFileSync(join(out, `documents/${SPACE}.jsonl`));
    assert.ok(bytes.length > 1 << 20, 'the control: longer than one read');
    assert.deepEqual((manifest.files as Json)[`documents/${SPACE}.jsonl`], { lines: 2, sha256: createHash('sha256').update(bytes).digest('hex') });
});
