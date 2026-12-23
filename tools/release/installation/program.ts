// The program's commands, over the clients of a clone and whatever carries them to an installation (people.ts): `write` fills one and keeps
// what every reading of it answers; `read` asks each of those readings again and says every difference; `add`, `take` and `ask` read it
// first, then write a little beside the rest, take three things away, or ask for a document and a deletion and leave them under way, keep
// what it reads as then, and say what moved that should stand, or stands that should be gone. Each command that writes leaves a state more
// beside those before it, and so does a reading of an installation put back from a copy, which holds from then on what the state of the
// copy's day says.

import { asJson, listOf, texts } from '../../rehearsal/contracts.ts';
import { INGEST_JOBS_RETENTION_MS } from '../../../services/core/src/worker/ingestWorker.ts';
import { lineOf } from './differences.ts';
import type { Kept, Made, State } from './kept.ts';
import type { Askers } from './people.ts';
import { FOLLOWER, KEPT_SESSION, answerOf, differing, isRefusal, moved, readingsOf, refusedAs, type Asked, type Reading } from './readings.ts';
import { Writer, WRITE, add, ask, ended, readyToAsk, take } from './write.ts';

export type Say = (line: string) => void;

/** How long after the writing began its states are read: within the day the core keeps a job that ended, with an hour to spare. */
const READ_WITHIN_MS = INGEST_JOBS_RETENTION_MS - 3_600_000;

/** Which state is read, the newest unless given; and whether the installation was put back from a copy since: with a new ticket key, and with every sign-in made after the copy gone. */
export type ReadOptions = { readonly state?: number; readonly restored?: boolean };

/** Every reading asked once, and the lines they left in the project's audit, a line at the least for each answered in clear; null where the audits are not read. */
async function readAll(askers: Askers, made: Made, asked: readonly Asked[]): Promise<{ readonly readings: readonly Reading[]; readonly leaves: number | null }> {
    const lines = async () => (askers.audited ? (await askers.audits(String(made.ids.project))).length : null);
    const before = await lines();
    const readings: Reading[] = [];
    for (const one of asked) readings.push({ ...one, answer: await answerOf(askers, made, one) });
    const after = await lines();
    return { readings, leaves: before === null || after === null ? null : after - before };
}

/** What says that asking every reading once left another number of lines in the audit. */
const leavesOther = (was: number | null | undefined, is: number | null): string => `the audit's lines that asking every reading once leaves: was ${String(was)}, is ${String(is)}`;

/** How often everything is read before an installation whose answers still move is given up. */
const ROUNDS_MOST = 12;

/**
 * The readings that hold as they are read twice: one whose two answers differ says nothing of an installation, and is said, never kept; nor is
 * one that was refused for the moment alone each time it was asked, which would stand for its answer ever after.
 */
export async function settledReadings(askers: Askers, made: Made, say: Say): Promise<{ readonly readings: readonly Reading[]; readonly leaves: number | null }> {
    const asked = readingsOf(made, askers.audited);
    for (let before = await readAll(askers, made, asked), n = 1; ; n += 1) {
        await askers.clock.sleep(5_000);
        const now = await readAll(askers, made, asked);
        const unsettled = now.readings.flatMap((reading, i) => differing(reading, before.readings[i]!.answer, reading.answer).map((d) => `${reading.name} (${reading.operation}), ${lineOf(d)}`));
        // A call that a client asked again by itself leaves a line more.
        if (now.leaves !== before.leaves) unsettled.push(leavesOther(before.leaves, now.leaves));
        if (unsettled.length === 0) {
            const put = now.readings.find(({ answer }) => isRefusal(answer) && asJson(asJson(answer).refused).retryable === true);
            if (put !== undefined) throw new Error(`${put.name} (${put.operation}) is refused each time it is asked, ${String(refusedAs(put.answer))}, and for the moment alone: nothing is kept of an installation that does not answer`);
            return now;
        }
        if (n === ROUNDS_MOST) throw new Error(`the installation does not come to rest: ${unsettled.slice(0, 5).join('; ')}`);
        say(`not at rest yet, ${unsettled.length} places of its answers moved: ${unsettled[0]}`);
        before = now;
    }
}

/** The state an installation is in now, kept: every reading of it settled, by a session of the owner's made for it and kept with it; each reading that is refused said, since it holds a refusal ever after. */
async function keep(command: string, core: string, askers: Askers, kept: Kept, made: Made, say: Say): Promise<{ readonly n: number; readonly readings: readonly Reading[] }> {
    const session = await askers.signIn(await askers.person('owner', String(made.people['owner name']), made.people.owner), 'data');
    askers.stateSession = session;
    const { readings, leaves } = await settledReadings(askers, made, say);
    const n = kept.add({ command, core, at: new Date(askers.clock.now()).toISOString(), made, readings, ...(leaves === null ? {} : { leaves }) });
    kept.keepSession(n, session);
    const refused = readings.flatMap(({ name, answer }) => { const code = refusedAs(answer); return code === null ? [] : [`${name}: ${code}`]; });
    say(`kept as state ${n}: ${readings.length} readings, ${refused.length} of them refusals${refused.length === 0 ? '' : ` (${refused.join('; ')})`}`);
    return { n, readings };
}

/** Fills an installation and keeps what each reading of it answers: the number of the state. */
export async function write(askers: Askers, kept: Kept, core: string, mcpClient: string, say: Say): Promise<number> {
    const made: Made = { began: new Date(askers.clock.now()).toISOString(), ids: {}, people: {}, asked: {}, underWay: [] };
    const w = new Writer(askers, made, mcpClient, say);
    await askers.clients.profile();
    for (const [what, step] of WRITE) {
        await step(w);
        say(`written: ${what}`);
    }
    return (await keep('write', core, askers, kept, made, say)).n;
}

/** What the feed answers a cursor sealed under a ticket key the core no longer has. */
const REFUSED_CURSOR = 'invalid_cursor';

/**
 * What a copy put back asks of an MCP host: its sign-in renewed after the copy is one the copy does not hold, so its person signs in again.
 * One not renewed since holds as it was.
 */
async function hostBack(askers: Askers, made: Made, say: Say): Promise<void> {
    if ((await askers.renewed()).refused === null) return;
    await askers.hostSignsIn(await askers.person('owner', String(made.people['owner name']), made.people.owner));
    say("signed in again: the MCP host, whose sign-in was renewed after the copy");
}

/** What a follower does once its cursor is refused, its feed read from the start: where it stands now. */
async function followerBack(w: Writer): Promise<void> {
    w.made.ids[FOLLOWER] = String((await w.must('key writer', 'readChanges', { spaces: [w.id('alpha')] }, 'the feed of alpha')).cursor);
}

/**
 * Every reading of a state asked again: each difference said, by its operation and its place; how many there are. Of an installation put
 * back from a copy with a new ticket key, the follower's cursor must be refused, and its reading from the start is the feed's own; and
 * where nothing differs that state is what the installation holds from then on, kept as the newest.
 */
export async function read(askers: Askers, kept: Kept, { state: n = kept.states.at(-1), restored = false }: ReadOptions, mcpClient: string, say: Say): Promise<number> {
    if (n === undefined) throw new Error('nothing was written: no state is kept');
    const state = kept.state(n);
    if (askers.clock.now() - Date.parse(state.made.began) > READ_WITHIN_MS) {
        throw new Error(`the writing of state ${n} began at ${state.made.began}, more than ${READ_WITHIN_MS / 3_600_000} hours ago: the core has forgotten its jobs since, and a write asked again would be written`);
    }
    askers.stateSession = kept.session(n);
    const made = structuredClone(state.made) as Made;
    const w = new Writer(askers, made, mcpClient, say);
    await ended(w);
    if (restored) await hostBack(askers, made, say);
    let count = 0;
    const again = state.readings.filter(({ by }) => {
        if (by !== KEPT_SESSION || (!restored && askers.sessionHolds)) return true;
        say(`not asked: the session kept, ${restored ? 'made after the copy' : 'whose hour is over'}`);
        return false;
    });
    const first = await readAll(askers, made, again);
    // Counted twice where the count is another: a call that a client asked again by itself leaves a line more.
    const { readings, leaves } = first.leaves === null || state.leaves === undefined || first.leaves === state.leaves ? first : await readAll(askers, made, again);
    for (const { answer: now, ...asked } of readings) {
        const { answer } = state.readings.find(({ name }) => name === asked.name)!;
        if (restored && asked.operation === 'readChanges' && asked.input.cursor !== undefined) {
            const refused = asJson(asJson(now).refused);
            if (!texts(refused.issues).includes(REFUSED_CURSOR)) {
                count += 1;
                say(`${asked.name} (${asked.operation}): its cursor of before the copy was not refused ${REFUSED_CURSOR}${refused.code === undefined ? '' : `, but ${String(refused.code)}`}`);
            }
            continue;
        }
        const found = differing(asked, answer, now);
        count += found.length;
        for (const difference of found) say(`${asked.name} (${asked.operation}), ${lineOf(difference)}`);
    }
    // One reading in clear that leaves no line any more is no answer's difference.
    if (state.leaves !== undefined && leaves !== null && leaves !== state.leaves) {
        count += 1;
        say(leavesOther(state.leaves, leaves));
    }
    if (restored && count === 0) {
        await followerBack(w);
        made.underWay = [];
        await keep(`read, as state ${n}`, state.core, askers, kept, made, say);
    }
    say(count === 0 ? `state ${n}, of ${state.command}: ${state.readings.length} readings, no difference` : `state ${n}, of ${state.command}: ${state.readings.length} readings, ${count} differences`);
    return count;
}

export type Later = 'add' | 'take' | 'ask';

/**
 * What each reading answered differently that should not have. Where `touched` is given, what was taken away, but for the readings that held
 * any of it, and for the chat's answers, which an erasure retires wherever a text that named her was read for one.
 */
const movedSince = (state: State, readings: readonly Reading[], touched?: readonly string[]): readonly string[] => state.readings.flatMap(({ answer, ...asked }) => {
    if (touched?.some((held) => JSON.stringify(answer).includes(held)) === true) return [];
    const now = readings.find(({ name }) => name === asked.name);
    if (now === undefined) return [`${asked.name} (${asked.operation}) is asked no more`];
    const compared = (one: unknown): unknown => (touched !== undefined && HISTORIES.has(asked.operation) && !isRefusal(one) ? { ...asJson(one), data: listOf(asJson(one).data).filter(({ role }) => role === 'turn') } : one);
    return moved(asked, compared(answer), compared(now.answer)).map((d) => `moved: ${asked.name} (${asked.operation}), ${lineOf(d)}`);
});
const HISTORIES: ReadonlySet<string> = new Set(['readMaskedHistory', 'readHistory']);

/**
 * What a later command writes, over an installation that still answers as its newest state says, or null, nothing written: the number of the
 * state after it; and how many places are not as they should be, each said. What was there before stands after a little is written beside it,
 * whatever the core makes of all of it anew. What is taken away is in no reading, its key opens nothing, and whatever held none of it stands.
 */
export async function later(command: Later, askers: Askers, kept: Kept, mcpClient: string, say: Say): Promise<{ readonly n: number; readonly wrong: number } | null> {
    const before = kept.states.at(-1);
    if (await read(askers, kept, {}, mcpClient, say) > 0) return null;
    const state = kept.state(before as number);
    const made = structuredClone({ ...state.made, underWay: [] }) as Made;
    const w = new Writer(askers, made, mcpClient, say);
    const taken = command === 'take' ? await take(w) : null;
    if (command === 'add') await add(w, (before as number) + 1);
    if (command === 'ask') await readyToAsk(w);
    const { n, readings } = await keep(command, state.core, askers, kept, made, say);
    const wrong = [...movedSince(state, readings, taken === null ? undefined : [...taken.gone, ...taken.touched, ...holding(state, taken.gone)])];
    if (taken !== null) {
        for (const { name, operation, by, answer } of readings) {
            for (const held of taken.gone) if (JSON.stringify(answer).includes(held)) wrong.push(`${name} (${operation}) still holds ${held}, which was taken away`);
            if (by === `key ${taken.key}` && refusedAs(answer) === null) wrong.push(`${name} (${operation}) is still answered, by a key that was revoked`);
        }
    }
    for (const line of wrong) say(line);
    // Asked for once everything has been read: what is left under way changes nothing of what was read. The state is given then what is owed.
    if (command === 'ask') {
        await ask(w);
        kept.owes(n, made.underWay);
    }
    return { n, wrong: wrong.length };
}

/** The documents whose pages held any of `gone`: what an erasure writes over them moves whatever names them. */
const holding = (state: State, gone: readonly string[]): readonly string[] => state.readings.filter(({ operation, answer }) => operation === 'toolRead' && gone.some((held) => JSON.stringify(answer).includes(held)))
    .map(({ input }) => String(input.doc));
