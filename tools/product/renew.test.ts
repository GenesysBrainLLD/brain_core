// The renewal of a folder's certificates (./tools/renew-certificates; renew.ts, testing/material.ts), on folders as ./tools/up leaves them
// (testing/startedFolder.ts): the command as a person types it, before the certificates' end and after it; cut short at each change it makes
// to the disk, by a signal and by a full disk (testing/cutShort.ts); and what it refuses. The product started on such a folder is another
// suite's (up.test.ts); here a folder starts where it is held, its material whole and its term not ended, the masker's own check passes, and
// a client that reads the anchor takes what the core serves. Needs no server. TEST MATERIAL ONLY.
//
// @lesson -- red where a renewal changes a key, or any file but three; leaves a client's kept state refused, or a copy put back; lets a cut
// leave a folder that does not start as it did, or that the same command does not bring to its end; puts a file in its place before it is on
// the disk as it was written, or another before the anchor; or certifies what is no folder's TEST material.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { USES, compileAnchor, memoryAnchorState, parseCertificate, verifyCertificate, type AnchorState } from '../../packages/anchor/src/index.ts';
import { parseSecrets, secretsText, type SecretsDocument } from '../../services/masker/src/custody/secretStore.ts';
import { checkCertified } from '../../services/masker/src/custody/start.ts';
import { VALIDITY_DAYS, provisionDev } from '../../services/masker/src/custody/testing/provision.ts';
import { CERTIFIED, UpRefused, certifiedIn, certifiedUntil, held, isFirstRun, materialIn } from './folder.ts';
import { CUT_SHORT, type CutShort } from './testing/cutShort.ts';
import { filesOf, startedFolders, type StartedFolders } from './testing/startedFolder.ts';

const REPO = join(import.meta.dirname, '..', '..');
const DAY_S = 86_400;
const TERM_S = VALIDITY_DAYS['ingress-p256'] * DAY_S;
const now = () => Math.floor(Date.now() / 1000);
const NOW = now();
/** The three files a renewal writes, in the order it puts them in their places. */
const RENEWED = [CERTIFIED.anchor, CERTIFIED.served, CERTIFIED.secrets];

let folders: StartedFolders;
before(() => { folders = startedFolders(); });
after(() => folders?.close());

/** Every file of a folder: its bytes and its permissions, or a link's text. */
const holds = (folder: string) => new Map(filesOf(folder).map((file) => [file, join(folder, file)] as const)
    .map(([file, path]) => [file, lstatSync(path).isSymbolicLink() ? readlinkSync(path) : `${(statSync(path).mode & 0o777).toString(8)} ${readFileSync(path, 'base64')}`]));
const changed = (was: ReadonlyMap<string, string>, is: ReadonlyMap<string, string>) => [...new Set([...was.keys(), ...is.keys()])].filter((file) => was.get(file) !== is.get(file)).sort();

/** A client that reads the folder's anchor at an instant, its state kept from before: every certificate the core serves it, taken; its refusal thrown. */
function clientTakes(folder: string, at: number, state: AnchorState = memoryAnchorState()): void {
    const { anchor, served } = certifiedIn(folder);
    const compiled = compileAnchor(anchor);
    assert.deepEqual(served.map((certificate) => parseCertificate(certificate).body.use), USES, 'a certificate a use');
    for (const certificate of served) verifyCertificate(compiled, state, certificate, { env: 'dev', use: parseCertificate(certificate).body.use, now: at });
}

/** What a start at an instant makes of a folder: `started`, its masker certified and its clients served what they take, or `ended`; anything else is thrown. */
function startOf(path: string, at: number): 'started' | 'ended' {
    const { folder, free } = held(path, process.pid);
    try {
        assert.equal(isFirstRun(folder), false);
        const found = certifiedIn(folder);
        if (at >= certifiedUntil(found)) return 'ended';
        checkCertified(parseSecrets(readFileSync(materialIn(folder, CERTIFIED.secrets), 'utf8')), compileAnchor(found.anchor), at);
        clientTakes(folder, at);
        return 'started';
    } finally {
        free();
    }
}

type Ran = { readonly status: unknown; readonly stdout: string; readonly stderr: string };
/** A program run to its end: its exit code, or the signal that ended it, and what it wrote. */
const ran = (program: string, argv: readonly string[], env: Readonly<Record<string, string>> = {}): Promise<Ran> => new Promise((resolve) => {
    execFile(program, argv, { cwd: folders.root, env: { ...process.env, ...env } }, (error, stdout, stderr) => {
        resolve({ status: error === null ? 0 : (error as { readonly signal?: string | null }).signal ?? error.code, stdout, stderr });
    });
});
/** The command, as a person types it, from another folder. */
const renewed = (...argv: readonly string[]) => ran(join(REPO, 'tools', 'renew-certificates'), argv);

test('@lesson the command certifies the same keys again for their whole term, before their end and after it, and twice in a row: three files changed and no other, no key among them, each with its permissions; a client that kept the anchor\'s state takes it, and takes a copy of the folder put back; it says the day, what each client does and the line that starts the product', async () => {
    for (const [what, first] of [['they hold', NOW - 60 * DAY_S], ['they have ended', NOW - 400 * DAY_S]] as const) {
        const folder = folders.startedAt(first);
        const state = memoryAnchorState();
        clientTakes(folder, first, state);
        assert.equal(startOf(folder, NOW), what === 'they hold' ? 'started' : 'ended', what);
        const copy = `${folder}, a copy`;
        cpSync(folder, copy, { recursive: true });
        for (const version of [2, 3]) {
            const was = holds(folder);
            const secrets = certifiedIn(folder).secrets;
            const run = await renewed(relative(folders.root, folder));
            assert.deepEqual([run.status, run.stderr], [0, ''], what);
            assert.deepEqual(changed(was, holds(folder)), RENEWED.map((file) => join('material', file)).sort(), what);
            for (const file of RENEWED) assert.equal(holds(folder).get(join('material', file))?.split(' ')[0], was.get(join('material', file))?.split(' ')[0], file);
            const is = certifiedIn(folder);
            assert.deepEqual({ ...is.secrets, certificates: [] }, { ...secrets, certificates: [] }, 'the keys, the rings and their order');
            const bodies = is.served.map((certificate) => parseCertificate(certificate).body);
            assert.deepEqual([is.served, bodies.map(({ use, ver, min_ver: floor }) => [use, ver, floor])], [is.secrets.certificates, USES.map((use) => [use, version, 1])]);
            const until = bodies[0]!.exp;
            assert.ok(bodies.every(({ nbf, exp }) => nbf >= NOW && exp === until && exp - nbf === TERM_S), 'their whole term, from now');
            assert.equal(is.anchor.principal.length, 2, 'the new root and the one before, and no older');
            assert.deepEqual([startOf(folder, until - 1), startOf(folder, until)], ['started', 'ended']);
            clientTakes(folder, now(), state);
            const [day, anchor, start, ...more] = run.stdout.trimEnd().split('\n');
            const at = new Date(until * 1000).toISOString();
            assert.match(day!, new RegExp(`^renew-certificates: the masker's certificates now hold until ${at.slice(0, 10)} at ${at.slice(11, 19)} UTC: `));
            assert.ok(anchor!.includes(materialIn(folder, CERTIFIED.anchor)) && more.length === 0, run.stdout);
            assert.equal(start, `renew-certificates: start the product as you do, on the settings' file you start it on: ${join(REPO, 'tools', 'up')} '${folder}' --settings <its settings' file>`);
        }
        // The copy back in its place, whose certificates are the first ones: taken on the state the renewals' left.
        clientTakes(copy, first, state);
        assert.deepEqual(filesOf(folder), folders.files, 'nothing left beside');
    }
});

test('@lesson cut short at any change it makes to the disk, killed or the disk full, on a folder whose last run was killed, a renewal leaves a folder that starts as it did, and the same command brings it to its end; each file is on the disk, and read back, before it takes its place, the anchor\'s first, and each place before the next', { timeout: 120_000 }, async () => {
    const cut = (folder: string, given: CutShort) => ran(process.execPath, ['--import', join(import.meta.dirname, 'testing', 'cutShort.ts'), join(import.meta.dirname, 'renew.ts'), folder],
        { [CUT_SHORT]: JSON.stringify(given) });
    const changesOf = (log: string, folder: string) => readFileSync(log, 'utf8').trimEnd().split('\n').map((line) => line.replace(`${folder}/`, ''));
    /** A folder first started at an instant, whose last run was killed: its mark is there still, to be taken away. */
    const leftAt = (first: number) => {
        const folder = folders.startedAt(first);
        writeFileSync(join(folder, 'running'), `${process.pid + 1_000_000}\n1\n`);
        return folder;
    };
    const whole = leftAt(NOW - 60 * DAY_S);
    const log = join(folders.root, 'whole.log');
    assert.equal((await cut(whole, { at: 0, how: 'killed', log })).status, 0);
    const changes = changesOf(log, whole);
    const [anchor, served, secrets] = RENEWED.map((file) => `material/${file}`);
    assert.deepEqual(changes, [
        'link running.taking', 'remove running', 'write running', 'remove running.taking',
        ...[anchor, served, secrets].flatMap((file) => ['make', 'permit', 'write', 'settle'].map((what) => `${what} ${file}.renewing`)),
        `move ${anchor}`, 'settle material/masker', `move ${served}`, 'settle material/core', `move ${secrets}`, 'settle material/masker',
        'remove running',
    ]);
    const cases = (['killed', 'full'] as const).flatMap((how) => [NOW - 60 * DAY_S, NOW - 400 * DAY_S].flatMap((first) => changes.map((change, index) => ({ how, first, change, at: index + 1 }))));
    const seen = new Set<string>();
    const one = async ({ how, first, change, at }: typeof cases[number]) => {
        const what = `${how} at ${at}, ${change}`;
        const folder = leftAt(first);
        const [was, before] = [holds(folder), first + TERM_S > NOW ? 'started' : 'ended'];
        const { status, stderr } = await cut(folder, { at, how, log: join(folders.root, `${how}-${first}-${at}.log`) });
        // What a full disk refuses is said, with what to do; nothing of it is left. Taking away needs no room: the run's own mark, last.
        const refused = how === 'full' && at < changes.length;
        if (refused) assert.match(stderr, at <= 1 + changes.indexOf('write running') ? /^renew-certificates: the folder cannot be made, or written in: ENOSPC\n$/ : /^renew-certificates: ENOSPC: no space left on device, write: the folder holds all it held; put that right, and run this again\n$/, what);
        assert.equal(status, how === 'killed' ? 'SIGKILL' : refused ? 1 : 0, what);
        const left = changed(was, holds(folder)).filter((file) => RENEWED.some((renewed) => file === join('material', renewed)));
        seen.add(left.join(' '));
        const starts = startOf(folder, now());
        assert.equal(starts, left.length === RENEWED.length ? 'started' : before, what);
        assert.deepEqual(filesOf(folder), folders.files, `${what}: nothing left beside once a run has held it`);
        assert.deepEqual([(await renewed(folder)).status, startOf(folder, NOW + TERM_S - 1)], [0, 'started'], what);
    };
    const queue = [...cases];
    await Promise.all(Array.from({ length: 4 }, async () => { for (let next = queue.shift(); next !== undefined; next = queue.shift()) await one(next); }));
    assert.deepEqual([...seen].sort(), ['', anchor, `${served} ${anchor}`, `${served} ${anchor} ${secrets}`].sort(), 'every state a cut leaves, seen');
    // A disk that holds another text than the one it took, and says nothing: found as the file is read back, before any takes its place.
    await Promise.all([anchor, served, secrets].map(async (file) => {
        const folder = leftAt(NOW - 60 * DAY_S);
        const was = holds(folder);
        const { status, stderr } = await cut(folder, { at: 1 + changes.indexOf(`write ${file}.renewing`), how: 'lost', log: join(folders.root, `lost-${file!.replaceAll('/', '-')}.log`) });
        assert.deepEqual([status, stderr], [1, `renew-certificates: ${join(folder, file!)}.renewing does not read back as it was written: the folder holds all it held; put that right, and run this again\n`]);
        assert.deepEqual(changed(was, holds(folder)), ['running'], 'nothing changed, and nothing left beside');
    }));
});

test('@lesson what the command refuses, saying why and what to do, the folder left as it is: none, one of no start, one in use, one others may write in, one in the repository; material that lacks a file a start hands its processes, or holds one that is none; keys of another environment, or of another maker; a certificate of a key that is not there; keys the masker does not start on', async () => {
    const usage = await Promise.all([[], [''], ['--help'], ['a folder', 'another']].map((argv) => renewed(...argv)));
    assert.deepEqual(usage.map(({ status, stdout, stderr }) => [status, stdout, /^usage: tools\/renew-certificates <folder>, /.test(stderr)]), usage.map(() => [2, '', true]));
    const none = join(folders.root, 'none');
    const others = join(folders.root, 'others');
    mkdirSync(join(others, 'kept'), { recursive: true, mode: 0o700 });
    for (const path of [none, others]) assert.deepEqual(await renewed(path), { status: 1, stdout: '', stderr: `renew-certificates: no keys to certify in ${path}: give it the folder ./tools/up is given, once it has started there\n` });
    assert.deepEqual([existsSync(none), readdirSync(others)], [false, ['kept']], 'none is made, and nothing in another\'s');

    const start = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1_000)', 'tools/product/up.ts']);
    try {
        const copyBack = (folder: string) => `Its keys alone open what the folder's database holds, so none are made anew: put ${materialIn(folder)} back from the latest copy of the folder, then `
            + 'make its core/ticket-key anew, as docs/guide/install-mac.md says; a new installation takes another folder';
        const notWhole = (file: string, why: string) => (folder: string) => `the folder's material is not as ./tools/up made it: ${materialIn(folder, file)} ${why}. ${copyBack(folder)}`;
        const rewrite = (file: string, change: (text: string) => string) => (folder: string) => writeFileSync(materialIn(folder, file), change(readFileSync(materialIn(folder, file), 'utf8')));
        const secretsWith = (change: (secrets: SecretsDocument) => Partial<SecretsDocument>) => rewrite(CERTIFIED.secrets, (text) => {
            const secrets = JSON.parse(text) as SecretsDocument;
            return secretsText({ ...secrets, ...change(secrets) });
        });
        const another = provisionDev({ now: NOW }).secrets;
        const kidOf = (index: number) => parseCertificate(another.certificates[index]!).body.kid;
        const otherKeys = (folder: string) => `${materialIn(folder, CERTIFIED.secrets)} holds other keys than the TEST ones ./tools/up makes, of the environment dev, the only ones this certifies: any other's owner certifies them, `
            + 'under the root they hold (deploy/README.md, section 4)';
        const files = folders.files.map((file) => file.replace('material/', '')).filter((file) => !/^(database|provider\/|recovery\/|localhost\/(ca|provider))|test-backup|identity-client-secret|models-key/.test(file));
        assert.equal(files.length, 12);
        const cases: ReadonlyArray<readonly [string, (folder: string) => void, (folder: string) => string]> = [
            ['in use', (folder) => writeFileSync(join(folder, 'running'), `${start.pid}\n1\n`), () => `the folder is another run's, process ${start.pid}'s: stop it, with Ctrl-C in its terminal, and run this again`],
            ['others may write in it', (folder) => chmodSync(folder, 0o770), (folder) => `others may write in the folder, where its keys are: chmod 700 '${folder}'`],
            ['no material, and a database named', (folder) => rmSync(materialIn(folder), { recursive: true }), notWhole('masker/test-secrets.json', 'is not there')],
            ...files.map((file) => [`no ${file}`, (folder: string) => rmSync(materialIn(folder, file)), notWhole(file, 'is not there')] as const),
            ...[CERTIFIED.secrets, CERTIFIED.anchor, CERTIFIED.served].map((file) => [`${file} cut`, rewrite(file, (text) => text.slice(0, text.length / 2)), notWhole(file, 'cannot be read as what it is')] as const),
            ['an anchor of no roots', rewrite(CERTIFIED.anchor, () => '{}'), notWhole(CERTIFIED.anchor, 'cannot be read as what it is')],
            ['no certificate served', rewrite(CERTIFIED.served, () => '{"certificates":[]}'), notWhole(CERTIFIED.served, 'cannot be read as what it is')],
            ['another text served', rewrite(CERTIFIED.served, () => '{"certificates":["TEST"]}'), notWhole(CERTIFIED.served, 'cannot be read as what it is')],
            ['another environment', secretsWith(() => ({ env: 'staging' })), otherKeys],
            ['another maker', secretsWith(() => ({ note: 'the keys of a ceremony' })), otherKeys],
            ['a certificate of a key not there', secretsWith(({ certificates }) => ({ certificates: [...certificates, another.certificates[1]!] })), notWhole(CERTIFIED.secrets, `certifies a key that ${CERTIFIED.secrets} does not hold, ${kidOf(1)}`)],
            ['another\'s certificates served', rewrite(CERTIFIED.served, () => JSON.stringify({ certificates: another.certificates })), notWhole(CERTIFIED.served, `certifies a key that ${CERTIFIED.secrets} does not hold, ${kidOf(0)}`)],
            ['no key in service', secretsWith(({ keys }) => ({ keys: { ...keys, 'reply-sign-p256': keys['reply-sign-p256'].map((key) => ({ ...key, state: 'retired' as const })) } })),
                notWhole(CERTIFIED.secrets, 'holds keys the masker does not start on, masker_key_uncertified: reply-sign-p256 (no key in service): no_key_in_service')],
        ];
        await Promise.all(cases.map(async ([what, change, said]) => {
            const folder = folders.startedAt(NOW - 60 * DAY_S);
            change(folder);
            const was = holds(folder);
            assert.deepEqual(await renewed(folder), { status: 1, stdout: '', stderr: `renew-certificates: ${said(folder)}\n` }, what);
            assert.deepEqual(changed(was, holds(folder)), [], what);
        }));
        const inside = await renewed(join(REPO, 'material'));
        assert.deepEqual([inside.status, /^renew-certificates: no keys to certify in /.test(inside.stderr), existsSync(join(REPO, 'material'))], [1, true, false]);
        assert.throws(() => held(join(REPO, 'a-folder'), process.pid), (error) => error instanceof UpRefused && error.message.startsWith('the folder is in the repository, '));
    } finally {
        start.kill('SIGKILL');
    }
});
