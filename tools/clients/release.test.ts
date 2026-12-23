// The release is one number, written by a person in one place, `version` in package.json (packages/surface/src/release.ts), and every part of
// the product says it: the lock, the declaration and the documents it is emitted to, whose `info.version` a program asks the server's
// release by; both SDKs; `gb --version` and the local MCP server, run here as processes; the hosted MCP server, which names the version of
// the document it serves; and the Python project with its lock, in the form PEP 440 gives it. Moved in package.json alone it is red here
// until ./tools/emit-surface and ./tools/emit-clients have carried it. And the two forms a release takes, 1.0.1 and between two 1.0.1-dev.

import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mintTestAnchor } from '../../packages/anchor/src/testing/testAnchor.ts';
import { MCP_PROTOCOL_VERSION, RELEASE } from '../../packages/sdk/src/index.ts';
import { EMISSIONS, SURFACE } from '../../packages/surface/src/index.ts';
import { releaseOf } from '../../packages/surface/src/release.ts';
import { userAgentOf, clientNamed } from '../../packages/surface/src/userAgent.ts';
import { PYTHON_PROJECT, REPO, pep440 } from './generate.ts';
import { GB_ENTRY } from './testing/world.ts';

const text = (path: string): string => readFileSync(join(REPO, path), 'utf8');
const json = (path: string): any => JSON.parse(text(path));

/** `gb` run as a process in a folder of the lesson's own, under a profile of its own, `lines` its stdin's. */
function gb(t: TestContext, args: readonly string[], lines: readonly string[] = []): string {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-release-')));
    t.after(() => { rmSync(dir, { recursive: true, force: true }); });
    mkdirSync(join(dir, 'config', 'genesysbrain'), { recursive: true });
    writeFileSync(join(dir, 'anchor.json'), JSON.stringify(mintTestAnchor().spec));
    writeFileSync(join(dir, 'config', 'genesysbrain', 'config.json'), JSON.stringify({
        format: 'gb-config/1', default: 'TEST',
        profiles: { TEST: { endpoint: 'https://api.test.example', environment: 'dev', issuer: 'https://idp.test.example', clientId: 'TEST', anchor: join(dir, 'anchor.json') } },
    }));
    const run = spawnSync(process.execPath, [GB_ENTRY, ...args], {
        cwd: dir, input: lines.map((line) => `${line}\n`).join(''), encoding: 'utf8', timeout: 60_000,
        env: { PATH: process.env.PATH, HOME: dir, XDG_CONFIG_HOME: join(dir, 'config'), XDG_STATE_HOME: join(dir, 'state'), NODE_OPTIONS: process.env.NODE_OPTIONS ?? '' },
    });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout;
}

// @lesson -- red with the release written in a second place: the CLI said 1.0.0 beside a declaration of another version, and each MCP server
// named another of the two.
test('@lesson every part of the product says package.json\'s release: the lock, the declaration and each document, both SDKs, gb and the local MCP server; the Python project and its lock in PEP 440\'s form', (t) => {
    const release = json('package.json').version as string;
    const said: Record<string, unknown> = { 'the declaration': SURFACE.info.version, 'the TypeScript SDK': RELEASE };
    const lock = json('package-lock.json');
    said['the lock'] = lock.version;
    said['the lock\'s root'] = lock.packages[''].version;
    for (const name of EMISSIONS) if (name.startsWith('openapi-')) said[name] = json(`packages/surface/emitted/${name}`).info.version;
    said['the Python SDK'] = /^RELEASE = "([^"]*)"$/m.exec(text('packages/anchor/python/genesysbrain/generated.py'))?.[1];
    said['gb --version'] = JSON.parse(gb(t, ['--version'])).version;
    const discover = { jsonrpc: '2.0', id: 1, method: 'server/discover', params: { _meta: { 'io.modelcontextprotocol/protocolVersion': MCP_PROTOCOL_VERSION, 'io.modelcontextprotocol/clientCapabilities': {} } } };
    said['the local MCP server'] = JSON.parse(gb(t, ['mcp', 'serve'], [JSON.stringify(discover)])).result._meta['io.modelcontextprotocol/serverInfo'].version;
    assert.equal(Object.keys(said).length, 12, 'the control: every place asked');
    assert.deepEqual(said, Object.fromEntries(Object.keys(said).map((place) => [place, release])));
    for (const [file, version] of Object.entries(PYTHON_PROJECT)) assert.equal(version.exec(text(file))?.[0], pep440(release), file);
    assert.deepEqual(Object.entries(json('package.json')).slice(0, 2), [['name', 'genesysbrain'], ['version', release]], 'its line right under the name');
});

/** Whether an image's recipe copies `what` of the repository, its mode given or not: a copy `--from` another image is none of the repository's. */
const copies = (dockerfile: string, what: string): boolean => new RegExp(`^COPY (?:--chmod=[0-7]{4} )?${what}$`, 'mu').test(dockerfile);

// @lesson -- red with package.json left out of an image whose processes read the release as they load (deploy/images/): none of them starts.
test('@lesson each image that holds the packages holds the root\'s package.json, which the release is read from, where they read it', () => {
    const images = readdirSync(join(REPO, 'deploy', 'images')).filter((name) => existsSync(join(REPO, 'deploy', 'images', name, 'Dockerfile')));
    const recipe = (name: string): string => text(`deploy/images/${name}/Dockerfile`);
    const holding = images.filter((name) => copies(recipe(name), 'packages packages'));
    assert.deepEqual(holding, ['core', 'masker'], 'the control: the images of the product\'s own processes');
    for (const name of holding) assert.equal(copies(recipe(name), 'package\\.json (?:package-lock\\.json )?\\./'), true, name);
    assert.equal(copies(recipe('masker').replace(/^COPY (?=.*packages packages$)/mu, 'COPY --from=another '), 'packages packages'), false, 'the control: another image\'s files');
});

test('a release is its three numbers, and -dev between two; any other in package.json is refused as the declaration loads; PEP 440 writes the second as a development release', () => {
    const given = (version: unknown) => JSON.stringify({ name: 'genesysbrain', version });
    for (const release of ['1.0.1', '1.0.1-dev', '0.10.0', '12.0.345']) assert.equal(releaseOf(given(release)), release);
    for (const other of ['1.0', 'v1.0.1', '1.0.1-rc.1', '1.0.1-dev.2', '01.0.1', '1.0.1 ', '', undefined, 1]) assert.throws(() => releaseOf(given(other)), TypeError, String(other));
    assert.deepEqual([pep440('1.0.1'), pep440('1.0.1-dev')], ['1.0.1', '1.0.1.dev0']);
});

test('a client\'s User-Agent is its name and its release, read back as its name and its numbers; anything else is none', () => {
    assert.deepEqual(clientNamed([userAgentOf('gb', '1.0.1')]), { client: 'gb', release: { major: 1, minor: 0, patch: 1 } });
    assert.deepEqual(clientNamed([userAgentOf('genesysbrain-python', '1.10.0-dev')]), { client: 'genesysbrain-python', release: { major: 1, minor: 10, patch: 0, dev: true } });
    assert.deepEqual(clientNamed([userAgentOf('genesysbrain-typescript', RELEASE)])?.client, 'genesysbrain-typescript');
    for (const sent of [undefined, [], ['gb/1.0.1', 'gb/1.0.1'], [''], ['gb'], ['gb/'], ['gb/1.0'], ['gb/1.0.1 '], [' gb/1.0.1'], ['gb/1.0.1 (Test Person; macOS)'], ['GB/1.0.1'], ['gb/v1.0.1'],
        ['gb/1.0.1-rc.1'], ['gb/1.0.123456'], ['gb/01.0.1'], ['curl/8.7.1'], ['node'], ['Test Person'], ['gb/1.0.1\ngb/1.0.1'], ['gb/1.0.1'.repeat(1_000)]]) assert.equal(clientNamed(sent), null, JSON.stringify(sent)?.slice(0, 80));
});
