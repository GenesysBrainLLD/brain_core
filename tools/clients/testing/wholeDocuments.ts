// A document sent whole through `gb memories ingest --document --whole`, as its suites send, stop and read one on the real core (tools/clients/wholeDocuments.test.ts,
// openVersions.test.ts): a file of pages; the plan that the CLI keeps, read, and written again under the CLI's own MAC; the versions and stages of the core's own tables,
// and what a reader sees; and what a stopped run says of the pages that went.

import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { planMac } from '../../../apps/cli/src/commands/memories.ts';
import { localSecret } from '../../../apps/cli/src/store.ts';
import type { DocumentVersion } from '../../../packages/client/src/index.ts';
import { documentsKept, passagesOf, stateOf, type DocumentDone, type KeptPlan } from './documents.ts';
import { personMakesWorkspace } from './person.ts';
import { clientsWorld, type CliRun, type ClientsWorld, type GbOptions } from './world.ts';

/** The document that a suite's files name, where they name one; and the line that sends a file of pages, with no retry. */
export const DOCUMENT = 'pdf_0123456789abcdef';
export const LINE = ['--no-retry', 'memories', 'ingest', '--document'] as const;

/** What the CLI prints of a document sent whole: its version beside what it prints of any. */
export type WholeDone = DocumentDone & { readonly version: DocumentVersion | null };

/** A world and the person who made its project, and how many files the suite has written there. */
export type Setting = { readonly world: ClientsWorld; readonly as: GbOptions; readonly projectId: string; readonly spaceId: string; next: number };

export async function setting(t: TestContext): Promise<Setting> {
    const world = await clientsWorld(t);
    const { person, projectId, spaceId } = await personMakesWorkspace(world);
    return { world, as: person, projectId, spaceId, next: 0 };
}

/** A file of `pages`, under `sourceDoc` where it names one; the world's clock moved on, a burst's sealed ingests refilled with it. */
export function fileOf(s: Pick<Setting, 'world' | 'next'>, pages: readonly string[], sourceDoc?: string): string {
    s.world.h.clock.advance(30_000);
    s.next += 1;
    const path = join(s.world.workdir, `doc-${s.next}.json`);
    writeFileSync(path, JSON.stringify({ ...(sourceDoc === undefined ? {} : { sourceDoc }), pages }));
    return path;
}

/** The one plan the CLI keeps, its path and its JSON. */
export function planKept(world: ClientsWorld): { readonly path: string; readonly plan: KeptPlan } {
    const names = documentsKept(world).filter((name) => name.endsWith('.json'));
    assert.equal(names.length, 1, `one plan kept: ${names.join(', ')}`);
    const path = stateOf(world, join('documents', names[0]!));
    return { path, plan: JSON.parse(readFileSync(path, 'utf8')) as KeptPlan };
}

/** The plan kept at `path` written again as `edit` leaves it, its MAC the CLI's own over what it then holds. */
export function planWritten(world: ClientsWorld, { path, plan }: ReturnType<typeof planKept>, edit: (plan: KeptPlan) => void): KeptPlan {
    const { mac: _, ...bare } = structuredClone(plan);
    edit(bare as KeptPlan);
    const secret = localSecret(stateOf(world, 'local.secret'), process.platform);
    const written = { ...bare, mac: planMac(secret, basename(path), bare as unknown as Parameters<typeof planMac>[2]) } as KeptPlan;
    writeFileSync(path, JSON.stringify(written));
    return written;
}

/** The versions the core received of the project's documents, in their order: the id of one sent whole, none of a page sent alone. */
export const received = async (world: ClientsWorld, projectId: string): Promise<Array<string | null>> => (await world.h.scratch.sql<Array<{ id: string | null }>>`
    SELECT version_id AS id FROM core.document_receipts WHERE project_id = ${projectId} ORDER BY document_id, version`).map(({ id }) => id);

/** What a reader sees of the document: its version, and the pages that hold a passage in it. */
export async function read(world: ClientsWorld, projectId: string, sourceDoc = DOCUMENT): Promise<{ readonly version: number; readonly pages: readonly number[] }> {
    const rows = (await passagesOf(world, projectId)).filter((row) => row.source_doc === sourceDoc);
    assert.equal(new Set(rows.map((row) => row.version)).size, 1, `one version read: ${JSON.stringify(rows)}`);
    return { version: rows[0]!.version, pages: rows.map((row) => row.page) };
}

/** The stages of the project's documents, each its version's and its number, in their order: what the worker was asked to run. */
export const stagesOf = async (world: ClientsWorld, projectId: string): Promise<Array<readonly [number, number]>> => (await world.h.scratch.sql<Array<{ version: number; stage: number }>>`
    SELECT document_version AS version, stage FROM core.ingest_jobs WHERE project_id = ${projectId} AND kind = 'stage' ORDER BY 1, 2`).map(({ version, stage }) => [version, stage]);

/** The requests of an ingest the core answered from `from` on. */
export const postsFrom = (world: ClientsWorld, from: number) => world.h.answered.slice(from).filter((a) => a.method === 'POST' && a.path?.endsWith('/memories') === true).length;

/** The pages that a run printed, by their numbers. */
export const numbers = (run: CliRun) => (JSON.parse(run.stdout) as WholeDone).pages.map((page) => page.number);

/** What a run stopped with `confirmed` of its `pages` pages known to be with the core says of them, as a line of its stderr; without `sourceDoc` where the file names its document. */
export const pagesConfirmed = (confirmed: number, pages: number, sourceDoc?: string): string => `gb: pages confirmed: ${confirmed} of ${pages}. Run this line again within a week to complete the document. `
    + `A corrected file, sent the same way, takes its place${sourceDoc === undefined ? '' : ` if it holds "sourceDoc": "${sourceDoc}"; else its pages are a new document's`}`;
/** What a run printed on its stderr, a line each. */
export const linesOf = (run: CliRun): readonly string[] => run.stderr.split('\n');
