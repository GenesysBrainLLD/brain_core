// The CLI in the suite's own process, before a core that answers every request the same and an identity provider no one asks, its sessions in a
// stand-in of Linux's keychain (secretTool.ts): what a lesson runs every command of the declaration through, on any system. Every key and
// bearer is made by a call.

import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main } from '../../../apps/cli/src/main.ts';
import { keyAccount, sessionAccount } from '../../../apps/cli/src/store.ts';
import { mintTestAnchor } from '../../../packages/anchor/src/testing/testAnchor.ts';
import { exportClientKey, generateClientKey } from '../../../packages/sdk/src/index.ts';
import { secretTool } from './secretTool.ts';

/** An end no clock of a suite reaches. */
const UNTIL = '2099-01-01T00:00:00.000Z';

/** The CLI in this process before a core that answers every request `answer`, and the lines its stderr said past the one that takes the kept session up. */
export async function beforeCore(t: TestContext) {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'gb-before-core-')));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const answer = { status: 204, body: '' };
    const asked: string[] = [];
    const core = createServer((request, response) => {
        asked.push(String(request.url));
        request.resume();
        request.on('end', () => response.writeHead(answer.status, { 'content-type': answer.status === 200 ? 'application/json' : 'application/problem+json' }).end(answer.body));
    });
    await new Promise<void>((resolve) => { core.listen(0, '127.0.0.1', resolve); });
    t.after(() => { core.closeAllConnections(); core.close(); });
    const tool = secretTool(t);
    const path = process.env.PATH;
    process.env.PATH = tool.env.PATH;
    t.after(() => { process.env.PATH = path; });
    const work = join(dir, 'work');
    mkdirSync(work);
    const anchor = join(dir, 'anchor.json');
    writeFileSync(anchor, JSON.stringify(mintTestAnchor().spec), { mode: 0o600 });
    const clientKey = await exportClientKey(await generateClientKey({ extractable: true }));
    const gb = async (argv: readonly string[], env: Readonly<Record<string, string>> = {}, input = '') => {
        const said = { out: '', err: '' };
        const status = await main({
            argv, env: { HOME: dir, XDG_CONFIG_HOME: join(dir, 'config'), XDG_STATE_HOME: join(dir, 'state'), TZ: 'UTC', ...env }, cwd: work, platform: 'linux', signal: new AbortController().signal,
            streams: { out: (text) => { said.out += text; }, err: (text) => { said.err += text; } },
            stdin: async () => input, lines: async function* () { yield* input.split('\n'); }, input: async function* () { yield Buffer.from(input, 'utf8'); }, read: (file) => readFileSync(file),
        });
        return { status, out: said.out, lines: said.err.split('\n').filter((line) => line !== '' && !line.endsWith(` is open, the one the keychain keeps, until ${UNTIL}`)) };
    };
    const connect = `http://127.0.0.1:${(core.address() as AddressInfo).port}`;
    const added = await gb(['profile', 'add', 'TEST', '--endpoint', 'https://test.example', '--connect', connect, '--environment', 'dev', '--issuer', 'https://idp.test.example', '--client-id', 'TEST', '--anchor', anchor]);
    assert.equal(added.status, 0, added.out + added.lines.join('\n'));
    const held = (value: object) => Buffer.from(JSON.stringify({ format: 'gb-credential/1', clientKey, ...value }), 'utf8').toString('base64url');
    const item = (bearer: string, more: object) => held({ kind: 'session', bearer, person: 'TEST-person', expiresAt: UNTIL, ...more });
    return {
        gb, dir, work, answer, asked, key: { GB_API_KEY: `gbk_${'K'.repeat(43)}`, GB_CLIENT_KEY: clientKey },
        /** Nothing kept in the keychain; and the key of a folder's app, kept in it. */
        forgotten: () => tool.empty(),
        keptKey: (projectId: string, appId: string) => tool.put('genesysbrain', keyAccount('TEST', projectId, appId), held({ kind: 'apiKey', bearer: `gbk_${'P'.repeat(43)}`, appId })),
        /** The two sessions the keychain keeps, put back as a sign-in leaves them. */
        kept: () => {
            tool.put('genesysbrain', sessionAccount('TEST'), item(`gbs_${'D'.repeat(43)}`, { use: 'data' }));
            const bearer = `gbs_${'A'.repeat(43)}`;
            tool.put('genesysbrain/TEST/admin-session', createHash('sha256').update(`gb-admin-session/1\0${bearer}`).digest('hex').slice(0, 32), item(bearer, { use: 'admin', endpoint: 'https://test.example' }));
        },
    };
}
