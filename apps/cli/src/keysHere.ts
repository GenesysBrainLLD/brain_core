// The keys this machine's CLI issued -- under any profile, to the keychain or to a file -- in one record for the machine, in the CLI's
// state folder (profile.ts, placesOf), which `gb keys adopt` reads to warn when its destination is this machine's keychain and the old
// key was issued here: by default the old private key stays on the machine that issued it, and whoever held it there reaches the new
// item too. The machine and not the profile: two profiles share the user's keychain and every file of the user's. Issued and not "stored
// in the keychain": a key's file on this machine is reached as well.
//
// ONE LINE A KEY, APPENDED: each issue writes its line with one write to the file opened O_APPEND, which the system puts whole at the
// file's end whatever another run appends beside it, where a record read, changed and written back would lose the keys written in
// between; the record is read whole as text (text.ts). A line that does not parse -- a run cut in its write -- is skipped: a record lost
// is a warning not given, never a command refused. No secret is recorded: the key's id, its profile, and the store its secret went to.

import { closeSync, constants, mkdirSync, openSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { refusedHere } from '../../../packages/sdk/src/index.ts';
import type { Places } from './profile.ts';
import { inState, readTextIfThere, unwritable, written } from './text.ts';

/** The record's file, in the CLI's state folder. */
export const KEYS_ISSUED = 'keys-issued.jsonl';

/** A key this machine issued: its id, the profile it was issued under, and the store its secret went to, the item's name or the file's path. */
export type KeyIssued = { readonly keyId: string; readonly profile: string; readonly store: 'keychain' | 'file-0600'; readonly location: string };

const isKeyIssued = (value: unknown): value is KeyIssued & { readonly format: string } => {
    const v = value as Record<string, unknown> | null;
    return v !== null && typeof v === 'object' && v.format === 'gb-key-issued/1' && typeof v.keyId === 'string' && typeof v.profile === 'string'
        && (v.store === 'keychain' || v.store === 'file-0600') && typeof v.location === 'string';
};

/** A key issued here, recorded: its line appended to the machine's record with one write. */
export function recordKeyIssued(places: Places, issued: KeyIssued): void {
    // Each record begins on a line of its own: a line an earlier run tore -- cut in its write, its newline never written -- would take the
    // next record into it otherwise, and both would be lost. A write that does not put the whole line is said.
    const line = Buffer.from(`\n${JSON.stringify({ format: 'gb-key-issued/1', keyId: issued.keyId, profile: issued.profile, store: issued.store, location: issued.location })}\n`, 'utf8');
    written(unwritable(inState(KEYS_ISSUED)), () => {
        mkdirSync(places.state, { recursive: true, mode: 0o700 });
        const fd = openSync(join(places.state, KEYS_ISSUED), constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT, 0o600);
        try {
            const put = writeSync(fd, line);
            if (put !== line.length) throw refusedHere('keys_record_torn', 'none', 'This machine\'s record of the keys it issued took part of a line', `${put} of ${line.length} bytes`);
        } finally {
            closeSync(fd);
        }
    });
}

/** Every key this machine recorded, in the order issued; none before the first. */
export function keysIssued(places: Places): readonly KeyIssued[] {
    const text = readTextIfThere(join(places.state, KEYS_ISSUED), (why) => refusedHere('keys_record_unreadable', 'none', 'This machine\'s record of the keys it issued could not be read',
        `${inState(KEYS_ISSUED)} does not open or read: ${why}`));
    if (text === null) return [];
    const issued: KeyIssued[] = [];
    for (const line of text.split('\n')) {
        let record: unknown;
        try {
            record = JSON.parse(line);
        } catch {
            continue;
        }
        if (isKeyIssued(record)) issued.push({ keyId: record.keyId, profile: record.profile, store: record.store, location: record.location });
    }
    return issued;
}

/** The record of `keyId`, if this machine issued it: the last line that names it. */
export function keyIssuedHere(places: Places, keyId: string): KeyIssued | null {
    return keysIssued(places).findLast((key) => key.keyId === keyId) ?? null;
}
