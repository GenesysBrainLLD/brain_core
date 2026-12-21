// The machine's record of the keys its CLI issued (apps/cli/src/keysHere.ts), held apart from the adoption that reads it: 18 processes
// that append at once, released together by the test -- each waits for its line on its stdin, so the writes meet, where a record read,
// changed and written back would lose the keys written in between --, every key read back; a line cut in its write skipped, a key's last
// line the one read, no record before the first issue, the file at 0600; a record an editor saved with a byte-order mark read whole.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { KEYS_ISSUED, keyIssuedHere, keysIssued, recordKeyIssued } from '../../apps/cli/src/keysHere.ts';
import { REPO } from './testing/world.ts';

/** A place of the CLI's of the test's own: its state folder in a new folder, removed at the end. */
function places(t: { after(fn: () => void): void }): { readonly config: string; readonly state: string } {
    const dir = mkdtempSync(join(tmpdir(), 'gb-keys-record-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    return { config: join(dir, 'config'), state: join(dir, 'state') };
}

test('18 processes that record a key at once, released together: every key recorded, each line whole', async (t) => {
    const where = places(t);
    const dir = join(where.state, '..');
    const writer = join(dir, 'writer.mjs');
    writeFileSync(writer, `import { recordKeyIssued } from ${JSON.stringify(join(REPO, 'apps', 'cli', 'src', 'keysHere.ts'))};\n`
        + 'const [state, keyId] = process.argv.slice(2);\n'
        + "process.stdin.once('data', () => { recordKeyIssued({ config: '', state }, { keyId, profile: 'default', store: 'file-0600', location: `/TEST/${keyId}.env` }); process.exit(0); });\n"
        + "process.stdout.write('ready\\n');\n");
    const keyIds = Array.from({ length: 18 }, (_, i) => `key_TEST${String(i).padStart(20, '0')}`);
    const children = keyIds.map((keyId) => {
        const child = spawn(process.execPath, [writer, where.state, keyId], { stdio: ['pipe', 'pipe', 'inherit'] });
        t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL'); });
        return child;
    });
    // Each ready, waiting on its stdin; then released at once.
    await Promise.all(children.map((child) => new Promise<void>((resolve) => { child.stdout.once('data', () => resolve()); })));
    const ended = Promise.all(children.map((child) => new Promise<number | null>((resolve) => { child.on('close', (code) => resolve(code)); })));
    for (const child of children) child.stdin.write('go\n');
    assert.deepEqual(await ended, keyIds.map(() => 0));
    const recorded = keysIssued(where);
    assert.deepEqual(recorded.map((k) => k.keyId).sort(), [...keyIds].sort(), 'every key recorded');
    for (const key of recorded) assert.deepEqual(key, { keyId: key.keyId, profile: 'default', store: 'file-0600', location: `/TEST/${key.keyId}.env` });
});

test('the record read: none before the first issue; a key\'s last line the one read; a line cut in its write skipped; the file at 0600', (t) => {
    const where = places(t);
    assert.deepEqual(keysIssued(where), [], 'no record before the first issue');
    assert.equal(keyIssuedHere(where, 'key_TEST'), null);
    recordKeyIssued(where, { keyId: 'key_TEST', profile: 'default', store: 'keychain', location: 'genesysbrain/default/key/prj_TEST/app_TEST' });
    recordKeyIssued(where, { keyId: 'key_OTHER', profile: 'other', store: 'file-0600', location: '/TEST/other.env' });
    assert.equal(statSync(join(where.state, KEYS_ISSUED)).mode & 0o777, 0o600);
    // A run cut in its write leaves a line that does not parse, and a line of another form: both skipped, the rest read.
    appendFileSync(join(where.state, KEYS_ISSUED), '{"format":"gb-key-issued/1","keyId":"key_CUT","prof\n{"format":"another/1","keyId":"key_TEST"}\n');
    recordKeyIssued(where, { keyId: 'key_TEST', profile: 'other', store: 'file-0600', location: '/TEST/again.env' });
    assert.deepEqual(keysIssued(where).map((k) => k.keyId), ['key_TEST', 'key_OTHER', 'key_TEST']);
    assert.deepEqual(keyIssuedHere(where, 'key_TEST'), { keyId: 'key_TEST', profile: 'other', store: 'file-0600', location: '/TEST/again.env' }, 'the last line of a key');
    assert.equal(keyIssuedHere(where, 'key_CUT'), null);
    // A line torn with no newline -- a run cut before it ended its line -- takes nothing of the next record, which begins on its own.
    appendFileSync(join(where.state, KEYS_ISSUED), '{"format":"gb-key-issued/1","keyId":"key_TORN","prof');
    recordKeyIssued(where, { keyId: 'key_AFTER', profile: 'default', store: 'file-0600', location: '/TEST/after.env' });
    assert.deepEqual(keyIssuedHere(where, 'key_AFTER'), { keyId: 'key_AFTER', profile: 'default', store: 'file-0600', location: '/TEST/after.env' }, 'the record after a torn line');
    assert.equal(keyIssuedHere(where, 'key_TORN'), null);
});

// @lesson -- red with the record read keeping its byte-order mark (apps/cli/src/keysHere.ts, keysIssued; apps/cli/src/text.ts, readText): a
// record an editor saved with one lost the key on its first line, and `gb keys adopt` warned of no key issued here.
test('@lesson a record written with a byte-order mark before its first key is read whole, that key among the rest', (t) => {
    const where = places(t);
    mkdirSync(where.state, { recursive: true, mode: 0o700 });
    const line = (keyId: string) => JSON.stringify({ format: 'gb-key-issued/1', keyId, profile: 'default', store: 'file-0600', location: `/TEST/${keyId}.env` });
    writeFileSync(join(where.state, KEYS_ISSUED), `\uFEFF${line('key_FIRST')}\n${line('key_SECOND')}\n`, { mode: 0o600 });
    assert.deepEqual(keysIssued(where).map((k) => k.keyId), ['key_FIRST', 'key_SECOND']);
    assert.deepEqual(keyIssuedHere(where, 'key_FIRST'), { keyId: 'key_FIRST', profile: 'default', store: 'file-0600', location: '/TEST/key_FIRST.env' });
});
