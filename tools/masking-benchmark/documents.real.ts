// The documents of many pages through the sealed route on the real model, run by hand, never by the CI's runner (it takes *.test.ts
// alone): the client's ingestDocument, the core's boundary, the masker's server on mTLS over the NER runtime's adapter, and the worker;
// a server as the sealed suites need (DATABASE_URL), the runtime started. GB_BENCH_SOCKET=<socket> GB_BENCH_RUNTIME='<runtime string>'
// GB_BENCH_OUT=<dir> [GB_BENCH_DOCUMENTS=<file.json>] [GB_BENCH_ONLY=<name>,...] ./tools/node --test tools/masking-benchmark/documents.real.ts
// The builder's nine, the planted control and the file's documents, each a world of its own: per document a line of <dir>/documents.jsonl
// (each page's answer and time, the identities the route handed the masker, the jobs' ends, documents.ts's reading), per page a line of
// <dir>/document-pages.jsonl (the route's masked text, the benchmark's own masking of the page under the route's root and the identities
// it knew, so a type the registry set is one on both sides, and the route's round trip on its dictionary opened with the Space's key).
// GB_BENCH_CLIENT=cli sends each document through `gb memories ingest --document` instead, under the same person's session and the
// world's endpoint, anchor, certificates and clock, so its reading compares leaf by leaf; its pages' times are the CLI's, and null here.

import { test } from 'node:test';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { decodeBase64url } from '../../packages/anchor/src/index.ts';
import { exportClientKey, generateClientKey, ingestDocument, type DocumentRequest } from '../../packages/client/src/index.ts';
import type { IngestMaskAnswer, KnownIdentity } from '../../packages/masker-wire/src/index.ts';
import { ORIGIN } from '../../services/core/src/http/testing/harness.ts';
import { openFamilyDictionary } from '../../services/masker/src/codec/gbc1.ts';
import { createNer } from '../../services/masker/src/ner/adapter.ts';
import { PROJECT, SPACE, SUBJECT, TARGET, sealedWorld, type SealedWorld } from '../sealed/testing/world.ts';
import { personOf } from '../../apps/cli/src/context.ts';
import { GB_ENTRY } from '../clients/testing/world.ts';
import { builderDocuments, plantedDocument, readDocument, routePageOf, type DocumentTruth, type PageMasking } from './documents.ts';
import { measure } from './measure.ts';
import { resolverOf } from './roundTrip.ts';

const env = (name: string): string => {
    const value = process.env[name];
    if (value === undefined || value === '') throw new Error(`${name} is not set`);
    return value;
};
const OUT = env('GB_BENCH_OUT');
mkdirSync(OUT, { recursive: true });
const ner = createNer({ endpoint: { socketPath: env('GB_BENCH_SOCKET') }, runtime: env('GB_BENCH_RUNTIME'), timeoutMs: 600_000 });
const extra = process.env.GB_BENCH_DOCUMENTS === undefined ? [] : (JSON.parse(readFileSync(process.env.GB_BENCH_DOCUMENTS, 'utf8')) as DocumentTruth[]);
const only = process.env.GB_BENCH_ONLY?.split(',') ?? null;
const DOCUMENTS = [...builderDocuments(), plantedDocument(), ...extra].filter((d) => only === null || only.includes(d.name));
const CLIENT = process.env.GB_BENCH_CLIENT ?? 'client';
if (CLIENT !== 'client' && CLIENT !== 'cli') throw new Error(`GB_BENCH_CLIENT is client or cli, not ${CLIENT}`);

type Send = { readonly ms: number | null; readonly status: number; readonly code: string | null };

/** The issuer the CLI's profile names: none is reached, the session made by the world's harness. */
const ISSUER = 'http://127.0.0.1:9';

/** A document through `gb memories ingest --document`, in a home of its own: what the route answered, each page's line of `sends`. */
async function throughCli(world: SealedWorld, doc: DocumentTruth, sends: Send[]): Promise<void> {
    const home = mkdtempSync(join(tmpdir(), 'gb-bench-cli-'));
    try {
        const key = await generateClientKey({ extractable: true });
        const session = await world.h.signIn(SUBJECT, { key });
        const credentials = join(home, 'session.env');
        // The session's file as gb auth login --out writes it, its person named (GB_PERSON) by the profile's issuer and the subject: the
        // CLI sends no document under a session's file that names none.
        const person = personOf(ISSUER, SUBJECT);
        writeFileSync(credentials, `GB_SESSION=${session.bearer}\nGB_CLIENT_KEY=${await exportClientKey(key)}\nGB_PERSON=${person}\n`, { mode: 0o600 });
        const anchor = join(home, 'anchor.json');
        writeFileSync(anchor, JSON.stringify(world.anchor.spec), { mode: 0o600 });
        const state = join(home, '.local', 'state', 'genesysbrain');
        mkdirSync(state, { recursive: true, mode: 0o700 });
        writeFileSync(join(state, 'certificates-default.json'), JSON.stringify(world.material.document), { mode: 0o600 });
        const document = join(home, 'document.json');
        writeFileSync(document, JSON.stringify({ pages: doc.pages, ...(doc.sourceDoc === undefined ? {} : { sourceDoc: doc.sourceDoc }) }));
        const env: Record<string, string> = {};
        for (const [name, value] of Object.entries(process.env)) if (value !== undefined && !name.startsWith('GB_')) env[name] = value;
        Object.assign(env, {
            HOME: home, XDG_CONFIG_HOME: join(home, '.config'), XDG_STATE_HOME: join(home, '.local', 'state'), TZ: 'UTC',
            GB_NOW: String(world.h.clock.now()), GB_CREDENTIALS: credentials,
        });
        const gb = (args: readonly string[]) => new Promise<{ status: number | null; out: string }>((resolve, reject) => {
            const child = spawn(process.execPath, [GB_ENTRY, ...args], { cwd: home, env, stdio: ['ignore', 'pipe', 'pipe'] });
            let out = '';
            child.stdout.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
            child.stderr.on('data', (chunk: Buffer) => { out += chunk.toString('utf8'); });
            child.on('error', reject);
            child.on('close', (status) => resolve({ status, out }));
        });
        const profile = await gb(['profile', 'add', 'default', '--endpoint', ORIGIN, '--environment', 'dev', '--issuer', ISSUER,
            '--client-id', 'genesysbrain-cli', '--anchor', anchor, '--connect', world.server.url]);
        if (profile.status !== 0) throw new Error(`gb profile add exited ${String(profile.status)}: ${profile.out.slice(0, 600)}`);
        const answered = world.h.answered.length;
        const ingest = await gb(['memories', 'ingest', '--document', document, '--project', PROJECT, '--space', SPACE]);
        for (const a of world.h.answered.slice(answered)) {
            if (a.method === 'POST' && a.path === TARGET) sends.push({ ms: null, status: a.status, code: typeof a.outcome?.code === 'string' ? a.outcome.code : null });
        }
        if (ingest.status !== 0) throw new Error(`gb memories ingest exited ${String(ingest.status)}: ${ingest.out.slice(0, 600)}`);
    } finally {
        rmSync(home, { recursive: true, force: true });
    }
}

for (const doc of DOCUMENTS) {
    test(`${doc.name}, ${doc.pages.length} pages, through the sealed route on the real model`, { timeout: 4 * 3_600_000 }, async (t) => {
        const world = await sealedWorld(t, { ner });
        const session = await world.signIn();
        const answers: IngestMaskAnswer[] = [];
        const knownGiven: number[] = [];
        // The identities the route handed the masker for each page answered, those its claim wrote for the earlier pages: the benchmark's
        // own masking of the page below knows them too.
        const knownOf: Array<readonly KnownIdentity[]> = [];
        let asked: readonly KnownIdentity[] = [];
        world.hooks.beforeMask = (request) => { knownGiven.push(request.knownIdentities.length); asked = request.knownIdentities; return request; };
        world.hooks.onMasked = async (answer) => { answers.push(answer); knownOf.push(asked); };
        const sends: Send[] = [];
        const transport = async (request: DocumentRequest) => {
            const t0 = performance.now();
            const response = await fetch(`${world.server.url}${request.target}`, { method: request.method, headers: request.headers, body: request.body });
            const text = await response.text();
            const body = text === '' ? {} : JSON.parse(text) as { code?: string };
            sends.push({ ms: Math.round(performance.now() - t0), status: response.status, code: body.code ?? null });
            return { status: response.status, headers: response.headers, body };
        };
        const t0 = performance.now();
        let stopped: unknown = null;
        try {
            if (CLIENT === 'cli') {
                await throughCli(world, doc, sends);
            } else {
                await ingestDocument({
                    origin: ORIGIN, projectId: PROJECT, spaceId: SPACE, bearer: session.bearer, clientKey: session.key, ingressKey: world.ingress,
                    sourceDoc: doc.sourceDoc, pages: doc.pages, send: transport, wait: async (ms) => { world.h.clock.advance(ms); }, now: world.h.clock.now,
                });
            }
        } catch (error) {
            stopped = { name: (error as Error).name, message: String((error as Error).message).slice(0, 300) };
        }
        const documentMs = Math.round(performance.now() - t0);
        const worker = await world.worker(t);
        await worker.ended(answers.length);
        const states: Record<string, number> = {};
        for (const e of worker.endings) states[e.state] = (states[e.state] ?? 0) + 1;
        // The route's answers, read back with the Space's key as a client holding it would: each page's masked text decoded.
        const key = world.masker.custody.openEpochKey(PROJECT, SPACE, world.epochWrap(), 'decrypt');
        // The benchmark's own masking of each page keys its identities under the route's own root and knows what the route knew of the
        // earlier pages: with neither, a name the registry typed a person on the route is read an organization on the page alone, and the
        // two maskings do not align.
        const rootKeys = world.rootKeys();
        const maskings: PageMasking[] = [];
        for (const [k, answer] of answers.entries()) {
            const text = doc.pages[k]!;
            const m = await measure(text, ner, { id: `${doc.name}/p${k + 1}`, keys: rootKeys, knownTypes: new Map((knownOf[k] ?? []).map((i) => [i.id, i.type])) });
            const dictionary = openFamilyDictionary(key, { workspace: PROJECT, space: SPACE, family: answer.request.memoryId, namespace: answer.namespace }, answer.dictionary.map((p) => decodeBase64url(p) as Uint8Array));
            // The route's own round trip and the values its page's line keeps for the reading (documents.ts, routePageOf).
            const { page, trip } = routePageOf(text, answer.masked, resolverOf(dictionary, answer.namespace), m);
            const routeRoundTrip = { ...trip, pieces: answer.dictionary.length };
            maskings.push(page);
            appendFileSync(join(OUT, 'document-pages.jsonl'), `${JSON.stringify({
                document: doc.name, page: k + 1, refused: m.refused, route: answer.masked, masked: m.result?.masked ?? null,
                spans: m.spans.map((s) => [s.start, s.end, s.type, s.tag, s.source]), model: m.model.map((s) => [s.start, s.end, s.type, s.score, s.category]),
                routeRoundTrip, routeValues: page.routeValues, routePastCap: page.routePastCap, routeDictionary: answer.dictionary, namespace: answer.namespace, memoryId: answer.request.memoryId,
                sendMs: sends[k]?.ms ?? null,
            })}\n`);
        }
        for (const part of Object.values(rootKeys)) part.fill(0);
        const reading = readDocument(doc, maskings);
        const ms = sends.map((s) => s.ms).filter((m): m is number => m !== null).sort((a, b) => a - b);
        const statuses: Record<string, number> = {};
        for (const s of sends) statuses[`${s.status}${s.code === null ? '' : ` ${s.code}`}`] = (statuses[`${s.status}${s.code === null ? '' : ` ${s.code}`}`] ?? 0) + 1;
        appendFileSync(join(OUT, 'documents.jsonl'), `${JSON.stringify({
            document: doc.name, pages: doc.pages.length, units: doc.pages.reduce((n, p) => n + p.length, 0), accepted: answers.length, stopped, statuses,
            knownGiven, states, documentMs, pageMs: { min: ms[0] ?? null, median: ms[ms.length >> 1] ?? null, max: ms.at(-1) ?? null, all: sends.map((s) => s.ms) },
            sentinel: { inPrompts: worker.prompts.some((p) => p.includes(doc.sentinel)), inRoute: answers.some((a) => a.masked.includes(doc.sentinel)) },
            reading,
        })}\n`);
        await worker.close();
    });
}
