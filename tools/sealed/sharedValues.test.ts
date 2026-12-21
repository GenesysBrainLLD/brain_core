// Two persons' values written alike in one typed write, which its masking writes as one tag, on the real core and masker: her erasure, run
// by its runner to its end, takes her record and her occurrence of the value, and the other person's record keeps the value under a tag
// given again in the write's dictionary, read in clear by a member; her tag stands nowhere. After the third stage, and between the stages,
// the third stage held at its records' vectors while the erasure runs. Every name and figure is invented.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { embeddingDouble } from '../../services/core/src/embedding/testing/transport.ts';
import { rows } from '../../services/core/src/http/testing/harness.ts';
import { confirmedErasure } from './testing/erasures.ts';
import { PROJECT, SPACE, sealedWorld, type SealedWorld } from './testing/world.ts';

const WAITS = { timeout: 120_000 };
const HER = 'Odalys Brandt';
const HIM = 'Malin Westfield';
const QUOTE_FIELDS = [
    { name: 'berth', type: 'string', description: 'The berth quoted.', required: true },
    { name: 'price', type: 'amount', description: 'The price quoted.', required: true },
    { name: 'quoted_by', type: 'entity', description: 'Who quoted it.', required: false },
];

/** A quote's type declared by the project's owner, its price its quoter's: its id. */
async function declared(world: SealedWorld): Promise<string> {
    const { bearer } = await world.h.signIn('owner', { use: 'admin' });
    const reply = await world.proven(bearer, `/v1/projects/${PROJECT}/types`, {
        name: 'personal_quote', description: 'A price quoted for a berth.', fields: QUOTE_FIELDS, unitKey: ['berth'], subject: [['berth']], succession: 'state',
        personalValues: [{ field: 'price', person: 'quoted_by' }],
    });
    assert.equal(reply.status, 201, reply.text);
    return (JSON.parse(reply.text) as { typeId: string }).typeId;
}

/** Every row of the project's stores whose texts hold `tag`, by its store. */
async function holding(world: SealedWorld, tag: string): Promise<string[]> {
    const found = await world.h.scratch.sql<Array<{ store: string }>>`
        SELECT 'documents' AS store FROM core.documents WHERE typed_records::text LIKE ${`%${tag}%`}
        UNION ALL SELECT 'passages' FROM core.passages WHERE text LIKE ${`%${tag}%`}
        UNION ALL SELECT 'memories' FROM core.memories WHERE extracted_fields::text LIKE ${`%${tag}%`} OR content LIKE ${`%${tag}%`}`;
    return found.map((r) => r.store).sort();
}

/** The quotes a member reads in clear in the world's Space: each record's berth beside the values its row shows. */
async function inClear(world: SealedWorld) {
    const { result } = await world.searched(await world.signIn('reader'), { question: 'Which berth has a quote?', spaces: [SPACE], want: 'rows' }, 'clear');
    return (result as { data: ReadonlyArray<{ text: string; values?: ReadonlyArray<{ tag: string; value?: string }> }> }).data
        .map((row) => ({ berth: /berth: (\w+)/u.exec(row.text)?.[1] ?? null, values: (row.values ?? []).map((v) => v.value ?? null).sort() }));
}

/** The world, the quotes' type, and two records of one write that its worker writes: hers and his, their prices alike or apart. */
async function quoted(t: TestContext, alike: boolean, between: boolean) {
    const world = await sealedWorld(t, { double: { names: [{ surface: HER, category: 'person' }, { surface: HIM, category: 'person' }] } });
    await rows(world.h).member(PROJECT, SPACE, 'reader');
    const type = { id: await declared(world), version: 1 };
    // Between the stages: the third stage held at its records' vectors, past its read of the records in flight and before its commit.
    const held: Array<() => void> = [];
    const inner = embeddingDouble();
    const embeddings = { ...inner, async embeddings(...args: Parameters<typeof inner.embeddings>) {
        if (between && args[1].caller.startsWith('RecordEmbedding') && held.length === 0) await new Promise<void>((resolve) => { held.push(resolve); });
        return inner.embeddings(...args);
    } };
    const worker = await world.worker(t, { embeddings: { transport: embeddings, embeddingModelName: 'text-embedding-3-large' } });
    const author = await world.signIn();
    const records = [{ berth: 'East', price: 'USD 4,200.50', quoted_by: HER }, { berth: 'South', price: alike ? 'USD 4,200.50' : 'USD 3,455.20', quoted_by: HIM }];
    const written = await world.ingest(author, '', { publishToSpace: true, typed: { type, records } });
    assert.equal(written.status, 202, JSON.stringify(written.body));
    const { documentId } = written.body as { readonly documentId: string };
    if (between) {
        for (let waited = 0; held.length === 0; waited += 1) {
            assert.ok(waited < 2_000, 'the third stage reaches its records\' vectors');
            await new Promise((resolve) => setTimeout(resolve, 10));
        }
    } else {
        // A still world before the erasure the lessons run: the write's stages ended, none due, the runners at rest.
        await worker.settled();
        await worker.atRest();
    }
    const [inFlight] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT typed_records::text AS text FROM core.documents
        WHERE document_id = ${documentId} AND typed_records IS NOT NULL`;
    const [passage] = await world.h.scratch.sql<Array<{ text: string }>>`SELECT text FROM core.passages WHERE text LIKE '%berth: East%'`;
    const theirs = /\[AMOUNT_[0-9a-f]{16}_[0-9]+\]/u.exec(passage!.text)![0];
    return { world, worker, held, theirs, inFlight: inFlight?.text ?? null };
}

// @lesson -- red with the erasure's rewrite of a value shared by two persons' records read as one, in the records in flight or the passages
// (storeErasure.ts, documentAfter's records each their own, passageAfter's occurrences), or with its tag left standing for him or dropped
// with her (givenAgain; the masker's reseal, erasure.ts, givenAgain): his amount goes with her, or her tag still reads it.
for (const between of [false, true]) for (const alike of [true, false]) test(`@lesson two persons' prices written ${alike ? 'alike, one tag' : 'apart, the control'}, her erasure run to its end ${between ? 'between the stages' : 'after the third stage'}: his record keeps his price, read in clear, under a tag given again where hers was his too; hers goes; her tag stands nowhere`, WAITS, async (t) => {
    {
        const { world, worker, held, theirs, inFlight } = await quoted(t, alike, between);
        assert.ok(!between || (inFlight !== null && inFlight.includes(theirs)), 'the control: the records in flight when the erasure runs');
        assert.deepEqual((await inClear(world)).sort((a, b) => String(a.berth).localeCompare(String(b.berth))), [{ berth: 'East', values: [HER, 'USD 4,200.50'].sort() },
            { berth: 'South', values: [HIM, alike ? 'USD 4,200.50' : 'USD 3,455.20'].sort() }], 'the control: both read in clear');
        const { runner } = await confirmedErasure(t, world, [world.identityOfName('PERSON', HER)]);
        assert.equal(await runner.pass(), 1, 'her erasure taken once');
        const [ended] = await world.h.scratch.sql<Array<{ finished_at: Date | null }>>`SELECT finished_at FROM core.person_erasures`;
        assert.ok(ended?.finished_at instanceof Date, 'the erasure finished');
        if (between) {
            held[0]!();
            await worker.settled();
            await worker.atRest();
        }
        const read = await inClear(world);
        assert.deepEqual(read.filter((row) => row.berth === 'South').map((row) => row.values), [[HIM, alike ? 'USD 4,200.50' : 'USD 3,455.20'].sort()], JSON.stringify(read));
        assert.ok(read.filter((row) => row.berth === 'East').every((row) => !row.values.includes('USD 4,200.50') && !row.values.includes(HER)), JSON.stringify(read));
        assert.deepEqual(await holding(world, theirs), [], 'her tag stands nowhere');
    }
});
