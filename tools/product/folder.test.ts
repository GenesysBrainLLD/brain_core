// What the two commands that take a folder of ./tools/up's share (folder.ts), on folders as a start leaves them (testing/startedFolder.ts): the
// folder held by one run alone; whose keys are made, and which folder is refused for one it lacks; and what a start says of the certificates'
// term, asked at an instant the lesson gives. The commands themselves are up.test.ts's and renew.test.ts's. Needs no server. TEST MATERIAL ONLY.
//
// @lesson -- red where two runs hold one folder, or one that was cut short keeps the next out of it; where new keys are made beside a
// database, or a folder without one of its own is taken for whole; or where a start says nothing, or no command, of an end that is near or
// past.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { VALIDITY_DAYS, provisionDev, renewDev } from '../../services/masker/src/custody/testing/provision.ts';
import { createMaskerLogger } from '../../services/masker/src/log/maskerLogger.ts';
import { CERTIFIED, HANDED_FOR, UpRefused, certifiedIn, certifiedUntil, held, isFirstRun, materialIn, refuseMissing, termSaid, uncertifiedSaid } from './folder.ts';
import { filesOf, startedFolders, type StartedFolders } from './testing/startedFolder.ts';

const REPO = join(import.meta.dirname, '..', '..');
const DAY_S = 86_400;
const TERM_S = VALIDITY_DAYS['ingress-p256'] * DAY_S;
const NOW = Math.floor(Date.now() / 1000);

let folders: StartedFolders;
before(() => { folders = startedFolders(); });
after(() => folders?.close());

test('@lesson a folder is held by one run alone: the mark of a run that is gone is taken away by one of those that read it, and never the one another has made since; the folder is the one\'s that is taking it away, and one cut short as it took it, or as it made its own, keeps nobody out', (t) => {
    const folder = folders.startedAt(NOW);
    const [mark, taking] = [join(folder, 'running'), join(folder, 'running.taking')];
    const [gone, there] = [`${process.pid + 1_000_000}\n1\n`, '4194301\n4194302\n'];
    const marks = () => filesOf(folder).filter((file) => file.startsWith('running')).map((file) => [file, readFileSync(join(folder, file), 'utf8')]);
    const refused = (why: string) => assert.throws(() => held(folder, process.pid), (error) => error instanceof UpRefused && error.message === why);
    // The system's list of processes, asked after a mark is read: the lesson's own, which another run changes the mark within.
    const bin = join(folders.root, 'bin');
    mkdirSync(bin);
    const listing = (then: string) => writeFileSync(join(bin, 'ps'), `#!/bin/sh\n${then}\necho '4194301 node tools/product/up.ts'\n`, { mode: 0o755 });
    const path = process.env.PATH;
    t.after(() => { process.env.PATH = path; });
    process.env.PATH = `${bin}${delimiter}${path}`;
    // The moment a run gives another to write the mark it has made: the lesson's own too, taken by what the other does in it.
    const waits = (then: () => void) => t.mock.method(Atomics, 'wait', () => { then(); return 'timed-out' as const; }).mock;

    writeFileSync(mark, gone);
    listing(`printf '4194301\\n4194302\\n' > '${mark}.made' && mv '${mark}.made' '${mark}'`);
    refused('the folder is another run\'s, process 4194301\'s');
    assert.deepEqual(marks(), [['running', there]], 'the other\'s mark, as it made it');

    listing('');
    writeFileSync(mark, gone);
    writeFileSync(taking, there);
    refused('the folder is another run\'s, process 4194301\'s');
    assert.deepEqual(marks(), [['running', gone], ['running.taking', there]], 'left to the one that is at it');

    const written = waits(() => writeFileSync(mark, there));
    rmSync(taking);
    writeFileSync(mark, '');
    refused('the folder is another run\'s, process 4194301\'s');
    assert.equal(written.callCount(), 1, 'a mark its run had made and not written yet');
    const never = waits(() => {});
    for (const [asked, ...left] of [[0, gone, gone], [0, gone, gone, gone], [10, ''], [10, gone, ''], [0, null, gone]] as const) {
        never.resetCalls();
        left.forEach((named, index) => { if (named !== null) writeFileSync(mark + '.taking'.repeat(index), named); });
        held(folder, process.pid).free();
        assert.deepEqual([filesOf(folder), never.callCount()], [folders.files, asked], JSON.stringify(left));
    }

    // Marks of runs that are gone, one after the other: none of them the one that was read.
    writeFileSync(mark, gone);
    listing(`echo $$ >> '${mark}'`);
    refused('other runs take the folder and leave it, one after the other: run again once they have ended');
    assert.deepEqual(marks().map(([file]) => file), ['running']);
    rmSync(mark);

    // What a renewal cut short was writing goes once the folder is held, by a start as by a renewal; a file of its person's own stays.
    for (const file of Object.values(CERTIFIED)) writeFileSync(`${materialIn(folder, file)}.renewing`, 'TEST');
    writeFileSync(join(folder, 'running.log'), 'their own');
    const { free } = held(folder, 4194301);
    assert.deepEqual([filesOf(folder), readFileSync(mark, 'utf8')], [[...folders.files, 'running', 'running.log'].sort(), `4194301\n${process.pid}\n`]);
    free();
    assert.ok(!existsSync(mark));
});

test('@lesson keys are made for a folder that has none and names no database, and for no other; a folder that lacks one is refused by its name, those of a double where the double stands', () => {
    const empty = join(folders.root, 'empty');
    mkdirSync(empty);
    assert.deepEqual([isFirstRun(empty), isFirstRun(join(empty, 'not there'))], [true, true]);
    mkdirSync(join(empty, 'material.making'));
    assert.equal(isFirstRun(empty), true, 'a first run cut short');
    for (const name of ['database', 'database-url', 'material']) {
        const folder = join(folders.root, `with ${name}`);
        mkdirSync(folder);
        writeFileSync(join(folder, name), '');
        assert.equal(isFirstRun(folder), false, name);
    }
    // What the doubles read of the material, and what of it they have the core and the masker given (testing/doubles.ts), without which none starts.
    const handed = { identity: ['core/identity-client-secret', 'provider/person.json', 'localhost/provider.pem', 'localhost/provider.key'], models: ['core/models-key'] };
    for (const [double, files] of Object.entries(handed) as ReadonlyArray<readonly [keyof typeof handed, readonly string[]]>) {
        for (const file of files) {
            const folder = folders.startedAt(NOW);
            rmSync(materialIn(folder, file));
            assert.doesNotThrow(() => certifiedIn(folder), 'a start with no double hands it to nothing');
            assert.throws(() => refuseMissing(folder, HANDED_FOR[double]), (error) => error instanceof UpRefused && error.message.startsWith(`the folder's material is not as ./tools/up made it: ${materialIn(folder, file)} is not there. `), file);
        }
    }
    const without = folders.startedAt(NOW);
    for (const file of ['recovery/test-recovery-key.json', 'masker/test-backup.jwe']) rmSync(materialIn(without, file));
    assert.doesNotThrow(() => certifiedIn(without), 'what no process of a start reads may be kept elsewhere');
    rmSync(materialIn(without, 'localhost/ca.pem'));
    assert.doesNotThrow(() => { certifiedIn(without); refuseMissing(without, [...HANDED_FOR.identity, ...HANDED_FOR.models]); }, 'a product that comes up is not kept from it');
});

test('@lesson until when the certificates hold is the first end of a key in service, by its last certificate, in the masker\'s file or in what the core serves', () => {
    const [early, late] = [NOW + 10 * DAY_S, NOW + 20 * DAY_S];
    const { secrets } = certifiedIn(folders.startedAt(NOW));
    const at = (now: number) => renewDev({ secrets: { ...secrets, certificates: [] }, anchor: { principal: [], recovery: [] }, served: [] }, { now });
    const [first, second] = [at(early - TERM_S), at(late - TERM_S)];
    assert.deepEqual([certifiedUntil(first), certifiedUntil(second)], [early, late]);
    assert.equal(certifiedUntil({ ...second, secrets: first.secrets }), early, 'the masker\'s end first');
    assert.equal(certifiedUntil({ ...second, served: first.served }), early, 'the core\'s end first');
    const both = [...second.served, ...first.served];
    assert.equal(certifiedUntil({ ...second, secrets: { ...second.secrets, certificates: both }, served: both }), late, 'one that ended beside one that holds');
    assert.equal(certifiedUntil({ ...second, served: [second.served[0]!, first.served[1]!] }), early, 'either key\'s');
    assert.equal(certifiedUntil({ ...second, served: [second.served[0]!] }), late, 'a key without one, which the masker or its clients refuse, has no end');
    const another = provisionDev({ now: early - TERM_S - DAY_S }).secrets;
    const retired = { ...second.secrets, keys: { ...second.secrets.keys, 'ingress-p256': [...second.secrets.keys['ingress-p256'], { ...another.keys['ingress-p256'][0]!, state: 'retired' as const }] }, certificates: [...second.served, another.certificates[0]!] };
    assert.equal(certifiedUntil({ ...second, secrets: retired }), late, 'a retired key\'s asks nothing');
});

test('@lesson what a start says of the term, at an instant: until when, and the command that renews; a warning from two weeks before; past the end, that nothing starts and that nothing is lost. And what it adds to the masker\'s own refusal, by its reason', () => {
    const until = Date.UTC(2027, 2, 22, 9, 5, 7) / 1000;
    const renewal = `${join(REPO, 'tools', 'renew-certificates')} '/a home/up'`;
    const says = (now: number) => termSaid('/a home/up', until, now);
    const holding = `the masker's certificates hold until 2027-03-22 at 09:05:07 UTC, and the product stops then: before that day, stop it, with Ctrl-C, and run ${renewal}`;
    const warning = `WARNING: the masker's certificates end on 2027-03-22 at 09:05:07 UTC, within two weeks, and the product stops then: stop it, with Ctrl-C, run ${renewal}, and start it again`;
    const ended = `the masker's certificates ended on 2027-03-22 at 09:05:07 UTC, and nothing starts on them; all that the folder and its database hold is there: run ${renewal}, then start it again`;
    assert.deepEqual([until - TERM_S, until - 14 * DAY_S - 1, until - 14 * DAY_S, until - 1, until, until + 400 * DAY_S].map(says), [holding, holding, warning, warning, ended, ended]);

    const lines: string[] = [];
    const logger = createMaskerLogger({ sink: { write: (line: string) => lines.push(line) } });
    const kid = provisionDev({ now: NOW }).secrets.replySigner;
    const line = (write: () => void) => { write(); return lines.at(-1)!.trimEnd(); };
    const stopped = (reason: 'anchor_expired' | 'anchor_not_yet_valid' | 'anchor_root_unknown') => line(() => logger.process('ALERT', 'masker_certificates_failed', { use: 'reply-sign-p256', kid, reason }));
    const refused = (reason: 'anchor_expired' | 'no_certificate') => line(() => logger.process('CRITICAL', 'masker_start_refused', { refusal: 'masker_key_uncertified', use: 'reply-sign-p256', kid, reason }));
    const asks = (said: string) => uncertifiedSaid('/a home/up', until, said);
    assert.deepEqual([stopped('anchor_expired'), refused('anchor_expired')].map(asks), [ended, ended]);
    assert.equal(asks(stopped('anchor_not_yet_valid')), `the masker's certificates begin on a later day than this machine's clock says: set the clock right or, where it is right, run ${renewal}; then start it again`);
    for (const [said, reason] of [[stopped('anchor_root_unknown'), 'anchor_root_unknown'], [refused('no_certificate'), 'no_certificate']] as const) {
        assert.equal(asks(said), `the masker's certificates are not those of its keys and its anchor (${reason}): run ${renewal}, then start it again`);
    }
    for (const other of [line(() => logger.process('CRITICAL', 'masker_start_refused', { refusal: 'anchor_refused' })), line(() => logger.process('INFO', 'masker_started', { env: 'dev', port: 1 })), 'masker_key_uncertified']) assert.equal(asks(other), null);
});
