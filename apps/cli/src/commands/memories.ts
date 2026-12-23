// What an agent writes, and how it knows it was written. `gb memories ingest` seals a memory for the masker once the anchor verified the
// masker's certificates, and sends it with the data plane's credential; a document's pages go one sealed request each, through the client's
// own flow (packages/client/src/document.ts). `--wait` and `gb jobs get --wait` follow the job to its end as the core's Retry-After says,
// each state a line in NDJSON. A DOCUMENT IS SENT BY ITS PLAN: before its first page the CLI mints the document's id, each page's memory id
// and key, never derived from the content, and keeps them with the publication and the declaration asked at 0600 under a MAC of the
// machine's secret, so that every run -- after a refusal, a signal or a kill -- sends each page as the first sent it and the core answers
// it as the same request; a plan that does not hold together, or that another hand edited, is refused before any page, and a run forgets
// its own plan alone once the document is whole or deleted while sent, never one another run made since. A plan is ONE WRITER'S, a session's
// person or a key's app as the credential names it (GB_PERSON, GB_APP), which a resumption's line names; under another key of the same app a
// page is another writer's, 409 memory_id_taken, nothing written twice (tools/clients/documentPlans.test.ts, documentKeys.test.ts, documentWriters.test.ts).

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { closeSync, linkSync, mkdirSync, openSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { inClientForm, newDocumentId, newMemoryId } from '../../../../packages/client/src/index.ts';
import { PDF_DOCUMENT_ID, SOURCES, SPEAKERS, selectorParts, type Source, type Speaker } from '../../../../packages/masker-wire/src/index.ts';
import { ADMITTED_MEMBERS, STOP_MEMBERS } from '../../../../packages/sdk/src/client.ts';
import { GenesysBrainError, fieldsRefused, refusedHere, resumptionProblem, type DocumentStop, type GenesysBrain, type Job, type JobAccepted } from '../../../../packages/sdk/src/index.ts';
import { sortedJson, type Json } from '../../../../packages/surface/src/jsonSchema.ts';
import { kebab, usage } from '../args.ts';
import { fileBytes, fileText, inputsOf, writerOf, type CommandLine, type CommandRun, type Context, type Handler } from '../context.ts';
import { EXIT, TO_ITS_RELEASE, failureSaid, jsonText, printDiagnostic, printResult, printStepOf, whole } from '../output.ts';
import { heldAt, localSecret, removeLeftovers, writeStateFile } from '../store.ts';
import { codeOf, inState, pastMark, readTextIfThere, unwritable, written } from '../text.ts';

/** The states a job ends in, and those it is followed from, as this release knows them. */
const FINISHED = new Set(['succeeded', 'refused', 'failed', 'abandoned']);
const FOLLOWED = new Set(['queued', 'running']);

/** How long the wait between two reads of a job's state is when the core sends no Retry-After, in milliseconds. */
const DEFAULT_WAIT_MS = 2_000;

/**
 * A job followed to its end: each state it is seen in, one a line in NDJSON; the job at its end. A state this release does not know, a later
 * one's, is waited on only while the core asks for another read, its Retry-After: without one it is the job's end, and said so.
 */
export async function followJob(ctx: Context, client: GenesysBrain, projectId: string, jobId: string, fields: string | undefined): Promise<Job> {
    let last: string | null = null;
    for (;;) {
        let wait = DEFAULT_WAIT_MS;
        let asked = false;
        const job = await client.getJob({ projectId, jobId, ...(fields === undefined ? {} : { fields }) }, {
            signal: ctx.io.signal,
            answered: (_status, headers) => {
                asked = headers.has('retry-after');
                const after = Number(headers.get('retry-after'));
                if (Number.isInteger(after) && after > 0) wait = after * 1000;
            },
        });
        if (ctx.format === 'ndjson' && job.state !== last) ctx.io.streams.out(`${jsonText(job)}\n`);
        last = job.state;
        if (FINISHED.has(job.state)) return job;
        if (!FOLLOWED.has(job.state) && !asked) {
            const say = printDiagnostic(ctx.io.streams);
            say`gb: the job is in a state this CLI does not know, and the core asks for no other read of it: it is taken for the job's end`;
            say`gb: next step: ${whole(TO_ITS_RELEASE)}.`;
            return job;
        }
        await new Promise<void>((resolveWait, reject) => {
            const timer = setTimeout(resolveWait, wait);
            ctx.io.signal.addEventListener('abort', () => { clearTimeout(timer); reject(refusedHere('interrupted', 'none', 'The wait was interrupted', jobId)); }, { once: true });
        });
    }
}

/** The secret of this machine's CLI, on this machine, any profile, under which it names what it keeps of a write (store.ts, localSecret). */
export const machineSecret = (ctx: Context): Uint8Array => localSecret(join(ctx.places.state, 'local.secret'), ctx.io.platform);

/** The format of a document's plan, the file the CLI keeps of a document until it is whole. */
const PLAN_FORMAT = 'gb-document-plan/1';

/** A page as its plan names it: its number, and the memory id and the Idempotency-Key every run of the document sends it with. */
type PlannedPage = { readonly number: number; readonly memoryId: string; readonly idempotencyKey: string };

/** A document's plan: its id, its pages, where a run of it stopped, null until one did, and the publication and the declaration its pages ask, where they ask one. */
type DocumentPlan = {
    readonly format: typeof PLAN_FORMAT; readonly sourceDoc: string; readonly pages: readonly PlannedPage[]; readonly stop: DocumentStop | null; readonly publishToSpace?: true;
    readonly speaker?: Speaker; readonly source?: Source;
};

/** The members a plan holds, its MAC beside its type's, and those a page of it holds. */
const PLAN_MEMBERS: ReadonlySet<string> = new Set(Object.keys({
    format: true, sourceDoc: true, pages: true, stop: true, publishToSpace: true, speaker: true, source: true, mac: true,
} satisfies Record<keyof DocumentPlan | 'mac', true>));
const PLANNED_MEMBERS: ReadonlySet<string> = new Set(Object.keys({ number: true, memoryId: true, idempotencyKey: true } satisfies Record<keyof PlannedPage, true>));

/** Whether a plan holds a member this CLI does not know: at its top, in a page, in its stop or in a page that stop admitted. */
function holdsMore({ pages, stop, ...plan }: DocumentPlan): boolean {
    const more = (held: unknown, known: ReadonlySet<string>): boolean => held !== null && typeof held === 'object' && Object.keys(held).some((member) => !known.has(member));
    return more(plan, PLAN_MEMBERS) || pages.some((page) => more(page, PLANNED_MEMBERS)) || more(stop, STOP_MEMBERS) || (stop?.ingested ?? []).some((page) => more(page, ADMITTED_MEMBERS));
}

/**
 * A plan's MAC, under the machine's local secret, over its name and all its file holds but the MAC, as JSON with every object's keys sorted:
 * the plan is the CLI's word to itself, and what holds it together with the core is no rule's to check without a request, so a plan another
 * hand edited or added to, or another document's put at this one's name, is refused before any page. A process of the user's own reads the
 * secret, and is out of reach.
 */
export function planMac(secret: Uint8Array, name: string, plan: DocumentPlan): string {
    const { mac: _mac, ...held } = JSON.parse(JSON.stringify(plan)) as DocumentPlan & { readonly mac?: unknown };
    return createHmac('sha256', secret).update(['gb-document-plan-mac/2', name, sortedJson(held as unknown as Json)].join('\0'), 'utf8').digest('hex');
}

/** A plan as the CLI writes it at `path`: the plan and its MAC, its name among what the MAC covers. */
const signed = (secret: Uint8Array, path: string, plan: DocumentPlan) => ({ ...plan, mac: planMac(secret, basename(path), plan) });

/**
 * Where the CLI keeps a document's plan: `documents/` in the state folder, a file named by an HMAC, under the machine's secret, of the
 * profile, the writer (context.ts, writerOf), the project, the Space and the document's bytes: the same writer finds it again, signed in
 * again or under a key's heir, another writer or profile never, and a reader of the folder cannot test a guess against the name.
 */
export function documentPlanPath(state: string, secret: Uint8Array, write: {
    readonly profile: string; readonly writer: string; readonly projectId: string; readonly spaceId: string; readonly bytes: Uint8Array;
}): string {
    const digest = createHash('sha256').update(write.bytes).digest('hex');
    const name = createHmac('sha256', secret).update([PLAN_FORMAT, write.profile, write.writer, write.projectId, write.spaceId, digest].join('\0'), 'utf8').digest('hex');
    return join(state, 'documents', `${name}.json`);
}

/** A plan by its place, its name the CLI's own MAC, never the state folder's path. */
const planPlace = (path: string): string => `the document's plan, ${inState(`documents/${basename(path)}`)}`;

/** A plan's refusal: by its place, and why, with what to do of it, its code's step unless it gives its own. */
const planRefused = (path: string, title: string, why: string, nextStep?: string) => refusedHere('document_plan_invalid', 'none', title, `${planPlace(path)}: ${why}`,
    nextStep === undefined ? {} : { nextStep });

/** What a plan's refusal says to do of it. */
const PLAN_STEP = 'read it, or remove it to send the document as a new one';

/** A plan a run follows, and the descriptor that holds its file open to the run's end (store.ts, heldAt). */
type HeldPlan = { readonly plan: DocumentPlan; readonly held: number };

/**
 * A document's plan as the CLI kept it, read through the descriptor it holds, or null when none is (HeldPlan): one that does not read, or
 * does not hold together with the document, refused before any page, never ignored nor followed -- its pages the document's, its sourceDoc
 * the file's where it names one, its publication and declaration of their forms, its stop its own, as the SDK's resumptionProblem holds.
 */
function readPlan(path: string, pages: readonly string[], named: string | undefined, secret: Uint8Array): HeldPlan | null {
    let held: number | undefined;
    try {
        const text = readTextIfThere(path, (why) => planRefused(path, 'The plan this document left does not read', `it does not open or read, ${why}; ${PLAN_STEP}`), (at) => {
            held = openSync(at, 'r');
            return readFileSync(held);
        });
        return text === null ? null : { plan: planOf(path, text, pages, named, secret), held: held as number };
    } catch (error) {
        if (held !== undefined) closeSync(held);
        throw error;
    }
}

/** A plan's text read and held to the document (readPlan), or refused. */
function planOf(path: string, text: string, pages: readonly string[], named: string | undefined, secret: Uint8Array): DocumentPlan {
    let kept: Partial<Record<keyof DocumentPlan | 'mac', unknown>>;
    try {
        kept = JSON.parse(text) as typeof kept;
    } catch {
        kept = {};
    }
    const planned = Array.isArray(kept.pages) ? kept.pages as unknown[] : [];
    const stop = kept.stop as { readonly sourceDoc?: unknown; readonly page?: unknown; readonly ingested?: unknown } | null | undefined;
    const reads = kept.format === PLAN_FORMAT && typeof kept.sourceDoc === 'string' && planned.length === pages.length
        && planned.every((page, i) => {
            const p = page as Partial<PlannedPage> | null;
            return p !== null && typeof p === 'object' && p.number === i + 1 && typeof p.memoryId === 'string' && typeof p.idempotencyKey === 'string';
        })
        && (stop === null || (stop !== undefined && typeof stop === 'object' && stop.sourceDoc === kept.sourceDoc && typeof stop.page === 'number' && Array.isArray(stop.ingested)))
        && (kept.publishToSpace === undefined || kept.publishToSpace === true)
        && (kept.speaker === undefined || (SPEAKERS as readonly unknown[]).includes(kept.speaker))
        && (kept.source === undefined || (SOURCES as readonly unknown[]).includes(kept.source));
    // A plan that does not read is never taken for none: the document would be sent under keys of its own, the pages admitted written twice.
    if (!reads) throw planRefused(path, 'The plan this document left does not read', `it is no plan; ${PLAN_STEP}`);
    const plan = kept as unknown as DocumentPlan;
    // A plan the CLI did not write as it is -- another hand's edit, a file of another machine -- is never followed.
    const mac = typeof kept.mac === 'string' && /^[a-f0-9]{64}$/.test(kept.mac) ? Buffer.from(kept.mac, 'hex') : null;
    if (mac === null || !timingSafeEqual(mac, Buffer.from(planMac(secret, basename(path), plan), 'hex'))) {
        throw planRefused(path, 'The plan this document left is not one this machine\'s CLI wrote', `it was written or edited otherwise; ${PLAN_STEP}`);
    }
    // One a later release's CLI wrote with a member more, under a MAC that holds: followed as though the member were not there, its pages would
    // be sent otherwise than they were.
    if (holdsMore(plan)) {
        throw planRefused(path, 'The plan this document left holds a member this CLI does not know', 'a later release\'s CLI wrote it, and resumes the document by it',
            'Bring the CLI to the release that wrote the plan it names, or remove that plan to send the document as a new one.');
    }
    // One that reads and does not hold together is never followed: a stop moved past a page no run sent, or another document's id in it,
    // would send the rest under it and print the document whole, a page lost.
    // The CLI sends a document's pages alone, never as a version nor closing one: its stop names neither.
    const problem = !PDF_DOCUMENT_ID.test(plan.sourceDoc) ? 'its sourceDoc is no document\'s id'
        : named !== undefined && named !== plan.sourceDoc ? `its sourceDoc is ${plan.sourceDoc}, and the file's ${named}`
            : plan.stop !== null && (plan.stop.version !== null || plan.stop.closes !== null) ? 'its stop names a version, and the CLI sends a document\'s pages alone'
                : resumptionProblem(pages.map((content, i) => ({ content, ...plan.pages[i]! })), plan.stop);
    if (problem !== null) throw planRefused(path, 'The plan this document left does not hold together', `${problem}; ${PLAN_STEP}`);
    return plan;
}

/**
 * The plan every run of a document follows, whether a run made it before, and its file held open (HeldPlan): that one, or `minted`, written
 * whole to a file of its own and linked to the plan's name, which fails where another run's is, so that of two runs at once the one that
 * lost the race follows the winner's, never a name made and not yet written (as store.ts's localSecret is made).
 */
function documentPlan(path: string, minted: DocumentPlan, pages: readonly string[], named: string | undefined, secret: Uint8Array): HeldPlan & { readonly earlier: boolean } {
    // What a run killed while it made this plan left, removed first, a live run's kept (store.ts, removeLeftovers).
    removeLeftovers(path);
    const kept = readPlan(path, pages, named, secret);
    if (kept !== null) return { ...kept, earlier: true };
    const refused = unwritable(planPlace(path));
    written(refused, () => mkdirSync(dirname(path), { recursive: true, mode: 0o700 }));
    const next = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.next`;
    const held = written(refused, () => openSync(next, 'wx', 0o600));
    try {
        written(refused, () => writeFileSync(held, `${JSON.stringify(signed(secret, path, minted))}\n`));
    } catch (error) {
        closeSync(held);
        throw error;
    }
    try {
        linkSync(next, path);
        return { plan: minted, held, earlier: false };
    } catch (error) {
        closeSync(held);
        if (codeOf(error) !== 'EEXIST') throw refused(codeOf(error));
    } finally {
        written(refused, () => unlinkSync(next));
    }
    const theirs = readPlan(path, pages, named, secret);
    if (theirs === null) throw planRefused(path, 'The document\'s plan went as another run made it', 'run the document again');
    return { ...theirs, earlier: true };
}

/**
 * A run's plan forgotten at its end, the document whole or deleted while it was sent: its own file alone, never one another run made since.
 * One that cannot be removed is said, never in the document's place: a run again of it resumes it, each page answered as it was first sent.
 */
const forgotten = (ctx: Context, path: string, held: number): void => {
    try {
        if (heldAt(path, held) === 'held') written(unwritable(planPlace(path)), () => rmSync(path, { force: true }));
    } catch (error) {
        printDiagnostic(ctx.io.streams)`gb: the document's plan stays, ${failureSaid(error)}: a run again of the document resumes it, each page answered as it was first sent`;
        printStepOf(ctx.io.streams, error);
    }
};

/**
 * The memory id of a write a program names by its Idempotency-Key and no memory id: a retry in a second run sends the same sealed bytes,
 * or the core refuses the key as reused, so the id is an HMAC of the key and the content under this machine's secret (store.ts,
 * localSecret), the same for every profile, another for another content, and nothing the core holds in clear tests a guess against it.
 */
export function memoryIdFor(secret: Uint8Array, write: { readonly projectId: string; readonly spaceId: string; readonly idempotencyKey: string; readonly content: string }): string {
    const content = createHash('sha256').update(write.content, 'utf8').digest('hex');
    const mac = createHmac('sha256', secret).update(['gb-memory-id/1', write.projectId, write.spaceId, write.idempotencyKey, content].join('\0'), 'utf8').digest('hex');
    return inClientForm(mac.slice(0, 32));
}

/** The inputs of a single ingest a document takes: its project, its Space, its publication and its declaration; its pages are its plan's. */
const DOCUMENT_TAKES: ReadonlySet<string> = new Set(['projectId', 'spaceId', 'publishToSpace', 'speaker', 'source']);

/** An ingest's flags held to one another, asking nothing of anyone: one text, and a document's pages with no input of a single ingest. */
function ingestFlags(ctx: Context, line: CommandLine) {
    const input = inputsOf(ctx, line.pattern, line.operation, line.parsed);
    if (line.parsed.flags.get('publish') === true) input.publishToSpace = true;
    const file = line.parsed.flags.get('file');
    const document = line.parsed.flags.get('document');
    const records = line.parsed.flags.get('records');
    const given = [file, document, input.content, records].filter((v) => v !== undefined).length;
    if (given !== 1) usage('gb memories ingest takes one of --file <path> (- for the stdin), --document <path>, --content <text>, --records <path>');
    // A typed write names its type's version, typ_ and 24 hex, @ and its number, as listTypes gives them, and carries records alone.
    const selector = typeof input.type === 'string' ? selectorParts(input.type) : null;
    if (typeof input.type === 'string' && selector === null) usage('--type is a declared type\'s id and version, typ_<24 hex>@<version>');
    if (selector !== null) input.type = { id: selector.typeId, version: selector.version };
    if ((records === undefined) !== (input.type === undefined)) usage('a typed write takes --records <path> (- for the stdin) and --type <typ_…@version> together');
    if (typeof document === 'string' && (input.idempotencyKey !== undefined || input.memoryId !== undefined)) {
        usage('a document\'s pages each have their own Idempotency-Key and memory id: --document takes neither --idempotency-key nor --memory-id');
    }
    // A document is its writer's, whose plan holds it, and its pages carry no other input of a single ingest -- an end user, a provenance,
    // a page of a document --: one given is refused by its flag, never dropped.
    const notTaken = typeof document === 'string' ? Object.keys(input).filter((name) => input[name] !== undefined && !DOCUMENT_TAKES.has(name)) : [];
    if (notTaken.length > 0) usage(`a document is its writer's, its pages its plan's: --document takes no ${notTaken.map((name) => `--${kebab(name)}`).join(', ')}`);
    // A document's declaration is its plan's, made before its first page: a value off its list is refused before the plan holds it.
    if (typeof document === 'string' && input.speaker !== undefined && !(SPEAKERS as readonly unknown[]).includes(input.speaker)) usage(`--speaker is ${SPEAKERS.join(' or ')}`);
    if (typeof document === 'string' && input.source !== undefined && !(SOURCES as readonly unknown[]).includes(input.source)) usage(`--source is ${SOURCES.join(' or ')}`);
    return { input, file, document, records };
}

/** What an ingest prepares: its inputs, whether it waits, and a document's file read and its pages held to their form, or none. */
type IngestPrepared = {
    readonly input: Record<string, unknown>;
    readonly wait: boolean;
    readonly document: { readonly bytes: Buffer; readonly pages: readonly string[]; readonly named: string | undefined } | null;
};

/**
 * `gb memories ingest [--space s] [--memory-id m] [--file <path> | --file - | --document <path> | --type <typ_…@version> --records <path>] [--publish]
 * [--end-user u] [--wait]`.
 */
export const ingest: Handler<IngestPrepared> = {
    flags: {
        file: { kind: 'value' }, document: { kind: 'value' }, wait: { kind: 'switch' }, publish: { fills: ['publishToSpace'], kind: 'switch' },
        // A typed write's two flags, each as the line gives it, held together (ingestFlags): the operation's object and list are the MCP's and the SDKs'.
        type: { input: 'type', kind: 'value', syntax: 'typ_<24 hex>@<version>, a declared version by the typeId and version listTypes gives; with --records, '
            + 'never with --content, --file or --document' },
        records: { fills: ['records'], kind: 'value', syntax: '<path> of a JSON list of records, each an object of its fields, or - for the stdin; with --type, never with --content, '
            + '--file or --document' },
    },
    /** Its flags held to one another and its text read once: a document's pages held to their form, or a file's or the stdin's content. */
    async prepare(ctx: Context, line: CommandLine): Promise<IngestPrepared> {
        const { input, file, document, records } = ingestFlags(ctx, line);
        const wait = line.parsed.flags.get('wait') === true;
        if (typeof records === 'string') {
            // Records that are no JSON list of objects are refused by their shape alone: the parser's message would quote a value.
            const text = await fileText(ctx, records, '--records');
            let parsed: unknown;
            try {
                parsed = JSON.parse(text);
            } catch {
                usage('--records is a JSON list of records, each an object of its fields: the file is no JSON');
            }
            if (!Array.isArray(parsed) || !parsed.every((r) => r !== null && typeof r === 'object' && !Array.isArray(r))) usage('--records is a JSON list of records, each an object of its fields');
            input.records = parsed;
            return { input, wait, document: null };
        }
        if (typeof document === 'string') {
            // Its bytes past one byte-order mark, its text and its plan's name (documentPlanPath) taken of them: a file an editor saved again
            // with one between two runs is the same document, resumed by its plan.
            const bytes = pastMark(fileBytes(ctx, document, '--document'));
            // A file that is no JSON is refused by name alone: the parser's message quotes the text it stopped at, a document's content.
            let parsed: unknown;
            try {
                parsed = JSON.parse(bytes.toString('utf8'));
            } catch {
                usage('a document is a JSON object whose pages are a list of texts: the file is no JSON');
            }
            if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) usage('a document is a JSON object whose pages are a list of texts');
            const read = parsed as { readonly pages?: unknown; readonly sourceDoc?: unknown };
            // Its other members, an end user's among them, are refused by their presence alone, never named -- a name in one could be a
            // person's --, and never dropped.
            if (Object.keys(read).some((name) => name !== 'pages' && name !== 'sourceDoc')) usage('a document file holds its pages and its sourceDoc alone: another member is refused');
            if (!Array.isArray(read.pages) || !read.pages.every((p) => typeof p === 'string')) usage('a document is a JSON object whose pages are a list of texts');
            const named = read.sourceDoc === undefined ? undefined : String(read.sourceDoc);
            if (named !== undefined && (typeof read.sourceDoc !== 'string' || !PDF_DOCUMENT_ID.test(named))) usage('a document\'s sourceDoc is pdf_ and 16 lowercase hex');
            return { input, wait, document: { bytes, pages: read.pages as string[], named } };
        }
        if (typeof file === 'string') input.content = await fileText(ctx, file, '--file');
        return { input, wait, document: null };
    },
    async run(ctx: Context, run: CommandRun, { input, wait, document }: IngestPrepared): Promise<number> {
        if (document !== null) {
            const { bytes, pages, named } = document;
            const projectId = String(input.projectId);
            const spaceId = String(input.spaceId);
            // The plan is its writer's: the person or the app the credential names. One that names neither sends no document, refused
            // before any request: a plan of its token's would be another plan of the same token named otherwise.
            const writer = writerOf(run.client.credential);
            if (writer === null) {
                usage('a document\'s plan is its writer\'s, and the credential names none: GB_APP beside GB_API_KEY, or GB_PERSON in the session\'s file (gb auth login --out writes it)');
            }
            const secret = machineSecret(ctx);
            const path = documentPlanPath(ctx.places.state, secret, { profile: ctx.profileName, writer, projectId, spaceId, bytes });
            const publish = input.publishToSpace === true;
            const declared = { ...(input.speaker === undefined ? {} : { speaker: input.speaker as Speaker }), ...(input.source === undefined ? {} : { source: input.source as Source }) };
            const minted: DocumentPlan = {
                format: PLAN_FORMAT, sourceDoc: named ?? newDocumentId(),
                pages: pages.map((_, i) => ({ number: i + 1, memoryId: newMemoryId(), idempotencyKey: globalThis.crypto.randomUUID() })), stop: null,
                ...(publish ? { publishToSpace: true } : {}), ...declared,
            };
            const { plan, earlier, held } = documentPlan(path, minted, pages, named, secret);
            let done;
            try {
                // The pages of a document ask one publication and one declaration, all alike: a run that asks another than its plan's is
                // refused before any page.
                if ((plan.publishToSpace === true) !== publish) {
                    usage(`the document's plan was made ${publish ? 'without' : 'with'} --publish, and its pages ask one publication, all alike: run it as it was made`);
                }
                const otherwise = (['speaker', 'source'] as const).find((name) => plan[name] !== declared[name]);
                if (otherwise !== undefined) {
                    const made = plan[otherwise] === undefined ? 'without' : declared[otherwise] === undefined ? 'with' : 'with another';
                    usage(`the document's plan was made ${made} --${otherwise}, and its pages declare one writing, all alike: run it as it was made`);
                }
                if (earlier) {
                    // Whose plan: the writer is the credential's word, so a GB_APP of another app resumes that app's plan, said here.
                    printDiagnostic(ctx.io.streams)`gb: resuming ${plan.sourceDoc}${plan.stop === null ? '' : ` at page ${plan.stop.page}`} by the plan of ${writer}: each page sent as it was first sent, none written twice`;
                }
                // The plan forgotten once the document is whole, or deleted while it was sent: the run's own alone (forgotten).
                let forget = false;
                try {
                    done = await run.client.ingestDocument({
                        projectId, spaceId, sourceDoc: plan.sourceDoc, ...(publish ? { publishToSpace: true } : {}), ...declared,
                        pages: pages.map((content, i) => ({ content, ...(plan.pages[i] as PlannedPage) })),
                        // Where a run stopped: the pages it knew admitted not sent again.
                        ...(plan.stop === null ? {} : { resume: plan.stop }),
                        // No retry asked for: one send a page, as one request a call.
                        ...(ctx.globals.has('no-retry') ? { maxAttempts: 1 } : {}),
                    }, run.options);
                    forget = true;
                } catch (error) {
                    if (error instanceof GenesysBrainError && error.document !== null && error.code === 'document_deleted') {
                        // Its document deleted while it was sent, its pages admitted with it: never resumed, which would make it anew of the
                        // pages after the stop alone; a run again sends it whole, a new upload.
                        forget = true;
                        printDiagnostic(ctx.io.streams)`gb: the document was deleted while it was sent: its plan is forgotten, and a run again sends it whole as a new document`;
                    } else if (error instanceof GenesysBrainError && error.document !== null) {
                        // The stop into the run's own plan, or where none is, which a run again resumes; never over a plan another run made since.
                        // One the plan cannot keep is said, never in the page's refusal's place: a run again resumes from the plan as it stands.
                        try {
                            if (heldAt(path, held) !== 'another') writeStateFile(path, signed(secret, path, { ...plan, stop: error.document }), unwritable(planPlace(path)));
                        } catch (unkept) {
                            printDiagnostic(ctx.io.streams)`gb: the document's stop is not in its plan, ${failureSaid(unkept)}: a run again resumes the document from its plan as it stands, each page sent as it was first sent`;
                            printStepOf(ctx.io.streams, unkept);
                        }
                        // A page of the plan sent again and refused as another writer's: under another key of this app, the page a killed
                        // run admitted under its own key and left unrecorded (another lineage at the core). Never a new memory id: the page twice.
                        if (earlier && error.code === 'memory_id_taken') {
                            printDiagnostic(ctx.io.streams)`gb: page ${error.document.page}'s memory id is another writer's at the core: if a run under another key of this app sent it, resume the document with that key, or its heir; a new memory id would write the page twice`;
                        }
                    }
                    throw error;
                } finally {
                    if (forget) forgotten(ctx, path, held);
                }
            } finally {
                closeSync(held);
            }
            printResult(ctx.io.streams, ctx.format, done);
            if (wait) for (const page of done.pages) await followJob(ctx, run.client, String(input.projectId), page.jobId, undefined);
            return EXIT.ok;
        }
        if (input.idempotencyKey !== undefined && input.memoryId === undefined) {
            input.memoryId = memoryIdFor(machineSecret(ctx), {
                projectId: String(input.projectId), spaceId: String(input.spaceId), idempotencyKey: String(input.idempotencyKey), content: String(input.content),
            });
        }
        const accepted = await run.client.ingestMemory(input as never, run.options) as JobAccepted;
        if (!wait) {
            printResult(ctx.io.streams, ctx.format, accepted);
            return EXIT.ok;
        }
        if (ctx.format === 'ndjson') ctx.io.streams.out(`${jsonText(accepted)}\n`);
        const job = await followJob(ctx, run.client, String(input.projectId), accepted.jobId, undefined);
        if (ctx.format !== 'ndjson') printResult(ctx.io.streams, ctx.format, job);
        return EXIT.ok;
    },
};

/** `gb jobs get <jobId> [--fields f] [--wait]`. */
export const getJob: Handler<Record<string, unknown>> = {
    flags: { wait: { kind: 'switch' } },
    /** Its inputs, the fields asked held to their closed list. */
    prepare(ctx: Context, line: CommandLine): Record<string, unknown> {
        const input = inputsOf(ctx, line.pattern, line.operation, line.parsed);
        const refused = fieldsRefused(line.operation, input.fields);
        if (refused !== null && line.parsed.flags.has('fields')) throw refused;
        return input;
    },
    async run(ctx: Context, run: CommandRun, input: Record<string, unknown>): Promise<number> {
        if (run.parsed.flags.get('wait') === true) {
            const job = await followJob(ctx, run.client, String(input.projectId), String(input.jobId), input.fields as string | undefined);
            if (ctx.format !== 'ndjson') printResult(ctx.io.streams, ctx.format, job);
            return EXIT.ok;
        }
        printResult(ctx.io.streams, ctx.format, await run.client.getJob(input as never, run.options));
        return EXIT.ok;
    },
};
