// The final proof's hosted MCP asker (clients.ts) before an edge of the lesson's own on the loopback: a token past its life, answered 401,
// taken again of the host's authorization and the question asked once more, so that no answer of the hosted MCP counts as refused for
// a token the proof held too long; and the text a reader reads, a release's part after the answer.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { hostedMcpAsker, partText, type At } from './clients.ts';
import { QUESTION } from './testing/proofWorld.ts';

// @lesson -- red with the hosted MCP asked on the first token whatever the edge answers (clients.ts, hostedMcpAsker): every question after
// the token's end counted refused, status_401, though the host may ask.
test('@lesson a hosted MCP\'s token the edge refuses, 401, is taken again and the question asked once more on the new one', async (t) => {
    const seen: string[] = [];
    const edge = createServer((request, response) => {
        seen.push(String(request.headers.authorization));
        request.resume();
        request.on('end', () => {
            if (request.headers.authorization !== 'Bearer gbe_TEST-second') { response.writeHead(401).end(); return; }
            response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { structuredContent: { answer: { text: 'TEST answered', values: [] } } } }));
        });
    });
    await new Promise<void>((resolve) => { edge.listen(0, '127.0.0.1', resolve); });
    t.after(() => new Promise<void>((resolve) => { edge.close(() => resolve()); }));
    const resource = `http://127.0.0.1:${(edge.address() as { port: number }).port}/mcp`;
    const tokens = ['gbe_TEST-first', 'gbe_TEST-second'];
    let taken = 0;
    const at = { endpoint: 'https://api.example.test', connect: resource, environment: 'dev', anchor: null, edgeOrigin: resource, authority: '' } as At;
    const asker = await hostedMcpAsker(at, async () => ({ resource, token: tokens[taken++]! }));
    const answered = await asker.ask({ id: 'TEST', question: QUESTION, projectId: 'prj_TEST', space: 'space_TEST', marked: false });
    assert.deepEqual([answered.read, taken, seen], [{ refused: null, text: 'TEST answered' }, 2, ['Bearer gbe_TEST-first', 'Bearer gbe_TEST-second']]);
});

// @lesson -- red with a release's part left out of the text a reader reads (clients.ts, partText): the count would read the agent's answer
// alone where the reader reads what the release found of the question beside it.
test('@lesson a reader reads after the answer what a release found beside it, each value in its tag\'s place, a blank line between; nothing where none came', () => {
    const person = '[PERSON_0123456789abcdef]';
    const reply = { answer: { text: 'TEST the agent read on.', releasedPart: { from: 'memory', text: `TEST ${person} signed it.`, values: [{ tag: person, value: 'Varrow Quint' }] } } };
    assert.equal(partText(reply), '\n\nTEST Varrow Quint signed it.');
    assert.equal(partText({ answer: { text: 'TEST the agent read on.' } }), '');
    assert.equal(partText({ answer: { text: 'TEST', releasedPart: { from: 'memory', text: `TEST ${person}.` } } }), `\n\nTEST ${person}.`, 'a part of no values, as the CLI writes it in text');
    assert.equal(partText(null), '');
});
