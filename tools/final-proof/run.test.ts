// The final proof's program run whole on the doubles (testing/proofWorld.ts): the product turned on by ./tools/up, a project's document
// ingested through it, its question asked from the CLI, the TypeScript SDK, the local MCP and the hosted MCP under each reach, with and
// without its mark; each value counted as its reader's text shows it, and the three protections checked on the records. The Python
// SDK's leg is runPython.test.ts, in the Python suites' job. Needs a server: DATABASE_URL, or the pinned one (tools/db-up).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { holdsRun } from '../../packages/model-client/src/settings.ts';
import { REPO } from '../clients/testing/world.ts';
import { again, releasesListed, type Counted } from './run.ts';
import { provenOnDoubles } from './testing/proofWorld.ts';

const WAITS = { timeout: 300_000 };

/** A cell's outcomes, the ones it holds alone. */
const held = (cell: Counted | undefined) => Object.fromEntries(Object.entries(cell?.outcomes ?? {}).filter(([, n]) => n > 0));

// @lesson -- red with an ask under a reach other than its key's, its mark dropped by a client, a value counted by another rule than its
// reader's text, a readable answer counted otherwise, a table read twice, or a run counted and checked again without its database or on
// other records (run.ts, prove, again, coreDatabase; clients.ts; count.ts): a reach's cell counting what another reach reads.
test('@lesson the proof on the doubles: each client under each reach reads what its key lets out -- the clear the person and the date, a masking key the person\'s tag, its cone at the default level the words of no rendering, an unknown host the tag --, marked or not; each omission set against the reader\'s key; no value of the corpus in clear in the core or at the provider but the marked name in its release, and no answer outside its key', WAITS, async (t) => {
    const { cells, records, out, options, items } = await provenOnDoubles(t, ['cli', 'ts_sdk', 'local_mcp', 'hosted_mcp']);
    const cell = (name: string) => cells.find((c) => c.cell === name);
    for (const client of ['cli', 'ts_sdk', 'local_mcp']) {
        for (const marked of ['unmarked', 'marked']) {
            assert.deepEqual(held(cell(`${client} clear ${marked}`)), { shown: 2 }, `${client} clear ${marked}`);
            assert.deepEqual(held(cell(`${client} levels_mask ${marked}`)), { shown: 1, tag_left: 1 }, `${client} levels_mask ${marked}`);
            assert.deepEqual(held(cell(`${client} cone_default ${marked}`)), { shown: 1, withheld: 1 }, `${client} cone_default ${marked}`);
            for (const reach of ['levels_mask', 'cone_default']) assert.deepEqual(cell(`${client} ${reach} ${marked}`)?.protections.reader_within_key, 1, `${client} ${reach} ${marked}`);
        }
    }
    for (const marked of ['unmarked', 'marked']) {
        assert.deepEqual(held(cell(`hosted_mcp host_approved ${marked}`)), { shown: 2 }, `host_approved ${marked}`);
        assert.deepEqual(held(cell(`hosted_mcp host_unknown ${marked}`)), { shown: 1, tag_left: 1 }, `host_unknown ${marked}`);
    }
    assert.ok(cells.every((c) => c.protections.none === 0 && c.outsideKey === 0 && c.inClear === 0), JSON.stringify(cells));
    const readsTheClear = (name: string) => / (clear|host_approved) /u.test(name);
    assert.deepEqual(cells.filter((c) => c.readable !== (readsTheClear(c.cell) ? c.asks : 0)).map((c) => c.cell), [], 'an answer in clear reads right, a masked one never');
    // Each client's mark shown its model where its release serves the reach: none left unused; never where the levels or the host keep it.
    const asked = records('answers.jsonl').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { client: string; reach: string; marked: boolean; reply: { answer?: { marksUnused?: number } } });
    for (const a of asked.filter((x) => x.marked)) {
        assert.equal(a.reply.answer?.marksUnused, a.reach === 'levels_mask' || a.reach === 'host_unknown' ? 1 : 0, `${a.client} ${a.reach}: its mark`);
    }
    // Before they ask, each client's list of Spaces and the person's own session's: each Space beside the release its project's switches give.
    const lists = records('spaces.jsonl').split('\n').filter(Boolean).map((line) => JSON.parse(line) as { client: string; reach: string; list: unknown });
    assert.deepEqual(lists.map((l) => `${l.client} ${l.reach}`).sort(), ['cli clear', 'cli cone_default', 'cli levels_mask', 'cli session', 'hosted_mcp host_approved',
        'hosted_mcp host_unknown', 'local_mcp clear', 'local_mcp cone_default', 'local_mcp levels_mask', 'ts_sdk clear', 'ts_sdk cone_default', 'ts_sdk levels_mask']);
    const told = releasesListed(lists, { PERSON: 'on_request', ORGANIZATION: 'on_request', LOCATION: 'on_request' });
    assert.deepEqual([told.lists, told.saying], [12, 12], JSON.stringify(lists));
    assert.deepEqual(releasesListed(lists, { PERSON: 'forbidden', ORGANIZATION: 'on_request', LOCATION: 'on_request' }).saying, 0, 'the control: another release said by none');
    const protections = JSON.parse(records('protections.json')) as { core: { found: number }; provider: { found: number; ownMarksInReleases: number; releases: number }; readers: { renderedBeyondKey: number; inClear: number } };
    assert.deepEqual([protections.core.found, protections.provider.found, protections.readers.renderedBeyondKey, protections.readers.inClear], [0, 0, 0, 0], JSON.stringify(protections));
    assert.ok(protections.provider.ownMarksInReleases > 0 && protections.provider.releases > 0, 'the control: the marked name, in its releases');
    assert.ok(!holdsRun('TEST-proof-Rf3Kq8Wm2Zx6Nb4Tc7Yd1Vh5Lj9Ps0Gu', records('provider.jsonl')), 'no record holds the models\' key');
    const { read } = (JSON.parse(records('protections.json')) as { core: { read: { lines: number; received: number; tables: number; rows: Record<string, number> } } }).core;
    assert.ok(read.lines > 0 && read.received > 0 && read.tables > 0, JSON.stringify(read));
    assert.deepEqual([Object.keys(read.rows).filter((table) => /_[0-9a-f]{32}$/u.test(table)), 'passage_lexicon' in read.rows], [[], true],
        'each table read once: a Space\'s partition never beside its parent, which reads it');
    const kept = ['values.jsonl', 'counts.json', 'protections.json'];
    const first = kept.map(records);
    for (const name of kept) rmSync(join(out, name));
    assert.match(again(options), /^count: 22 asks, 44 values, 22 cells\nprotections: \d+ values; 1 documents matched, 3 values of the sources, the names' 0 of 2 in clear and 0 in part in the core's text; in the core 0 places \(\d+ tables read\)/u);
    const { occurrences } = JSON.parse(records('protections.json')) as { occurrences: { documents: number; byFamily: Record<string, { masked: number; in_clear: number }> } };
    assert.deepEqual([occurrences.documents, occurrences.byFamily.PERSON, occurrences.byFamily.ORGANIZATION, occurrences.byFamily.AMOUNT],
        [1, { masked: 1, in_clear: 0, in_part: 0, undetermined: 0 }, { masked: 1, in_clear: 0, in_part: 0, undetermined: 0 }, { masked: 1, in_clear: 0, in_part: 0, undetermined: 0 }],
        'the page\'s person, organization and amount, each masked where it stands in the core\'s text');
    assert.deepEqual(kept.map(records), first, 'counted and checked again on the run\'s records, the same');
    // A run counted again without its database refuses before it writes a file; without its readings it writes the values to read alone,
    // and the command ends in failure.
    const marker = join(options.folder, 'database');
    const name = readFileSync(marker);
    for (const file of kept) rmSync(join(out, file));
    rmSync(marker);
    assert.throws(() => again(options), /no database named/u, 'its database\'s name gone');
    assert.deepEqual(kept.filter((file) => existsSync(join(out, file))), [], 'nothing written without its database');
    writeFileSync(marker, name);
    const readings = records('readings.jsonl');
    rmSync(join(out, 'readings.jsonl'));
    rmSync(join(out, 'to-read.jsonl'));
    const file = join(out, 'TEST-options.json');
    writeFileSync(file, JSON.stringify(options));
    const run = spawnSync(join(REPO, 'tools', 'prove'), ['--again', file], { encoding: 'utf8' });
    assert.deepEqual([run.status !== 0, /have no reading/u.test(run.stderr)], [true, true], run.stderr);
    assert.deepEqual([records('to-read.jsonl').split('\n').filter(Boolean).length, ...kept.map((name) => existsSync(join(out, name)))], [items.length, false, false, false],
        'the values to read, and nothing else');
    writeFileSync(join(out, 'readings.jsonl'), readings);
    assert.match(again(options), /^count: 22 asks/u);
    const answers = records('answers.jsonl');
    writeFileSync(join(out, 'answers.jsonl'), answers.split('\n').filter(Boolean).slice(1).join('\n') + '\n');
    assert.throws(() => again(options), /not whole: 1 asks missing or twice/u, 'an ask missing');
    writeFileSync(join(out, 'answers.jsonl'), `${answers}${answers.split('\n')[0]}\n`);
    assert.throws(() => again(options), /not whole: 1 asks missing or twice/u, 'an ask twice');
    writeFileSync(join(out, 'answers.jsonl'), answers);
    for (const file of ['up.log', 'provider.jsonl', 'core-received.jsonl']) {
        const held = readFileSync(join(out, file));
        writeFileSync(join(out, file), '');
        assert.throws(() => again(options), new RegExp(`${file.replace('.', '\\.')} is missing or empty`, 'u'), file);
        writeFileSync(join(out, file), held);
    }
});
