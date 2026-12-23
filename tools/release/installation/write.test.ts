// What the program's writing waits for before it goes on, and what stops it: a stage of a version still running once its job has ended,
// before a change that would leave the version at it; a job that ended and did not succeed, whoever's it is; and, once all is written, an
// installation that refuses what it must answer, or answers what it must refuse, of which nothing is kept.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REPO } from '../../clients/testing/world.ts';
import type { Json } from '../../rehearsal/contracts.ts';
import type { Called } from './clients.ts';
import type { Made } from './kept.ts';
import { IN_CLEAR } from './material.ts';
import type { Askers } from './people.ts';
import { HeldCall, installationWorld } from './testing/world.ts';
import { WRITE, Writer, readyToAsk } from './write.ts';

const nothingMade = (ids: Record<string, string> = {}): Made => ({ began: '2026-12-23T00:00:00.000Z', ids, people: {}, asked: {}, underWay: [] });

// @lesson -- red with the masks put back as soon as the note's job has ended: withheld at its second stage, the note is never at its last,
// and every later wait for the worker's rest runs out.
test('@lesson the open note is at its last stage before the names are masked again, though its brief still ran when its job had ended', { timeout: 90_000 }, async (t) => {
    const brief = new HeldCall((prompt) => prompt.includes(IN_CLEAR.split(':')[0]!));
    t.after(() => { brief.letThrough(); });
    const w = await installationWorld(t, REPO, brief);
    const writer = new Writer(w.askers, nothingMade(), w.mcpClient, w.say);
    const must = writer.must.bind(writer);
    writer.must = async (by, operation, input, what) => {
        const noted = brief.holding && writer.made.ids['document the open note'] !== undefined;
        if (noted) await brief.reached;
        const answer = await must(by, operation, input, what);
        // The brief ends once the program has looked at the feed, or has changed the profile.
        if (noted && ['readChanges', 'updateProject'].includes(operation)) brief.letThrough();
        return answer;
    };
    for (const [, step] of WRITE.slice(0, 3)) await step(writer);
    assert.equal(brief.holding, false, 'the brief was held');
    await writer.rested();
});

/** Askers whose core takes each write and says of its job that it ended `state`, and whose MCP host is answered the same. */
const endingAs = (state: string): Askers => {
    const taken = (value: Json): Called => ({ value, refused: null });
    const answer = (operation: string): Called => taken(/job/i.test(operation) ? { state, documentId: 'a document', version: 1 } : { endUserId: 'usr', jobId: 'job', approval: 'approved' });
    return {
        clients: { call: async (_held: unknown, operation: string) => answer(operation) }, tool: async (name: string) => answer(name), hostSignsIn: async () => {},
        kept: { key: () => ({}) }, person: async (label: string) => ({ label }), session: async () => ({}), clock: { now: () => 0, sleep: async () => {} },
    } as unknown as Askers;
};

// @lesson -- red with a job of the end user's or of the MCP host's taken as done once it has ended: one that failed left nothing written, and
// the installation was read, and kept, as though it held a memory of hers or a note of the host's.
test('@lesson a job that ended and did not succeed stops the program: a writer\'s, an end user\'s memory\'s and the MCP host\'s', async () => {
    const ids = { project: 'prj', alpha: 'alpha', apart: 'apart' };
    const host = WRITE.find(([what]) => what.includes('an MCP host signed in'))![1];
    for (const state of ['failed', 'refused', 'abandoned']) {
        const writer = (): Writer => new Writer(endingAs(state), nothingMade({ ...ids }), 'https://host.example.test/client.json', () => {});
        await assert.rejects(writer().writes('a note', 'owner', { content: 'a text' }), new RegExp(`^Error: the job of a note ended ${state}$`));
        await assert.rejects(readyToAsk(writer()), new RegExp(`^Error: the job of a memory of an end user ended ${state}$`));
        await assert.rejects(host(writer()), new RegExp(`^Error: the job of the MCP host's note ended ${state}$`));
    }
});
