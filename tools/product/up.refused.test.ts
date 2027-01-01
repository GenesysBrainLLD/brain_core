// What ./tools/up refuses, each run ending by itself with its reason and what to do of it, and leaving nothing of its own: a command line
// that is none, a settings' file others may read, a folder others may write in; an environment that lacks what a process needs; a folder
// that lacks a key, or whose certificates have ended or are not its anchor's, each with the command that renews them; a file of the folder's
// that it may not read, and a disk that fills as it writes one; and a folder whose mark says that a run may be there. On the folder one
// start leaves, on the NER's double and the judge's (testing/upWorld.ts). Needs a server: DATABASE_URL, or the pinned one (tools/db-up).
// TEST MATERIAL ONLY.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { EVERY_MODEL } from '../../packages/model-client/src/testing/models.ts';
import { CORE_SETTINGS, IDENTITY_SETTINGS } from '../../services/core/src/process/names.ts';
import { provisionDev } from '../../services/masker/src/custody/testing/provision.ts';
import { MASKER_ENV } from '../../services/masker/src/server/compose.ts';
import { REPO } from '../clients/testing/world.ts';
import { DATABASE_NAME_VARIABLE } from './database.ts';
import { CUT_SHORT, type CutShort } from './testing/cutShort.ts';
import { renewMaterial } from './testing/material.ts';
import { KEPT, WAITS, inShell, upWorld, type UpWorld } from './testing/upWorld.ts';

let world: UpWorld;
before(async () => { world = await upWorld(); });
after(async () => { await world?.close(); });

test('the folder of the lessons below, as a start told to stop leaves it', WAITS, async (t) => {
    const { environment, turnedOn, quiet } = world;
    const first = turnedOn(t, environment);
    await first.until(/^up: Ctrl-C ends all of it; the next run finds it$/m);
    process.kill(first.pid, 'SIGTERM');
    await quiet(t, 'told to stop', first, 0, /^up: the database \S+ on \S+, made$/m);
});

test('refused before anything is started: no folder, or another command line; a settings\' file within others\' reach, or none where it is named; a folder in the repository, a file, and a folder others may write in', WAITS, async (t) => {
    const { root, folder, settings, environment, turnedOn, quiet } = world;
    await Promise.all([[], [''], ['--settings'], [folder, '--settings'], [folder, '--settings', ''], [folder, 'more', settings], [folder, '--settings', settings, 'more']]
        .map((argv) => quiet(t, argv.join(' '), turnedOn(t, environment, argv), 2, /^usage: tools\/up <folder> \[--settings <file>\]\n$/)));
    chmodSync(settings, 0o644);
    await quiet(t, 'a settings\' file within others\' reach', turnedOn(t, environment), 1, /^up: \S+\/settings is within another user's reach: chmod 600 it, as its owner\n$/);
    rmSync(settings);
    await quiet(t, 'no settings\' file where it is named', turnedOn(t, environment), 1, /^up: \S+\/settings cannot be read\n$/);
    writeFileSync(settings, '', { mode: 0o600 });
    symlinkSync(REPO, join(root, 'a-link'));
    await quiet(t, 'a folder of the repository\'s', turnedOn(t, environment, [join(root, 'a-link', '..a-folder')]), 1, /^up: the folder is in the repository, /);
    assert.ok(!existsSync(join(REPO, '..a-folder')));
    await quiet(t, 'a file for a folder', turnedOn(t, environment, [settings]), 1, /^up: the folder cannot be made, or written in: EEXIST: give a folder, or the path of one where it can be made, then run this again\n$/);
    const open = join(root, 'open');
    mkdirSync(open);
    chmodSync(open, 0o770);
    await quiet(t, 'a folder others may write in', turnedOn(t, environment, [open]), 1, /^up: others may write in the folder, where its keys are: chmod 700 \S+\n$/);
});

test('refused by what the environment lacks: an identity provider named in part, by the API, by the setting missing; no NER or no judge, or one that ends as it starts; a path too long for a model\'s socket; and a name that is no database\'s, which the folder does not keep', WAITS, async (t) => {
    const { root, folder, settings, environment, turnedOn, quiet } = world;
    // Its file names the models: no double is started of what is named, in whole or in part, and nothing is asked of what the folder holds
    // for one.
    const keyFile = join(root, 'models-key');
    writeFileSync(keyFile, 'TEST-key-of-the-file\n', { mode: 0o600 });
    writeFileSync(settings, Object.entries({ ...EVERY_MODEL, [CORE_SETTINGS.modelKeyFile]: keyFile }).map(([name, value]) => `${name}=${value}\n`).join(''), { mode: 0o600 });
    const doubles = ['provider/person.json', 'core/models-key'].map((file) => join(folder, 'material', file));
    for (const file of doubles) renameSync(file, `${file}.away`);
    const inPart = turnedOn(t, { ...environment, [IDENTITY_SETTINGS.issuer]: 'https://issuer.example' });
    await inPart.ended;
    for (const file of doubles) renameSync(`${file}.away`, file);
    await quiet(t, 'the identity provider named in part', inPart, 1,
        new RegExp(`^api .*"message":"core_start_refused".*"setting":"${IDENTITY_SETTINGS.audience}","reason":"missing"[^]*^up: api ended as it started: exit 1$`, 'm'));
    // Which of the two holds of each, by its line: one that said of what is named what would hold were it not would leave that to a guess.
    const [identity, models, ...others] = inPart.text().match(/^up: the (?:identity provider|models|release's destination): .*$/gm) ?? [];
    assert.deepEqual([identity, others], [`up: the identity provider: yours, as ${IDENTITY_SETTINGS.issuer} says`, ['up: the release\'s destination: none, a search\'s mark refused']], 'what holds of each, and no more');
    assert.match(models ?? '', /^up: the models: yours, as (?:[A-Z_]+, )+OPENAI_API_KEY_FILE says$/);
    writeFileSync(settings, '', { mode: 0o600 });
    const ner = { ...environment, [MASKER_ENV.nerSocket]: '' };
    const weights = join(root, 'weights');
    for (const [what, given, said] of [
        ['a NER that ends as it starts', { GB_NER_PYTHON: '/usr/bin/false', GB_NER_WEIGHTS: weights }, /^up: ner ended as it started: exit 1$/m],
        ['no NER', {}, /^up: no NER: give GB_NER_PYTHON/],
        ['no interpreter there', { GB_NER_PYTHON: join(root, 'none'), GB_NER_WEIGHTS: weights }, /^up: GB_NER_PYTHON names no file: /],
        ['no weights there', { GB_NER_PYTHON: '/usr/bin/false', GB_NER_WEIGHTS: root }, /^up: GB_NER_WEIGHTS lacks config\.json: /],
    ] as const) await quiet(t, what, turnedOn(t, { ...ner, ...given }), 1, said);
    const judge = { ...environment, [MASKER_ENV.judgeSocket]: '' };
    const judgeWeights = join(root, 'judge-weights');
    for (const [what, given, said] of [
        ['a judge that ends as it starts', { GB_JUDGE_PYTHON: '/usr/bin/false', GB_JUDGE_WEIGHTS: judgeWeights }, /^up: judge ended as it started: exit 1$/m],
        ['no judge', {}, /^up: no judge: give GB_JUDGE_PYTHON, its runtime's interpreter, and GB_JUDGE_WEIGHTS, its weights' folder, or GENESYSBRAIN_MASKER_JUDGE_SOCKET and GENESYSBRAIN_MASKER_JUDGE_RUNTIME$/m],
        ['no interpreter of the judge\'s there', { GB_JUDGE_PYTHON: join(root, 'none'), GB_JUDGE_WEIGHTS: judgeWeights }, /^up: GB_JUDGE_PYTHON names no file: /],
        ['no weights of the judge\'s there', { GB_JUDGE_PYTHON: '/usr/bin/false', GB_JUDGE_WEIGHTS: root },
            /^up: GB_JUDGE_WEIGHTS lacks \.gitattributes: \.\/tools\/node tools\/gold\/weights\.ts fetch <folder> services\/masker\/judge-runtime\/model\.json brings the weights$/m],
    ] as const) await quiet(t, what, turnedOn(t, { ...judge, ...given }), 1, said);
    // Another folder, of a first run cut short: a name that is no database's, which it is not left with, then a path no socket takes.
    const at = (name: string) => [join(root, name), '--settings', settings];
    mkdirSync(join(root, 'other', 'material.making'), { recursive: true });
    await Promise.all(([
        ['a name that is no database\'s', at('other'), { [DATABASE_NAME_VARIABLE]: 'No-Name' }, /^up: the database's name is lower case letters/],
        ['a path too long', at('x'.repeat(100)), { [MASKER_ENV.nerSocket]: '', GB_NER_PYTHON: '/usr/bin/false', GB_NER_WEIGHTS: weights }, /^up: the folder's path is too long for the NER's socket: 97 bytes at most$/m],
        ['a path too long for the judge\'s socket', at('y'.repeat(100)), { [MASKER_ENV.judgeSocket]: '', GB_JUDGE_PYTHON: '/usr/bin/false', GB_JUDGE_WEIGHTS: judgeWeights },
            /^up: the folder's path is too long for the judge's socket: 95 bytes at most$/m],
    ] as const).map(([what, argv, given, said]) => quiet(t, what, turnedOn(t, { ...environment, ...given }, argv), 1, said)));
    assert.deepEqual(readdirSync(join(root, 'other')), ['material']);
});

test('refused by what the folder lacks: its material gone, or a file of it, no key made in its place; its certificates ended, or not its anchor\'s, each with the command that renews them, as a shell takes it', WAITS, async (t) => {
    const { root, folder, environment, turnedOn, quiet, kept } = world;
    // Its material gone, or a file of it: refused by the file and what to do, no key made in its place, and nothing started.
    const [material, away] = [join(folder, 'material'), join(root, 'away')];
    const lacks = (file: string) => `up: the folder's material is not as ./tools/up made it: ${join(material, file)} is not there. Its keys alone open what the folder's database holds, so none are made anew: put ${material} back from the `
        + 'latest copy of the folder, then make its core/ticket-key anew, as docs/guide/install-mac.md says; a new installation takes another folder\n';
    renameSync(material, away);
    const emptied = turnedOn(t, environment);
    assert.deepEqual([(await emptied.ended).code, emptied.text(), existsSync(material), kept()], [1, lacks('masker/test-secrets.json'), false, KEPT]);
    renameSync(away, material);
    for (const file of ['core/owner-key', 'provider/person.json', 'core/models-key']) {
        renameSync(join(material, file), away);
        const short = turnedOn(t, environment);
        const { code } = await short.ended;
        const text = short.text();
        renameSync(away, join(material, file));
        assert.deepEqual([code, text.replace(/^up: the (database|identity provider|models|release's destination)[ :].*\n/gm, ''), existsSync(join(material, file))], [1, lacks(file), true]);
    }
    // Its certificates ended: refused before anything is started, by the day and the command that renews them, which gives them their term.
    const now = () => Math.floor(Date.now() / 1000);
    renewMaterial(folder, now() - 91 * 86_400);
    const over = turnedOn(t, environment);
    assert.equal((await over.ended).code, 1);
    const [, renewal] = /^up: the masker's certificates ended on \d{4}-\d\d-\d\d at [\d:]{8} UTC, and nothing starts on them; all that the folder and its database hold is there: run (.+), then start it again\n$/.exec(over.text()) as unknown as [string, string];
    assert.equal((await inShell(renewal)).code, 0, over.text());
    // An anchor of another folder's, which the masker refuses: what it says is told with what to do of it.
    const anchor = join(material, 'masker', 'test-anchor.json');
    const own = readFileSync(anchor);
    writeFileSync(anchor, JSON.stringify(provisionDev({ now: now() }).anchor));
    await quiet(t, 'another\'s anchor', turnedOn(t, environment), 1,
        /^masker .*"refusal":"masker_key_uncertified".*"reason":"anchor_root_unknown"[^]*^up: masker ended as it started: exit 1; the masker's certificates are not those of its keys and its anchor \(anchor_root_unknown\): run .+, then start it again$/m);
    writeFileSync(anchor, own);
});

test('refused by a file of the folder\'s that the command may not read, by its path and what opens it, and by a disk that fills as a file is written, its own or a first run\'s keys: one line each, no stack, and the folder as it was; once that is done, it starts', WAITS, async (t) => {
    const { root, folder, settings, environment, turnedOn, quiet, kept } = world;
    const lines = (text: string) => text.replace(/^up: the (database|identity provider|models|release's destination)[ :].*\n/gm, '');
    const ports = readFileSync(join(folder, 'ports.json'), 'utf8');
    if (process.getuid?.() !== 0) {
        for (const file of ['database', 'database-url', 'ports.json', 'material/masker/test-secrets.json', 'material/channel/masker.key', 'material/localhost/provider.key']) {
            chmodSync(join(folder, file), 0);
            const closed = turnedOn(t, environment);
            // One that came up all the same is told to stop: it ends by its own word, which is not the one below.
            void closed.until(/^up: Ctrl-C ends all of it; the next run finds it$/m).then(() => process.kill(closed.pid, 'SIGTERM'), () => {});
            const { code } = await closed.ended;
            assert.deepEqual([code, lines(closed.text()), kept()], [1, `up: ${join(folder, file)} cannot be read or written: EACCES: chmod -R u+rwX '${folder}', as the folder's owner, then run this again\n`, KEPT], file);
            assert.equal((await inShell(`chmod -R u+rwX '${folder}'`)).code, 0);
        }
    }
    // What the keeper writes of a folder that has come up: its marks, the number of the database's step, then its ports, and their move.
    const filling = (at: number, argv?: readonly string[]) => {
        const cut: CutShort = { at, how: 'full', log: join(root, `filling-${at}.log`) };
        return turnedOn(t, { ...environment, NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(join(import.meta.dirname, 'testing', 'cutShort.ts')).href}`.trim(), [CUT_SHORT]: JSON.stringify(cut) }, argv);
    };
    const FULL = 'up: the disk is full, and nothing can be written in the folder: make room, then run this again\n';
    for (const [at, change] of [[4, 'write running'], [5, 'write ports.json.making'], [6, 'move ports.json']] as const) {
        const full = filling(at);
        const { code } = await full.ended;
        assert.ok(readFileSync(join(root, `filling-${at}.log`), 'utf8').includes(`${change.split(' ')[0]} ${join(folder, change.split(' ')[1]!)}\n`), change);
        assert.deepEqual([code, lines(full.text()), kept(), readFileSync(join(folder, 'ports.json'), 'utf8')], [1, FULL, KEPT, ports], change);
    }
    const first = filling(5, [join(root, 'a first run'), '--settings', settings]);
    assert.deepEqual([(await first.ended).code, first.text(), readdirSync(join(root, 'a first run'))], [1, FULL, ['material.making']]);
    const again = turnedOn(t, environment);
    await again.until(/^up: Ctrl-C ends all of it; the next run finds it$/m);
    if (process.getuid?.() === 0) return;
    // The folder closed while it is on, as it ends: what it held of its own is not taken away, and it says so as it does of any file.
    chmodSync(folder, 0o500);
    process.kill(again.pid, 'SIGTERM');
    const { code: closing } = await again.ended;
    chmodSync(folder, 0o700);
    const last = again.text().trimEnd().split('\n').at(-1);
    assert.deepEqual([closing, last], [1, `up: ${join(folder, 'running')} cannot be read or written: EACCES: chmod -R u+rwX '${folder}', as the folder's owner, then run this again`]);
    await quiet(t, 'the next', turnedOn(t, environment, [folder, '--settings', join(root, 'none')]), 1, /^up: \S+\/none cannot be read\n$/);
});

test('refused by the folder\'s mark, which is left as it is: a process that a killed run left, by its number and how to tell that it is this folder\'s; a mark that cannot be read; and any mark, where the system does not list its processes', WAITS, async (t) => {
    const { root, folder, environment, turnedOn } = world;
    const running = join(folder, 'running');
    const byHand = `make sure that no product runs on the folder, in any terminal, then remove '${running}', and run this again`;
    const refused = async (said: string, given: Readonly<Record<string, string>> = {}) => {
        const run = turnedOn(t, { ...environment, ...given });
        assert.deepEqual([(await run.ended).code, run.text()], [1, `up: ${said}\n`]);
    };
    // One of its own, by what its environment holds of the folder, as each process of the product's holds it, and one of another's.
    const [left, another] = [folder, root].map((of) => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1_000)', 'services/core/src/process/'], { env: { ...process.env, [CORE_SETTINGS.databaseUrlFile]: join(of, 'database-url') } })) as [ReturnType<typeof spawn>, ReturnType<typeof spawn>];
    t.after(() => { left.kill('SIGKILL'); another.kill('SIGKILL'); });
    const mark = `${process.pid + 1_000_000}\n1\n${left.pid}\n${another.pid}\n`;
    writeFileSync(running, mark);
    const killed = turnedOn(t, environment);
    assert.equal((await killed.ended).code, 1);
    // The two in the order the system lists them.
    const [, pids = ''] = /^up: a run of the folder was killed, and processes it named are there still: (\d+ \d+)\. /.exec(killed.text()) ?? [];
    assert.deepEqual(pids.split(' ').sort(), [left.pid, another.pid].map(String).sort(), killed.text());
    const shows = `ps eww ${pids}`;
    assert.equal(killed.text(), `up: a run of the folder was killed, and processes it named are there still: ${pids}. ${shows} prints this folder's path beside each that is its own: kill those, and run this again; `
        + `where it prints it beside none, other runs took their numbers: ${byHand}\n`);
    const lines = (await inShell(shows)).text.split('\n').filter((line) => line.includes(folder));
    assert.deepEqual(lines.map((line) => Number.parseInt(line, 10)), [left.pid]);
    // Its list tells nothing: no more of who is there than where it has none.
    const bin = join(root, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'ps'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    await refused(`ps does not list what runs on this machine, so nothing tells whether a product runs on the folder: once it does, run this again; or ${byHand}`, { PATH: `${bin}${delimiter}${process.env.PATH}` });
    assert.equal(readFileSync(running, 'utf8'), mark);
    rmSync(running);
    mkdirSync(running);
    await refused(`the folder's mark cannot be made or read: ${byHand}`);
    rmSync(running, { recursive: true });
});
