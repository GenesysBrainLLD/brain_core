// A document's plan is checked before it is followed, and the document after the run, so that no page is lost to a plan: a plan that
// reads but does not hold together -- the pages admitted not a contiguous prefix ending where the stop is, a page's memory id or key
// malformed or held by two pages, the stop's or an admitted page's not its page's in the plan, a sourceDoc that is no document's id or not
// the file's -- is refused before any page is sent, never followed into a document with a page lost and exit 0. On the real CLI and core:
// each case edits the plan a stop left, and the POSTs the core answered during the run again are counted. The plan holds a MAC under the
// machine's secret, of all else it holds (commands/memories.ts, planMac): a plan another hand edited or added to is refused by it before any
// page, one holding a member the CLI does not know under a MAC that holds is a later release's, refused as one, and the cases of the rule
// sign the edited plan again as the CLI would, so that the rule itself refuses them. What a run killed while it made a plan, or wrote its
// stop, leaves beside it is removed by the next run, a live run's kept; and a run's end forgets its own plan, or writes its stop into it,
// never a plan another run of the document made since.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs, { closeSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { planMac } from '../../apps/cli/src/commands/memories.ts';
import { heldAt, localSecret } from '../../apps/cli/src/store.ts';
import { CLIENT_PROBLEMS } from '../../packages/sdk/src/index.ts';
import { eraseDocument } from '../../services/core/src/repositories/storeErasure.ts';
import { PAGES, atMasking, documentsKept, ingestsAnswered, maskerGoneAt, problemOf, stateOf, type DocumentDone, type KeptPlan } from './testing/documents.ts';
import { personMakesWorkspace } from './testing/person.ts';
import { clientsWorld, type ClientsWorld, type GbOptions } from './testing/world.ts';

/** The plan the CLI keeps of the document `sourceDoc`, found by what it holds: its path and its JSON. */
function planOf(world: ClientsWorld, sourceDoc: string): { readonly path: string; readonly plan: KeptPlan } {
    for (const name of readdirSync(stateOf(world, 'documents')).filter((n) => n.endsWith('.json'))) {
        const path = join(stateOf(world, 'documents'), name);
        let plan: KeptPlan;
        try {
            plan = JSON.parse(readFileSync(path, 'utf8')) as KeptPlan;
        } catch {
            continue;
        }
        if (plan.sourceDoc === sourceDoc) return { path, plan };
    }
    throw new Error(`no plan kept of ${sourceDoc}`);
}

/** The POSTs of an ingest the core answered from `from` on. */
const postsFrom = (world: ClientsWorld, from: number) => world.h.answered.slice(from).filter((a) => a.method === 'POST' && a.path?.endsWith('/memories') === true).length;

type Setting = { readonly world: ClientsWorld; readonly as: GbOptions; next: number };

async function setting(t: TestContext): Promise<Setting> {
    const world = await clientsWorld(t);
    const { person } = await personMakesWorkspace(world);
    return { world, as: person, next: 0 };
}

/**
 * A new document of three pages of its own (its own plan), naming `sourceDoc` when given. The world's clock moved 30 s on first: the
 * core holds a credential to a burst of 30 sealed ingests refilled at one a second (credentialLimits.ts), and a world's documents share
 * the person's session; the CLI takes the same clock (GB_NOW).
 */
function newDocument(s: Setting, sourceDoc?: string): string {
    s.world.h.clock.advance(30_000);
    s.next += 1;
    const path = join(s.world.workdir, `doc-${s.next}.json`);
    writeFileSync(path, JSON.stringify({ ...(sourceDoc === undefined ? {} : { sourceDoc }), pages: PAGES.map((p) => `${p} (document ${s.next})`) }));
    return path;
}

/** The document stopped by a refusal after its first page: the plan it left, read. */
async function stopped(s: Setting, document: string): Promise<{ readonly path: string; readonly plan: KeptPlan }> {
    const back = maskerGoneAt(s.world, s.world.calls.mask + 2);
    const run = await s.world.gb(['--no-retry', 'memories', 'ingest', '--document', document], s.as);
    back();
    assert.equal(run.status, 7, `${run.stdout}${run.stderr}`);
    const stop = problemOf(run).document;
    assert.ok(stop !== undefined);
    assert.deepEqual([stop.page, stop.ingested.map((p) => p.number)], [2, [1]], `${run.stdout}${run.stderr}`);
    const kept = planOf(s.world, stop.sourceDoc);
    assert.ok(kept.plan.stop !== null, 'the stop kept in the plan');
    return kept;
}

/** The document's run killed while its page two is with the core: the plan it left, the one plan the run made, read. */
async function killedAtPageTwo(s: Setting, document: string): Promise<{ readonly path: string; readonly plan: KeptPlan }> {
    const before = new Set(documentsKept(s.world));
    // Its page two is with the core when it is killed: the requests of the run again are counted once that one is answered.
    const both = ingestsAnswered(s.world, 2);
    const run = s.world.start(['memories', 'ingest', '--document', document], s.as);
    const unhook = atMasking(s.world, s.world.calls.mask + 2, () => { run.child.kill('SIGKILL'); });
    assert.equal((await run.done).signal, 'SIGKILL');
    unhook();
    await both;
    const made = documentsKept(s.world).filter((name) => name.endsWith('.json') && !before.has(name));
    assert.equal(made.length, 1, `one plan made by the killed run: ${made.join(', ')}`);
    const path = join(stateOf(s.world, 'documents'), made[0]!);
    const plan = JSON.parse(readFileSync(path, 'utf8')) as KeptPlan;
    assert.equal(plan.stop, null, 'no stop written by a killed run');
    return { path, plan };
}

/** The plan as the CLI writes it at `path`, its MAC made again under the machine's secret: an edit the plan's rule is to find, not its MAC. */
function resigned(world: ClientsWorld, path: string, plan: KeptPlan): KeptPlan {
    const { mac: _, ...bare } = plan;
    return { ...bare, mac: planMac(localSecret(stateOf(world, 'local.secret'), process.platform), basename(path), bare as unknown as Parameters<typeof planMac>[2]) };
}

/**
 * The plan edited by `edit` -- signed again as the CLI would sign it unless `unsigned` --, the document ingested again: refused before any
 * page is sent, by the plan's code, the plan kept; and, when `reason` is given, for that reason.
 */
async function refusedBeforeAnyPage(s: Setting, document: string, kept: { readonly path: string; readonly plan: KeptPlan }, edit: (plan: KeptPlan) => void, reason?: string, unsigned = false): Promise<void> {
    const edited = structuredClone(kept.plan);
    edit(edited);
    const plan = unsigned ? edited : resigned(s.world, kept.path, edited);
    writeFileSync(kept.path, JSON.stringify(plan));
    const from = s.world.h.answered.length;
    const again = await s.world.gb(['--no-retry', 'memories', 'ingest', '--document', document], s.as);
    assert.equal(postsFrom(s.world, from), 0, `refused before any page is sent: ${again.stdout}${again.stderr}`);
    assert.notEqual(again.status, 0);
    assert.deepEqual([problemOf(again).code, problemOf(again).action], ['document_plan_invalid', 'none'], again.stdout);
    assert.equal(again.status, 1, 'the exit status of action none');
    assert.equal(readFileSync(kept.path, 'utf8'), JSON.stringify(plan), 'the plan left as it was, for its owner to read');
    if (reason !== undefined) assert.ok(String(problemOf(again).detail).includes(reason), `refused because ${reason}: ${problemOf(again).detail}`);
}

/** Another valid memory id of a client's form, and another key: what a plan of another document would hold. */
const OTHER_MEMORY_ID = '7fedcba9876543210fedcba987654321';
const OTHER_KEY = '00000000-0000-4000-8000-00000000beef';
/** A version's id of its grammar. */
const VERSION_ID = '0123456789abcdef0123456789abcdef';

/** The stop at page two moved to page three, page two claimed admitted under the plan's own ids and `jobId`: what no run sent. */
function claimPageTwo(plan: KeptPlan, jobId: string): void {
    const [, second, third] = plan.pages;
    plan.stop!.ingested.push({ number: 2, memoryId: second!.memoryId, idempotencyKey: second!.idempotencyKey, jobId, repeated: false, attempts: 1 });
    Object.assign(plan.stop!, { page: 3, memoryId: third!.memoryId, idempotencyKey: third!.idempotencyKey });
}

test('five plans: the untouched plan resumes; truncated, short of a page, another sourceDoc in the plan and its stop, and the stop moved past page two are refused before any page', async (t) => {
    const s = await setting(t);
    await t.test('the control: the plan as the stop left it resumes, the two pages left sent, the document whole', async () => {
        const document = newDocument(s);
        await stopped(s, document);
        const from = s.world.h.answered.length;
        const again = await s.world.gb(['--no-retry', 'memories', 'ingest', '--document', document], s.as);
        assert.equal(again.status, 0, again.stdout + again.stderr);
        assert.deepEqual((JSON.parse(again.stdout) as DocumentDone).pages.map((p) => p.number), [1, 2, 3]);
        assert.equal(postsFrom(s.world, from), 2);
    });
    await t.test('a plan truncated: it does not read', async () => {
        const document = newDocument(s);
        const kept = await stopped(s, document);
        writeFileSync(kept.path, '{"format":');
        const from = s.world.h.answered.length;
        const again = await s.world.gb(['--no-retry', 'memories', 'ingest', '--document', document], s.as);
        assert.deepEqual([postsFrom(s.world, from), problemOf(again).code, again.status], [0, 'document_plan_invalid', 1]);
    });
    await t.test('a plan a page short', async () => {
        const document = newDocument(s);
        await refusedBeforeAnyPage(s, document, await stopped(s, document), (plan) => { plan.pages.pop(); });
    });
    await t.test('the plan\'s sourceDoc and its stop\'s both another document\'s, the file naming its own', async () => {
        const document = newDocument(s, 'pdf_0123456789abcdef');
        await refusedBeforeAnyPage(s, document, await stopped(s, document), (plan) => { plan.sourceDoc = 'pdf_fedcba9876543210'; plan.stop!.sourceDoc = plan.sourceDoc; });
    });
    await t.test('the stop moved from page two to page three, page two admitted by no run', async () => {
        const document = newDocument(s);
        await refusedBeforeAnyPage(s, document, await stopped(s, document), (plan) => {
            const third = plan.pages[2]!;
            plan.stop!.page = 3;
            plan.stop!.memoryId = third.memoryId;
            plan.stop!.idempotencyKey = third.idempotencyKey;
        });
    });
});

test('each condition of the plan broken alone is refused before any page is sent', async (t) => {
    const s = await setting(t);
    const cases: ReadonlyArray<readonly [string, (plan: KeptPlan) => void]> = [
        ['the stop at page two with page one not admitted: the pages admitted end before the stop', (plan) => { plan.stop!.ingested = []; }],
        ['page one admitted twice', (plan) => { plan.stop!.ingested.push({ ...plan.stop!.ingested[0]! }); }],
        ['the stop\'s memory id not its page\'s in the plan', (plan) => { plan.stop!.memoryId = OTHER_MEMORY_ID; }],
        ['the stop\'s key not its page\'s in the plan', (plan) => { plan.stop!.idempotencyKey = OTHER_KEY; }],
        ['an admitted page\'s memory id not its page\'s in the plan', (plan) => { plan.stop!.ingested[0]!.memoryId = OTHER_MEMORY_ID; }],
        ['an admitted page\'s key not its page\'s in the plan', (plan) => { plan.stop!.ingested[0]!.idempotencyKey = OTHER_KEY; }],
        ['an admitted page\'s job id malformed', (plan) => { plan.stop!.ingested[0]!.jobId = 'job_not-a-job'; }],
        ['a page\'s memory id of the core\'s reserved form', (plan) => { plan.pages[2]!.memoryId = `8${plan.pages[2]!.memoryId.slice(1)}`; }],
        ['an admitted page\'s memory id malformed in the plan and in the stop alike', (plan) => {
            const bad = 'not-a-memory-id';
            plan.pages[0]!.memoryId = bad;
            plan.stop!.ingested[0]!.memoryId = bad;
        }],
        ['a page\'s key outside the envelope\'s grammar', (plan) => { plan.pages[2]!.idempotencyKey = 'short'; }],
        ['two pages holding one memory id', (plan) => { plan.pages[2]!.memoryId = plan.pages[0]!.memoryId; }],
        ['two pages holding one key', (plan) => { plan.pages[2]!.idempotencyKey = plan.pages[0]!.idempotencyKey; }],
        ['the stop\'s sourceDoc not the plan\'s', (plan) => { plan.stop!.sourceDoc = 'pdf_fedcba9876543210'; }],
        ['the plan\'s sourceDoc, and its stop\'s, no document\'s id', (plan) => { plan.sourceDoc = 'pdf_not-a-document'; plan.stop!.sourceDoc = plan.sourceDoc; }],
        ['the stop naming a version, its list every page: the CLI sends a document\'s pages alone', (plan) => { plan.stop!.version = { id: VERSION_ID, pages: '1-3' }; }],
        ['the stop closing a version', (plan) => { plan.stop!.closes = VERSION_ID; }],
        ['the stop moved to page three, page two claimed admitted under page one\'s job', (plan) => { claimPageTwo(plan, plan.stop!.ingested[0]!.jobId); }],
    ];
    for (const [name, edit] of cases) {
        await t.test(name, async () => {
            const document = newDocument(s);
            await refusedBeforeAnyPage(s, document, await stopped(s, document), edit);
        });
    }
    await t.test('a plan a killed run left, no stop in it, whose sourceDoc is not the one the file names', async () => {
        const document = newDocument(s, 'pdf_00112233445566aa');
        const kept = await killedAtPageTwo(s, document);
        assert.equal(kept.plan.sourceDoc, 'pdf_00112233445566aa');
        await refusedBeforeAnyPage(s, document, kept, (plan) => { plan.sourceDoc = 'pdf_fedcba9876543210'; }, 'and the file\'s pdf_00112233445566aa');
    });
    // With no stop to hold a document's id and no file naming one, the plan's own sourceDoc is the only one the run would send under.
    await t.test('a plan a killed run left, no stop in it, whose sourceDoc is no document\'s id, the file naming none', async () => {
        const document = newDocument(s);
        await refusedBeforeAnyPage(s, document, await killedAtPageTwo(s, document), (plan) => { plan.sourceDoc = 'pdf_not-a-document'; }, 'its sourceDoc is no document\'s id');
    });
});

// Each edit below, followed, would lose a page with exit 0: the stop's version gone or listing the pages left -- the core retired page
// one --, its closes set, page two claimed admitted -- never sent, under a job of page one's or of none. Not signed again: the plan
// another hand wrote, refused by its MAC before anything is sent, whatever the rule would make of it.
test('a plan another hand edited is refused by its MAC before any page: the stop\'s version gone or of the pages left, its closes set, page two claimed admitted', async (t) => {
    const s = await setting(t);
    const cases: ReadonlyArray<readonly [string, (plan: KeptPlan) => void]> = [
        ['the stop\'s version member removed', (plan) => { delete (plan.stop as { version?: unknown }).version; }],
        ['the stop\'s version a version of the pages left, 2-3', (plan) => { plan.stop!.version = { id: VERSION_ID, pages: '2-3' }; }],
        ['the stop\'s closes set to a version\'s id', (plan) => { plan.stop!.closes = VERSION_ID; }],
        ['the stop moved to page three, page two claimed admitted under page one\'s job', (plan) => { claimPageTwo(plan, plan.stop!.ingested[0]!.jobId); }],
        ['the stop moved to page three, page two claimed admitted under a job no page holds', (plan) => { claimPageTwo(plan, `job_${'0123456789abcdef'.repeat(2)}`); }],
    ];
    for (const [name, edit] of cases) {
        await t.test(name, async () => {
            const document = newDocument(s);
            await refusedBeforeAnyPage(s, document, await stopped(s, document), edit, 'written or edited otherwise', true);
        });
    }
});

// @lesson -- red with a plan's MAC over the members this CLI knows alone (commands/memories.ts, planMac), so that one another hand put beside them was
// followed as though it were not there; or with a later release's plan, its MAC over a member more, followed so, or refused by the SDK as a line to
// give again where the member stands inside a page or the stop (holdsMore).
test('@lesson a plan holding a member the CLI does not know is refused before any page: put there by another hand, by its MAC; under a MAC that holds, as a later release\'s CLI writes one, by its own words, its step to bring the CLI to that release', async (t) => {
    const s = await setting(t);
    await t.test('another hand\'s', async () => {
        const document = newDocument(s);
        await refusedBeforeAnyPage(s, document, await stopped(s, document), (plan) => { Object.assign(plan, { zone: 'TEST-zone' }); }, 'written or edited otherwise', true);
    });
    const document = newDocument(s);
    const kept = await stopped(s, document);
    for (const [where, at] of [['beside its own', (plan: KeptPlan) => plan], ['in a page', (plan: KeptPlan) => plan.pages[2]!], ['in its stop', (plan: KeptPlan) => plan.stop!],
        ['in a page its stop admitted', (plan: KeptPlan) => plan.stop!.ingested[0]!]] as const) {
        await t.test(`a later release's, ${where}`, async () => {
            await refusedBeforeAnyPage(s, document, kept, (plan) => { Object.assign(at(plan), { zone: 'TEST-zone' }); }, 'a later release\'s CLI wrote it');
        });
    }
    const again = await s.world.gb(['--no-retry', 'memories', 'ingest', '--document', document], s.as);
    assert.ok(again.stderr.includes('gb: next step: Bring the CLI to the release that wrote the plan it names, or remove that plan to send the document as a new one.'), again.stderr);
    // The control: the plan as this CLI wrote it resumes the document.
    writeFileSync(kept.path, JSON.stringify(kept.plan));
    const resumed = await s.world.gb(['--no-retry', 'memories', 'ingest', '--document', document], s.as);
    assert.equal(resumed.status, 0, resumed.stdout + resumed.stderr);
});

// @lesson -- red with the MAC of a plan's own members made otherwise (commands/memories.ts, planMac): the CLI of 1.0.0 wrote these two, and a document it
// left half sent is refused by a CLI that reads another MAC of it.
test('@lesson the MAC of a plan of today\'s members is the one the CLI of 1.0.0 writes: of a plan no run stopped, and of one stopped at page two that asks a publication and declares its writing', () => {
    const page = (n: number) => ({ number: n, memoryId: `0${String(n).repeat(31)}`, idempotencyKey: `00000000-0000-4000-8000-00000000000${n}` });
    const plan = { format: 'gb-document-plan/1', sourceDoc: 'pdf_0123456789abcdef', pages: [page(1), page(2)], stop: null };
    const { number: _number, ...second } = page(2);
    const stop = { sourceDoc: plan.sourceDoc, version: null, closes: null, page: 2, ...second, attempts: 1, ingested: [{ ...page(1), jobId: `job_${'0123456789abcdef'.repeat(2)}`, repeated: false, attempts: 1 }] };
    const macOf = (of: object) => planMac(Buffer.alloc(32, 7), `${'0123456789abcdef'.repeat(4)}.json`, of as Parameters<typeof planMac>[2]);
    assert.equal(macOf(plan), 'ec28a24acf27a537cb119794651b1c5c073546ce5b2f37a217f648dee55efd60');
    assert.equal(macOf({ ...plan, stop, publishToSpace: true, speaker: 'person', source: 'document' }), '09b8147e8b3e10324374293f2d3f713aed6723e12065b22ed54def614acdc4dd');
});

// The plan's name is under its MAC: another document's plan of as many pages, copied whole to this document's name -- a plan the CLI
// wrote, its MAC good for its own name --, followed, would take this document's pages for the other's under its sourceDoc and write its
// page one nowhere, exit 0.
test('another document\'s plan put at a document\'s name is refused by the MAC before any page, as an edit is', async (t) => {
    const s = await setting(t);
    const first = newDocument(s);
    const theirs = await stopped(s, first);
    const second = newDocument(s);
    const own = await stopped(s, second);
    const control = readFileSync(own.path, 'utf8');
    assert.notEqual(theirs.path, own.path, 'the control: two documents, two plans');
    writeFileSync(own.path, readFileSync(theirs.path));
    const from = s.world.h.answered.length;
    const again = await s.world.gb(['--no-retry', 'memories', 'ingest', '--document', second], s.as);
    assert.equal(postsFrom(s.world, from), 0, `refused before any page is sent: ${again.stdout}${again.stderr}`);
    assert.deepEqual([problemOf(again).code, problemOf(again).action, again.status], ['document_plan_invalid', 'none', 1], again.stdout);
    assert.ok(String(problemOf(again).detail).includes('written or edited otherwise'), String(problemOf(again).detail));
    // The control: the document's own plan put back resumes it.
    writeFileSync(own.path, control);
    const resumed = await s.world.gb(['--no-retry', 'memories', 'ingest', '--document', second], s.as);
    assert.equal(resumed.status, 0, resumed.stdout + resumed.stderr);
});

test('a run killed while it makes a document\'s plan leaves its file of the moment, which the next run removes; a live run\'s is kept, no timer', async (t) => {
    const s = await setting(t);
    const document = newDocument(s);
    // The barrier: the run holds at the plan's link, after its file of the moment is written whole, and says so on its stderr.
    const preload = join(s.world.home, 'barrier.mjs');
    writeFileSync(preload, [
        "import fs from 'node:fs';",
        "import { syncBuiltinESMExports } from 'node:module';",
        'const link = fs.linkSync;',
        'fs.linkSync = function (from, to, ...rest) {',
        "    if (String(to).includes('/genesysbrain/documents/') && String(to).endsWith('.json')) { fs.writeSync(2, 'TEST-BARRIER held\\n'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); }",
        '    return link.call(this, from, to, ...rest);',
        '};',
        'syncBuiltinESMExports();',
        '',
    ].join('\n'), { mode: 0o600 });
    const held = () => s.world.start(['memories', 'ingest', '--document', document], { env: { ...(s.as.env ?? {}), NODE_OPTIONS: `--import=${preload}` } });
    const leftoversOf = (pid: number | undefined) => documentsKept(s.world).filter((name) => name.includes(`.json.${String(pid)}.`) && name.endsWith('.next'));
    const killed = held();
    await killed.stderrMatching(/TEST-BARRIER held/);
    killed.child.kill('SIGKILL');
    assert.equal((await killed.done).signal, 'SIGKILL');
    assert.equal(leftoversOf(killed.child.pid).length, 1, 'the control: the killed run left its file');
    const live = held();
    await live.stderrMatching(/TEST-BARRIER held/);
    assert.equal(leftoversOf(live.child.pid).length, 1, 'a live run\'s file, held at its link');
    const next = await s.world.gb(['memories', 'ingest', '--document', document], s.as);
    assert.equal(next.status, 0, next.stdout + next.stderr);
    assert.deepEqual(leftoversOf(killed.child.pid), [], 'the dead run\'s file removed');
    assert.equal(leftoversOf(live.child.pid).length, 1, 'the live run\'s file kept');
    live.child.kill('SIGKILL');
    await live.done;
});

// The stop is written into the plan by writeStateFile, a file of the moment renamed over it: a run killed at that rename leaves it, and the
// next run of the document removes it, its pid no live process, named as removeLeftovers reads it.
test('a run killed while it writes its stop into the plan leaves its file of the moment, which the next run of the document removes', async (t) => {
    const s = await setting(t);
    const document = newDocument(s);
    const preload = join(s.world.home, 'barrier-stop.mjs');
    writeFileSync(preload, [
        "import fs from 'node:fs';",
        "import { syncBuiltinESMExports } from 'node:module';",
        'const rename = fs.renameSync;',
        'fs.renameSync = function (from, to, ...rest) {',
        "    if (String(to).includes('/genesysbrain/documents/') && String(to).endsWith('.json')) { fs.writeSync(2, 'TEST-BARRIER stop held\\n'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0); }",
        '    return rename.call(this, from, to, ...rest);',
        '};',
        'syncBuiltinESMExports();',
        '',
    ].join('\n'), { mode: 0o600 });
    const back = maskerGoneAt(s.world, s.world.calls.mask + 2);
    const held = s.world.start(['--no-retry', 'memories', 'ingest', '--document', document], { env: { ...(s.as.env ?? {}), NODE_OPTIONS: `--import=${preload}` } });
    await held.stderrMatching(/TEST-BARRIER stop held/);
    back();
    held.child.kill('SIGKILL');
    assert.equal((await held.done).signal, 'SIGKILL');
    const left = () => documentsKept(s.world).filter((name) => name.includes(`.json.${String(held.child.pid)}.`) && name.endsWith('.next'));
    assert.equal(left().length, 1, 'the control: the killed run left the stop\'s file of the moment');
    const next = await s.world.gb(['--no-retry', 'memories', 'ingest', '--document', document], s.as);
    assert.equal(next.status, 0, next.stdout + next.stderr);
    assert.deepEqual(left(), [], 'the file the kill left, removed by the next run');
    assert.deepEqual(documentsKept(s.world).filter((name) => name.endsWith('.json')), [], 'the control: the plan forgotten, the document whole');
});

// @lesson -- red with a stop its plan cannot take, and a plan that cannot be removed once its document is whole, answered as
// internal in the place of the page's refusal and of the document's success (apps/cli/src/commands/memories.ts): a write of the CLI's own
// takes the outcome a program reads, and the run again is told nothing of what its plan holds.
test('@lesson a stop its plan cannot take is said beside the page\'s refusal, and a plan that cannot be removed once its document is whole beside its success, each by its place and the system\'s code, its step on a line of its own after it; a run again resumes the plan as it stands, no page written twice', async (t) => {
    const s = await setting(t);
    const document = newDocument(s);
    // The system refusing the plans' writes, as a full disk does: a file of the moment's write in their folder, and a plan's removal.
    const preload = join(s.world.home, 'refusing-plans.mjs');
    writeFileSync(preload, [
        "import fs from 'node:fs';",
        "import { syncBuiltinESMExports } from 'node:module';",
        "const failing = (call) => Object.assign(new Error(`ENOSPC: TEST, ${call}`), { code: 'ENOSPC', syscall: call });",
        "const inPlans = (path, end) => typeof path === 'string' && path.includes('/genesysbrain/documents/') && path.endsWith(end);",
        'const write = fs.writeFileSync;',
        "fs.writeFileSync = function (path, ...rest) { if (inPlans(path, '.next')) throw failing('open'); return write.call(this, path, ...rest); };",
        'const remove = fs.rmSync;',
        "fs.rmSync = function (path, ...rest) { if (inPlans(path, '.json')) throw failing('unlink'); return remove.call(this, path, ...rest); };",
        'syncBuiltinESMExports();',
        '',
    ].join('\n'), { mode: 0o600 });
    const refusing = { env: { ...(s.as.env ?? {}), NODE_OPTIONS: `--import=${preload}` } };
    const plans = () => documentsKept(s.world).filter((name) => name.endsWith('.json'));
    const said = (stderr: string, head: string) => new RegExp(`^gb: ${head}, file_unwritable: the document's plan, documents/[0-9a-f]{64}\\.json in the CLI's state folder could not be written: ENOSPC: `, 'm').test(stderr);
    // The write's step on a line of its own after the line that quotes its refusal, once: what makes the folder writable.
    const step = `gb: next step: ${CLIENT_PROBLEMS.file_unwritable!.nextStep}`;
    const stepped = (stderr: string, head: string) => {
        const lines = stderr.split('\n');
        return lines[lines.findIndex((line) => line.startsWith(`gb: ${head}, file_unwritable: `)) + 1] === step && lines.filter((line) => line === step).length === 1;
    };
    const back = maskerGoneAt(s.world, s.world.calls.mask + 2);
    const refused = await s.world.gb(['--no-retry', 'memories', 'ingest', '--document', document], refusing);
    back();
    assert.equal(refused.status, 7, `the page's refusal, its exit status: ${refused.stdout}${refused.stderr}`);
    assert.deepEqual([problemOf(refused).document?.page, problemOf(refused).document?.ingested.map((p) => p.number)], [2, [1]], 'the page refused, the stop in its refusal');
    assert.ok(said(refused.stderr, 'the document\'s stop is not in its plan'), `the stop not kept, said: ${refused.stderr}`);
    assert.ok(stepped(refused.stderr, 'the document\'s stop is not in its plan'), `the write's step after it, once: ${refused.stderr}`);
    assert.equal(plans().length, 1, 'the plan made, kept');
    const from = s.world.h.answered.length;
    const whole = await s.world.gb(['--no-retry', 'memories', 'ingest', '--document', document], refusing);
    assert.equal(whole.status, 0, `the document whole, its exit status: ${whole.stdout}${whole.stderr}`);
    assert.ok(said(whole.stderr, 'the document\'s plan stays'), `the plan not removed, said: ${whole.stderr}`);
    assert.ok(stepped(whole.stderr, 'the document\'s plan stays'), `the write's step after it, once: ${whole.stderr}`);
    assert.equal(postsFrom(s.world, from), 3, 'the run again resumed the plan as it stood, its first page sent again under its own keys');
    assert.equal((JSON.parse(whole.stdout) as DocumentDone).pages.filter((page) => page.repeated).length, 1, 'the page the first run admitted answered as it was');
    assert.equal(plans().length, 1, 'the plan stays');
});

// @lesson -- red with a document's plan kept where a page of it is refused for its document's deletion (apps/cli/src/commands/memories.ts):
// a run again sends the pages from the refused one on under the deleted document's plan, the document made anew of its last pages alone.
test('a document deleted while its run sends it stops the run at the page in flight, document_deleted, its plan forgotten; a run again sends it whole', async (t) => {
    const world = await clientsWorld(t, { holdingText: 'mem_row AS (' });
    const { person } = await personMakesWorkspace(world);
    const s: Setting = { world, as: person, next: 0 };
    const document = newDocument(s);
    const before = new Set(documentsKept(world));
    // Page two's reception held at the database's relay, its door's ticket taken: the document of page one deleted meanwhile.
    const unhook = atMasking(world, world.calls.mask + 2, () => world.h.relay!.hold(true));
    const held = world.h.relay!.nextHeld();
    const run = world.start(['--no-retry', 'memories', 'ingest', '--document', document], person);
    await held;
    unhook();
    const [made] = await world.h.scratch.sql<Array<{ id: string; projectId: string }>>`SELECT document_id AS id, project_id AS "projectId" FROM core.documents`;
    assert.ok(made !== undefined, 'the control: page one\'s document');
    assert.deepEqual(await eraseDocument(world.h.database.db, { projectId: made.projectId, documentId: made.id }), { erased: true });
    world.h.relay!.hold(false);
    world.h.relay!.release();
    const ended = await run.done;
    assert.deepEqual([problemOf(ended).code, problemOf(ended).document?.page], ['document_deleted', 2], `${ended.stdout}${ended.stderr}`);
    assert.deepEqual(documentsKept(world).filter((name) => !before.has(name)), [], 'its plan forgotten');
    const from = world.h.answered.length;
    const again = await world.gb(['--no-retry', 'memories', 'ingest', '--document', document], person);
    assert.equal(again.status, 0, again.stdout + again.stderr);
    assert.deepEqual((JSON.parse(again.stdout) as DocumentDone).pages.map((p) => p.number), [1, 2, 3], 'sent whole, a new upload');
    assert.equal(postsFrom(world, from), 3);
});

/** The plans the CLI keeps but those named in `before`, each its path and its JSON: what the runs since left at the documents' names. */
const keptPlans = (world: ClientsWorld, before: ReadonlySet<string>): Array<{ readonly path: string; readonly plan: KeptPlan }> => documentsKept(world)
    .filter((name) => name.endsWith('.json') && !before.has(name))
    .map((name) => ({ path: stateOf(world, join('documents', name)), plan: JSON.parse(readFileSync(stateOf(world, join('documents', name)), 'utf8')) as KeptPlan }));

/** What a plan says of its document: its id and where a run of it stopped. */
const planSays = (kept: { readonly plan: KeptPlan }) => [kept.plan.sourceDoc, kept.plan.stop?.page ?? null];

// @lesson -- red with a run's end acting on the plan's name whatever plan it holds then (apps/cli/src/commands/memories.ts): of three runs
// of one document, the first to end forgot the plan the second followed, a third made a new one, and the second's end removed it, or
// wrote its own stop over it, the third's document then sent again under the keys of a plan of its own, its pages written twice.
test('@lesson three runs of one document by one writer: the second\'s end, its pages whole or its stop, leaves the plan a third made once the first forgot the one the second follows, and the third resumes it, no page sent twice; a stop where no plan is left kept for a run again, the document resumed, never sent anew', async (t) => {
    const s = await setting(t);
    // The barrier: a run held at its end, its first touch of the plan's name past its pages -- its removal, or its stop's write -- says so
    // on its stderr and waits for the suite to write the FIFO: the event is the run's own call, never a clock.
    const fifo = join(s.world.home, 'barrier-end.fifo');
    assert.equal(spawnSync('/usr/bin/mkfifo', ['-m', '600', fifo]).status, 0);
    const preload = join(s.world.home, 'barrier-end.mjs');
    writeFileSync(preload, [
        "import fs from 'node:fs';",
        "import { syncBuiltinESMExports } from 'node:module';",
        "const plan = (value) => typeof value === 'string' && value.includes('/genesysbrain/documents/') && value.endsWith('.json');",
        'let held = false;',
        "for (const name of ['lstatSync', 'rmSync', 'renameSync', 'unlinkSync']) {",
        '    const real = fs[name];',
        '    fs[name] = function (...args) {',
        "        if (!held && args.some(plan)) { held = true; fs.writeSync(2, 'TEST-BARRIER end held\\n'); fs.readFileSync(process.env.TEST_BARRIER_FIFO); }",
        '        return real.apply(this, args);',
        '    };',
        '}',
        'syncBuiltinESMExports();',
        '',
    ].join('\n'), { mode: 0o600 });
    const heldRun = async (document: string, args: readonly string[] = []) => {
        const run = s.world.start([...args, 'memories', 'ingest', '--document', document], { env: { ...(s.as.env ?? {}), NODE_OPTIONS: `--import=${preload}`, TEST_BARRIER_FIFO: fifo } });
        await run.stderrMatching(/TEST-BARRIER end held/);
        return { done: run.done, release: () => writeFileSync(fifo, 'go') };
    };
    const ended = async (document: string) => {
        const run = await s.world.gb(['memories', 'ingest', '--document', document], s.as);
        assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
        return run;
    };
    for (const end of ['its pages whole', 'its stop'] as const) {
        await t.test(`the second's end, ${end}`, async () => {
            const document = newDocument(s);
            const before = new Set(documentsKept(s.world));
            const back = end === 'its stop' ? maskerGoneAt(s.world, s.world.calls.mask + 2) : () => {};
            const second = await heldRun(document, end === 'its stop' ? ['--no-retry'] : []);
            back();
            const [followed] = keptPlans(s.world, before);
            assert.ok(followed !== undefined, 'the control: the plan the second follows');
            const first = await ended(document);
            assert.match(first.stderr, new RegExp(`resuming ${followed.plan.sourceDoc}`), 'the first follows the same plan');
            assert.deepEqual(keptPlans(s.world, before), [], 'the first to end forgot it');
            const third = await stopped(s, document);
            assert.notEqual(third.plan.sourceDoc, followed.plan.sourceDoc, 'the third: a plan of its own');
            second.release();
            assert.equal((await second.done).status, end === 'its stop' ? 7 : 0);
            assert.deepEqual(keptPlans(s.world, before).map(planSays), [[third.plan.sourceDoc, 2]], 'the third\'s plan, as its stop left it');
            const from = s.world.h.answered.length;
            const resumed = await ended(document);
            assert.match(resumed.stderr, new RegExp(`resuming ${third.plan.sourceDoc} at page 2`), resumed.stderr);
            assert.equal(postsFrom(s.world, from), 2, 'the third\'s pages left, none sent twice');
        });
    }
    await t.test('a stop where no plan is left: kept, and a run again resumes the document', async () => {
        const document = newDocument(s);
        const before = new Set(documentsKept(s.world));
        const back = maskerGoneAt(s.world, s.world.calls.mask + 2);
        const second = await heldRun(document, ['--no-retry']);
        back();
        const [followed] = keptPlans(s.world, before);
        assert.ok(followed !== undefined);
        await ended(document);
        assert.deepEqual(keptPlans(s.world, before), [], 'the first to end forgot it');
        second.release();
        assert.equal((await second.done).status, 7);
        assert.deepEqual(keptPlans(s.world, before).map(planSays), [[followed.plan.sourceDoc, 2]], 'the second\'s stop, kept where no plan was');
        const resumed = await ended(document);
        assert.match(resumed.stderr, new RegExp(`resuming ${followed.plan.sourceDoc} at page 2`), 'resumed, never sent anew');
    });
});

// @lesson -- red with a plan's name held to a file by its inode alone (apps/cli/src/store.ts, heldAt): a file of another device that
// bears the same number, as a folder mounted over the documents' would hold, taken for the run's own.
test('@lesson a name held to the file a run holds open by its device and its inode: that file, none, another file, and a file of another device bearing its number', (t) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-held-')));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const path = join(dir, 'TEST-plan.json');
    writeFileSync(path, 'TEST', { mode: 0o600 });
    const held = openSync(path, 'r');
    t.after(() => closeSync(held));
    assert.equal(heldAt(path, held), 'held');
    const real = fs.lstatSync;
    Object.assign(fs, {
        lstatSync: (at: unknown, options?: { readonly bigint?: boolean }) => {
            const stat = (real as unknown as (at: unknown, options?: unknown) => Record<string, unknown>)(at, options);
            return at !== path || options?.bigint !== true ? stat : Object.assign(Object.create(Object.getPrototypeOf(stat) as object) as object, stat, { dev: (stat.dev as bigint) + 1n });
        },
    });
    syncBuiltinESMExports();
    try {
        assert.equal(heldAt(path, held), 'another', 'the same number on another device');
    } finally {
        Object.assign(fs, { lstatSync: real });
        syncBuiltinESMExports();
    }
    renameSync(path, `${path}.aside`);
    assert.equal(heldAt(path, held), 'none');
    writeFileSync(path, 'TEST: another file', { mode: 0o600 });
    assert.equal(heldAt(path, held), 'another');
});

// @lesson -- red with a run that follows the plan its name holds when it reads it, not the one it opened and holds (apps/cli/src/commands/
// memories.ts, readPlan): a plan put at the name between the two is followed, and its end, holding the other, leaves a plan it made whole.
test('@lesson a plan put at a document\'s name between a run\'s open of it and its read: the run follows the plan it opened and holds, and at its end leaves the other, its document not whole, for its own run again', async (t) => {
    const s = await setting(t);
    const document = newDocument(s);
    const before = new Set(documentsKept(s.world));
    const opened = await stopped(s, document);
    renameSync(opened.path, `${opened.path}.aside`);
    const put = await stopped(s, document);
    assert.equal(put.path, opened.path, 'the control: two plans of one document, under one name');
    // The barrier: the run's open of the plan to read it, the other plan renamed over the name once the open is done.
    const preload = join(s.world.home, 'swap-at-open.mjs');
    writeFileSync(preload, [
        "import fs from 'node:fs';",
        "import { syncBuiltinESMExports } from 'node:module';",
        'const open = fs.openSync;',
        'let swapped = false;',
        'fs.openSync = function (path, flags, ...rest) {',
        '    const fd = open.call(this, path, flags, ...rest);',
        "    if (!swapped && typeof path === 'string' && path.includes('/genesysbrain/documents/') && path.endsWith('.json') && (flags === undefined || flags === 'r')) {",
        '        swapped = true;',
        '        fs.renameSync(process.env.TEST_SWAP_FROM, path);',
        '    }',
        '    return fd;',
        '};',
        'syncBuiltinESMExports();',
        '',
    ].join('\n'), { mode: 0o600 });
    const from = s.world.h.answered.length;
    const run = await s.world.gb(['memories', 'ingest', '--document', document], { ...s.as, env: { ...(s.as.env ?? {}), NODE_OPTIONS: `--import=${preload}`, TEST_SWAP_FROM: `${opened.path}.aside` } });
    assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
    assert.match(run.stderr, new RegExp(`resuming ${put.plan.sourceDoc} at page 2`), 'the plan it opened');
    assert.equal(postsFrom(s.world, from), 2, 'its pages left');
    assert.deepEqual(keptPlans(s.world, before).map(planSays), [[opened.plan.sourceDoc, 2]], 'the other, put at the name, left for its own run again');
});

// @lesson -- red with a run's plan forgotten at any end of it (apps/cli/src/commands/memories.ts): a failure that carries no stop of the
// document, which no run again could resume, leaves no plan, and the document is sent anew under keys of a new one, its pages twice.
test('@lesson a run that fails with no stop of its document -- the anchor\'s state unreadable, the masker\'s certificates never verified, no page sent -- leaves its plan as it was; a run again, the state read, resumes the document', async (t) => {
    const s = await setting(t);
    const document = newDocument(s);
    const kept = await stopped(s, document);
    const written = readFileSync(kept.path, 'utf8');
    const [state] = readdirSync(stateOf(s.world, '')).filter((name) => /^anchor-.+\.json$/.test(name));
    assert.ok(state !== undefined, 'the control: the anchor\'s state a run kept');
    const anchor = stateOf(s.world, state);
    const held = readFileSync(anchor, 'utf8');
    writeFileSync(anchor, 'TEST: no snapshot\n');
    const from = s.world.h.answered.length;
    const failed = await s.world.gb(['--no-retry', 'memories', 'ingest', '--document', document], s.as);
    assert.deepEqual([failed.status, problemOf(failed).code, problemOf(failed).document], [1, 'anchor_state_invalid', undefined], `${failed.stdout}${failed.stderr}`);
    assert.equal(postsFrom(s.world, from), 0, 'no page sent');
    assert.equal(documentsKept(s.world).includes(basename(kept.path)) ? readFileSync(kept.path, 'utf8') : 'none', written, 'its plan as it was, its stop with it');
    writeFileSync(anchor, held);
    const resumed = await s.world.gb(['memories', 'ingest', '--document', document], s.as);
    assert.equal(resumed.status, 0, `${resumed.stdout}${resumed.stderr}`);
    assert.match(resumed.stderr, new RegExp(`resuming ${kept.plan.sourceDoc} at page 2`));
    assert.equal(postsFrom(s.world, from), 2, 'its pages left');
});
