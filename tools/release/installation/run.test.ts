// The program as it is started: a command it does not take, and settings missing or of another form, refused before anything is asked, by
// their names and never with what they held; and the clients it calls, those of the clone it is told and never this tree's.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { cliHome } from '../../clients/testing/world.ts';
import { REPO } from '../../rehearsal/contracts.ts';
import { SETTINGS } from '../../rehearsal/environment.ts';
import { Clients, type Place } from './clients.ts';
import { lineOf, run } from './run.ts';
import { InstallationSettingsRefused, OWN_SETTINGS, installationSettingsOf } from './settings.ts';

/** A folder of the lesson's own, gone with it. */
function folder(t: TestContext): string {
    const { home, close } = cliHome(t, { person: 'person', password: 'TEST' });
    t.after(close);
    return home;
}

/** Every setting the program reads, of its form. */
function whole(home: string): Record<string, string> {
    const file = (name: string, text: string) => {
        writeFileSync(join(home, name), text);
        chmodSync(join(home, name), 0o600);
        return join(home, name);
    };
    return {
        [SETTINGS.core]: 'https://core.example.test', [SETTINGS.edge]: 'https://mcp.example.test', [SETTINGS.environment]: 'dev', [SETTINGS.anchor]: file('anchor.json', '{}'),
        [SETTINGS.issuer]: 'https://id.example.test/realms/a-realm', [SETTINGS.appClient]: 'app', [SETTINGS.issuerClient]: 'maker', [SETTINGS.issuerSecretFile]: file('secret', 'TEST'),
        [SETTINGS.mcpClient]: 'https://host.example.test/client.json', [OWN_SETTINGS.kept]: join(home, 'kept'),
    };
}

/** What `env` is refused for, nothing where it is taken. */
const problemsOf = (env: Record<string, string>, writing: boolean): readonly string[] => {
    try {
        installationSettingsOf(env, writing);
        return [];
    } catch (error) {
        assert.ok(error instanceof InstallationSettingsRefused);
        return error.problems;
    }
};

test('a line is a command and its options: another word, an option of another command and a state that is no number are none', () => {
    assert.deepEqual(lineOf(['read', '--state', '2', '--restored']), { command: 'read', state: 2, restored: true });
    assert.deepEqual(lineOf(['write']), { command: 'write', restored: false });
    for (const argv of [[], ['erase'], ['write', '--restored'], ['read', '--state'], ['read', '--state', '0'], ['read', '--state', 'x'], ['read', 'more']]) assert.equal(lineOf(argv), null, argv.join(' '));
});

test('settings whole are taken, this tree\'s clients where no clone is given; each one missing or of another form is refused by its name, every one at once', (t) => {
    const env = whole(folder(t));
    assert.deepEqual(problemsOf(env, true), []);
    const settings = installationSettingsOf(env, true);
    assert.deepEqual([settings.clients, settings.audit, settings.caFile], [REPO, null, null]);
    assert.deepEqual(problemsOf({}, true).map((problem) => problem.split(' ')[0]).sort(), Object.keys(env).sort());
    const wrong = { ...env, [SETTINGS.core]: 'http://TEST-secret', [OWN_SETTINGS.clients]: '/TEST-secret', [SETTINGS.audit]: '/TEST-secret', [OWN_SETTINGS.kept]: 'TEST-secret' };
    const problems = problemsOf(wrong, true);
    assert.deepEqual(problems.map((problem) => problem.split(':')[0]), [SETTINGS.core, OWN_SETTINGS.clients, SETTINGS.audit, OWN_SETTINGS.kept]);
    assert.doesNotMatch(problems.join('\n'), /TEST-secret/, 'what each held is not said');
});

test('a writing takes a folder that is not there, and every other command the one a writing made', (t) => {
    const home = folder(t);
    const env = whole(home);
    assert.deepEqual(problemsOf(env, false), [`${OWN_SETTINGS.kept}: the folder a writing of the program made is required`]);
    mkdirSync(join(home, 'kept'));
    assert.deepEqual(problemsOf(env, false), []);
    assert.deepEqual(problemsOf(env, true), [`${OWN_SETTINGS.kept}: an absolute path that does not exist yet is required`]);
});

test('the program ends 2 on a line it does not take, its usage said, and on settings it cannot use, each problem a line; the query of the tables asks no setting', async () => {
    const said: string[] = [];
    const say = (line: string) => { said.push(line); };
    assert.equal(await run(['erase'], {}, say), 2);
    assert.match(said.join('\n'), /^usage: \.\/tools\/installation <command>\n {2}write /);
    said.length = 0;
    assert.equal(await run(['read'], {}, say), 2);
    assert.equal(said.includes(`${SETTINGS.core} is not set`) && said.includes(`${OWN_SETTINGS.kept} is not set`), true);
    said.length = 0;
    assert.equal(await run(['tables'], {}, say), 0);
    assert.match(said.join('\n'), /FROM pg_temp\.held\(\) t/);
});

// @lesson -- red with the SDK or the CLI taken from this tree: a check of an upgrade would then ask the new clients alone, whatever it was told.
test('the clients called are the clone\'s: its SDK and its CLI, whatever this tree\'s are', async (t) => {
    const clone = folder(t);
    for (const path of ['packages/sdk/src', 'apps/cli/src', 'home']) mkdirSync(join(clone, path), { recursive: true });
    writeFileSync(join(clone, 'package.json'), '{ "type": "module" }');
    writeFileSync(join(clone, 'packages/sdk/src/index.ts'), `export const RELEASE = '0.0.1-other';
export const importClientKeyPkcs8 = async (text: string) => ({ held: text });
export class GenesysBrain {
    readonly #options: unknown;
    constructor(options: unknown) { this.#options = options; }
    async call(operation: string, input: unknown) {
        if (operation === 'refused') throw Object.assign(new Error('no'), { toProblem: () => ({ code: 'not_found', status: 404 }) });
        return { by: 'the clone', operation, input, options: this.#options };
    }
}
`);
    writeFileSync(join(clone, 'apps/cli/src/gb.ts'), 'process.stdout.write(JSON.stringify({ by: "the clone", argv: process.argv.slice(2), home: process.env.HOME, credentials: process.env.GB_CREDENTIALS }));\n');
    const place: Place = { core: 'https://core.example.test', environment: 'dev', anchor: { roots: [] }, anchorFile: '/dev/null', issuer: 'https://id.example.test/realms/a', appClient: 'app' };
    const clients = await Clients.of(clone, place, join(clone, 'home'), { PATH: process.env.PATH ?? '' });
    assert.equal(clients.named, `${clone}, of release 0.0.1-other`);
    const held = { kind: 'apiKey', bearer: 'TEST-bearer', clientKey: 'TEST-key' } as const;
    assert.deepEqual(await clients.call(held, 'listSpaces', { projectId: 'prj' }), {
        value: { by: 'the clone', operation: 'listSpaces', input: { projectId: 'prj' }, options: { endpoint: place.core, environment: 'dev', anchor: place.anchor, credential: { kind: 'apiKey', bearer: 'TEST-bearer', clientKey: { held: 'TEST-key' } } } }, refused: null,
    });
    assert.deepEqual(await clients.call(null, 'refused', {}), { value: null, refused: { code: 'not_found', status: 404 } });
    const ran = await clients.gb(['search', '--spaces', 'x'], { credentials: '/a/key' });
    assert.deepEqual([ran.status, JSON.parse(ran.stdout)], [0, { by: 'the clone', argv: ['search', '--spaces', 'x'], home: join(clone, 'home'), credentials: '/a/key' }]);
});

test('the command of the tools runs the program, the trust of the installation\'s names given to it as Node reads it', () => {
    const command = readFileSync(join(REPO, 'tools/installation'), 'utf8');
    assert.ok(command.includes(`if [ -n "$${SETTINGS.ca}" ]; then export NODE_EXTRA_CA_CERTS="$${SETTINGS.ca}"; fi`));
    assert.ok(command.includes('exec "$DIR/node" "$DIR/release/installation/run.ts" "$@"'));
});
