// How a history's page reads the turn of each answer (services/core/src/repositories/conversationTurns.ts, historyColumns): once an answer,
// by one lateral read of the message before it on the conversation's key, beside other conversations of its project. The page's statement
// is planned as the server logged it, its text and its parameters, on a world of 41 conversations; then counted by the plan's nodes that
// read the thread's table. Invented names only.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatWritten } from '../../packages/masker-wire/src/testing/steps.ts';
import { nerDouble } from '../../services/masker/src/ner/testing/nerDouble.ts';
import { sealedWorld } from './testing/world.ts';

const PERSON_NAME = 'Wendeline Okkerby';
const WAITS = { timeout: 300_000 };

/** A logged detail's parameters, `$1 = '...', $2 = NULL`, as values: each text unquoted, NULL null. */
function parametersOf(detail: string): Array<string | null> {
    const values: Array<string | null> = [];
    for (const [, quoted, none] of detail.matchAll(/\$\d+ = (?:'((?:[^']|'')*)'|(NULL))/gu)) values.push(none === 'NULL' ? null : quoted!.replaceAll("''", "'"));
    return values;
}

type PlanNode = { 'Relation Name'?: string; Alias?: string; 'Node Type': string; 'Index Name'?: string; 'Actual Loops': number; 'Actual Rows': number; Plans?: PlanNode[] };

// @lesson -- red with the turn of each answer read by more than one read of the thread's table, by a read for every message of the page
// rather than every answer, or by an index that is not the conversation's key (conversationTurns.ts, historyColumns' lateral read): a page
// that reads each answer's turn twice, or reads the project's other threads to find it.
test('@lesson a history\'s page reads the turn of each answer once, by one read of the message before it on the conversation\'s key, beside other conversations of its project', WAITS, async (t) => {
    const world = await sealedWorld(t, { ner: nerDouble({ names: [{ surface: PERSON_NAME, category: 'person' }] }) });
    const session = await world.signIn();
    assert.equal((await world.ingest(session, `${PERSON_NAME} paid the harbour fee, 1,200 EUR.`)).status, 202);
    await (await world.worker(t)).ended(3);
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages LIMIT 1`;
    const person = /\[PERSON_[0-9a-f]{16}\]/u.exec(passage!.text)![0];
    world.model.script = (attempt) => (attempt.purpose === 'answer' ? { text: JSON.stringify(chatWritten(`${person} paid it.`, [1])) } : undefined);
    const ask = async (conversationId: string, n: number) => {
        const asked = await world.chatted(session, conversationId, { text: `What did ${PERSON_NAME} pay in week ${n + 1}?` }, { consent: 'clear' });
        assert.equal(asked.answer.status, 200, JSON.stringify(asked.answer.body));
    };
    // Other conversations of the project, then hers: six turns and their answers.
    for (let c = 0; c < 40; c += 1) {
        const other = await world.conversation(session);
        for (let n = 0; n < 5; n += 1) await ask(other, n);
    }
    const conversationId = await world.conversation(session);
    for (let n = 0; n < 6; n += 1) await ask(conversationId, n);
    await world.h.scratch.sql`ANALYZE core.conversation_messages, core.conversations`;
    world.h.log.clear();
    const read = await world.history(session, conversationId);
    assert.equal(read.answer.status, 200, JSON.stringify(read.answer.body));
    const [page] = world.h.log.logged().filter((l) => l.statement.includes('conversation_messages'));
    assert.ok(page !== undefined, 'the control: the page\'s statement logged');
    const text = page.statement.replace(/^(execute [^:]*|statement): /u, '');
    const [plan] = await world.h.scratch.sql.unsafe<Array<{ 'QUERY PLAN': Array<{ Plan: PlanNode }> }>>(`EXPLAIN (ANALYZE, FORMAT JSON) ${text}`, parametersOf(page.detail));
    const reads: PlanNode[] = [];
    const visit = (node: PlanNode) => {
        if (node['Relation Name'] === 'conversation_messages') reads.push(node);
        for (const child of node.Plans ?? []) visit(child);
    };
    visit(plan!['QUERY PLAN'][0]!.Plan);
    const pageReads = reads.filter((node) => node['Actual Loops'] === 1);
    const turnReads = reads.filter((node) => node !== pageReads[0]);
    const shown = reads.map((node) => [node.Alias, node['Node Type'], node['Index Name'] ?? null, node['Actual Loops'], node['Actual Rows']]);
    assert.equal(pageReads.length >= 1 && pageReads[0]!['Actual Rows'], 12, `the control: the page's twelve messages read once: ${JSON.stringify(shown)}`);
    assert.equal(turnReads.length, 1, `one read of the turns: ${JSON.stringify(shown)}`);
    assert.deepEqual([turnReads[0]!['Index Name'], turnReads[0]!['Actual Loops'], turnReads[0]!['Actual Rows'] <= 1], ['conversation_messages_pk', 6, true],
        `on the conversation's key, once an answer, one message each: ${JSON.stringify(shown)}`);
});
