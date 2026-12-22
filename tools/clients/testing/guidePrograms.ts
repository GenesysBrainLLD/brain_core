// The two programs of the SDKs' guide (docs/guide/sdks.md), run as whoever copies one runs it, on a world of the clients': the installation
// and the key read from where the CLI put them, a job's states answered as the lesson gives them, by a relay before the core. The guide's
// programs run on the machine's clock and the world on its own, so each is started with the world's instant as its clock.

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { answerWritten, directWritten } from '../../../packages/masker-wire/src/testing/steps.ts';
import { relayOf } from './lyingCore.ts';
import { ok, personMakesWorkspace } from './person.ts';
import { REPO, clientsWorld, type CliRun, type ClientsWorld } from './world.ts';

/** A job's state and its answer's Retry-After, as one read of it is answered. */
export type JobRead = readonly [state: string, retryAfter: string | null];

/** The guide's program under `heading`, its first block of `language`. */
function guideProgram(heading: string, language: string): string {
    const guide = readFileSync(join(REPO, 'docs', 'guide', 'sdks.md'), 'utf8');
    const section = guide.slice(guide.indexOf(`\n## ${heading}\n`));
    const [, program] = new RegExp(`^\`\`\`${language}\\n([\\s\\S]*?)^\`\`\`$`, 'mu').exec(section) ?? [];
    assert.ok(program !== undefined, `the guide's program under ${heading}`);
    return program;
}

/**
 * The guide's program under `heading` run by `command`, on a key of the ingest and the search, its job's reads answered as `reads` says, the
 * last one again where it reads on: what it printed, and how many reads it made. `command` is given the world, the program and its Space.
 */
export async function guideRun(t: TestContext, heading: string, language: string, reads: readonly JobRead[],
    command: (world: ClientsWorld, program: string, spaceId: string) => readonly [string, readonly string[]]): Promise<{ readonly run: CliRun; readonly made: number }> {
    const world = await clientsWorld(t);
    world.model.script = (attempt) => ({ text: JSON.stringify(attempt.purpose === 'answer' ? directWritten('', [], 'knowledge') : answerWritten('TEST The memory does not hold it.', [], 'knowledge')) });
    let made = 0;
    const relay = await relayOf(t, world.connect, (answer) => {
        if (answer.method !== 'GET' || answer.status !== 200 || !/\/jobs\/job_[0-9a-f]{32}$/u.test(answer.path)) return answer;
        const [state, retryAfter] = reads[Math.min(made, reads.length - 1)]!;
        made += 1;
        const headers = Object.fromEntries(Object.entries(answer.headers).filter(([name]) => name !== 'retry-after'));
        return { ...answer, headers: { ...headers, ...(retryAfter === null ? {} : { 'retry-after': retryAfter }) }, body: JSON.stringify({ ...JSON.parse(answer.body) as object, state }) };
    });
    const { spaceId } = await personMakesWorkspace({ ...world, profileArgs: (name) => world.profileArgs(name).map((arg) => (arg === world.connect ? relay.url : arg)) });
    const key = join(world.home, 'agent.env');
    ok(await world.gb(['--admin', 'keys', 'create', '--operations', 'ingest,search', '--out', key]), 'gb --admin keys create');
    // The guide's $GB, whose clone is this tree.
    const installed = join(world.home, 'gb');
    mkdirSync(installed);
    symlinkSync(REPO, join(installed, 'genesysbrain'));
    const program = join(world.workdir, language === 'ts' ? 'first.mts' : 'first.py');
    writeFileSync(program, guideProgram(heading, language));
    const [executable, args] = command(world, program, spaceId);
    const child = spawn(executable, args, { cwd: world.workdir, env: { ...process.env, ...world.env({ GB: installed, GB_CREDENTIALS: key }) } });
    t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
    let [stdout, stderr] = ['', ''];
    child.stdout.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8'); });
    const run = await new Promise<CliRun>((resolve, reject) => { child.on('error', reject); child.on('close', (status, signal) => resolve({ status, signal, stdout, stderr })); });
    return { run, made };
}

/** What a job's reads are answered in the lesson of either program: a state of a later release's while the core asks for another read, then one it asks none of. */
export const LATER_JOB: readonly JobRead[] = [['running', '1'], ['postponed', '1'], ['archived', null]];

/** The program ran to its end, its job waited for as LATER_JOB says and no longer: the state it ended in, the search and the refusal after it. */
export function heldToItsEnd({ run, made }: { readonly run: CliRun; readonly made: number }): void {
    assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
    assert.equal(made, LATER_JOB.length, 'read again while the answer asked for it, and no more');
    const lines = run.stdout.trimEnd().split('\n');
    assert.match(lines[0]!, /^job archived doc_[a-f0-9]{32} 1$/u, run.stdout);
    assert.match(lines[1]!, /^rows 0 answer (false|False) TEST The memory does not hold it\.$/u, run.stdout);
    assert.match(lines.at(-1)!, /^refused 40[34] [a-z_]+ [a-z_]+ (false|False) \S/u, run.stdout);
}
