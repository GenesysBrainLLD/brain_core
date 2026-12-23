// The program's commands, over the clients of a clone and whatever carries them to an installation (people.ts): `write` fills one and keeps
// what every reading of it answers; `read` asks each of those readings again and says every difference; `add`, `take` and `ask` read it
// first, then write a little beside the rest, take three things away, or ask for a document and a deletion and leave them under way, and
// keep what it reads as then. Each command that writes leaves a state more, none written over, and so does a reading of an installation put
// back from a copy, which holds from then on what the state of the copy's day says.

import { asJson, texts } from '../../rehearsal/contracts.ts';
import { lineOf } from './differences.ts';
import type { Kept, Made, State } from './kept.ts';
import type { Askers } from './people.ts';
import { FOLLOWER, answerOf, differing, readingsOf, type Asked, type Reading } from './readings.ts';
import { Writer, WRITE, add, ask, ended, readyToAsk, take } from './write.ts';

export type Say = (line: string) => void;

/** Whether the installation was put back from a copy since: with a new ticket key, and with every sign-in made after the copy gone. */
export type ReadOptions = { readonly state?: number; readonly restored?: boolean };

const readAll = async (askers: Askers, made: Made, asked: readonly Asked[]): Promise<Reading[]> => {
    const readings: Reading[] = [];
    for (const one of asked) readings.push({ ...one, answer: await answerOf(askers, made, one) });
    return readings;
};

/** How often everything is read before an installation whose answers still move is given up. */
const ROUNDS_MOST = 12;

/** The readings that hold as they are read twice: one whose two answers differ says nothing of an installation, and is said, never kept. */
async function settledReadings(askers: Askers, made: Made, say: Say): Promise<Reading[]> {
    const asked = readingsOf(made, askers.audited);
    for (let before = await readAll(askers, made, asked), n = 1; ; n += 1) {
        await askers.clock.sleep(5_000);
        const now = await readAll(askers, made, asked);
        const moved = now.flatMap((reading, i) => differing(reading, before[i]!.answer, reading.answer).map((d) => `${reading.name} (${reading.operation}), ${lineOf(d)}`));
        if (moved.length === 0) return now;
        if (n === ROUNDS_MOST) throw new Error(`the installation does not come to rest: ${moved.slice(0, 5).join('; ')}`);
        say(`not at rest yet, ${moved.length} places of its answers moved: ${moved[0]}`);
        before = now;
    }
}

const stateOf = (command: string, core: string, askers: Askers, made: Made, readings: readonly Reading[]): State =>
    ({ command, core, at: new Date(askers.clock.now()).toISOString(), made, readings });

/** Fills an installation and keeps what each reading of it answers: the number of the state. */
export async function write(askers: Askers, kept: Kept, core: string, mcpClient: string, say: Say): Promise<number> {
    const made: Made = { ids: {}, people: {}, asked: {}, underWay: [] };
    const w = new Writer(askers, made, mcpClient, say);
    await askers.clients.profile();
    for (const [what, step] of WRITE) {
        await step(w);
        say(`written: ${what}`);
    }
    const readings = await settledReadings(askers, made, say);
    const n = kept.add(stateOf('write', core, askers, made, readings));
    say(`kept as state ${n}: ${readings.length} readings`);
    return n;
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
    const made = structuredClone(state.made) as Made;
    const w = new Writer(askers, made, mcpClient, say);
    await ended(w);
    if (restored) await hostBack(askers, made, say);
    let count = 0;
    for (const { answer, ...asked } of state.readings) {
        const now = await answerOf(askers, made, asked);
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
    if (restored && count === 0) {
        await followerBack(w);
        made.underWay = [];
        say(`kept as state ${kept.add(stateOf(`read, as state ${n}`, state.core, askers, made, await settledReadings(askers, made, say)))}`);
    }
    say(count === 0 ? `state ${n}, of ${state.command}: ${state.readings.length} readings, no difference` : `state ${n}, of ${state.command}: ${state.readings.length} readings, ${count} differences`);
    return count;
}

export type Later = 'add' | 'take' | 'ask';

/** What a later command writes, over an installation that still answers as its newest state says: the number of the state after it. */
export async function later(command: Later, askers: Askers, kept: Kept, mcpClient: string, say: Say): Promise<number | null> {
    const before = kept.states.at(-1);
    if (await read(askers, kept, {}, mcpClient, say) > 0) return null;
    const state = kept.state(before as number);
    const made = structuredClone({ ...state.made, underWay: [] }) as Made;
    const w = new Writer(askers, made, mcpClient, say);
    if (command === 'add') await add(w, (before as number) + 1);
    else if (command === 'take') await take(w);
    else await readyToAsk(w);
    const readings = await settledReadings(askers, made, say);
    // Asked for once everything has been read: what is left under way changes nothing of what was read.
    if (command === 'ask') await ask(w);
    const n = kept.add(stateOf(command, state.core, askers, made, readings));
    say(`kept as state ${n}: ${readings.length} readings`);
    return n;
}
