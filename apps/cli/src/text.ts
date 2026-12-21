// The text of a file the CLI reads, a person's or its own -- the question, turn, call or content --file names and the document --document
// names, its configuration, manifest, anchor and state, a document's plan, the record of the keys it issued, and the commands `gb --admin`'s
// shell reads on its stdin -- as UTF-8, one byte-order mark before it read past, as TextDecoder drops one from the stdin and RFC 8259 lets
// a JSON reader: a file an editor wrote with one reads whole. UTF-16 stays unread, every text the CLI reads being UTF-8; a mark past the
// first character is the text's own. THE ONE READER of a file, and THE ONE WRITER of the CLI's: one that does not open, read or write is
// refused by that cause, its caller's refusal of its file -- by what names it, a flag, a setting or its place among the CLI's folders, and
// the system's code alone --, never by its path, which a person's name may stand in, nor by the system's message, which quotes it.

import { readFileSync } from 'node:fs';
import { platformCodeOf } from '../../../packages/sdk/src/client.ts';
import { GenesysBrainError, refusedHere } from '../../../packages/sdk/src/index.ts';

/** `bytes` past one byte-order mark before them, UTF-8's EF BB BF: a file's own bytes, what names it taken of them as its text is. */
export const pastMark = (bytes: Buffer): Buffer => (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? bytes.subarray(3) : bytes);

/** `bytes` read as UTF-8 text, one byte-order mark before them read past. */
export const textOf = (bytes: Buffer): string => pastMark(bytes).toString('utf8');

/** The refusal a file's reader or writer makes of it, given why it does not open, read or write: the system's code, or what it is where it is no file. */
export type FileRefused = (why: string) => GenesysBrainError;

/** Why an open or a read failed, as a refusal says it: the system's code alone (ENOENT, EISDIR, EACCES...), never its message (platformCodeOf). */
export const codeOf = (error: unknown): string => platformCodeOf(error) ?? 'no code';

/** The refusal of a file a flag or a setting names -- `named`, as `the file --file names` -- that does not open or read: file_unreadable. */
export const unreadable = (named: string): FileRefused => (why) => refusedHere('file_unreadable', 'fix_request', 'A file named to the CLI does not open or read',
    `${named} does not open or read: ${why}`);

/** The refusal of a file of the CLI's -- `named`, by its place -- that does not write: file_unwritable, its step the folder made writable. */
export const unwritable = (named: string): FileRefused => (why) => refusedHere('file_unwritable', 'none', 'A file of the CLI\'s could not be written',
    `${named} could not be written: ${why}`);

/**
 * `write` done, a failure of it refused by `refused`, its caller's refusal of its file, by the system's code alone (codeOf); a refusal of the
 * CLI's own the write made -- a cause its caller checks, a name there, a mode not kept -- passed on as it is.
 */
export function written<T>(refused: FileRefused, write: () => T): T {
    try {
        return write();
    } catch (error) {
        if (error instanceof GenesysBrainError) throw error;
        throw refused(codeOf(error));
    }
}

/** A file of the CLI's state folder, by its place: its name there, never the folder's path (profile.ts, placesOf). */
export const inState = (name: string): string => `${name} in the CLI's state folder`;

/**
 * The file at `path` read whole by `read`, or null where `absent` and no file is there (ENOENT); one that does not open or read refused by
 * `refused`, a refusal of the CLI's own the reader made -- a path that opens to `gb --admin`'s stdin -- passed on as it is.
 */
function readWhole(path: string, refused: FileRefused, read: (path: string) => Buffer, absent: boolean): Buffer | null {
    try {
        return read(path);
    } catch (error) {
        if (error instanceof GenesysBrainError) throw error;
        if (absent && codeOf(error) === 'ENOENT') return null;
        throw refused(codeOf(error));
    }
}

/** The file at `path` read whole by `read`, the system's unless given, or refused (readWhole). */
export const readFile = (path: string, refused: FileRefused, read: (path: string) => Buffer = readFileSync): Buffer => readWhole(path, refused, read, false)!;

/** The file at `path` read whole as text (readFile, textOf). */
export const readText = (path: string, refused: FileRefused): string => textOf(readFile(path, refused));

/**
 * The text of the file at `path` read whole by `read`, the system's unless given, or null where no file is there; one that does not open
 * or read for another cause refused (readWhole).
 */
export function readTextIfThere(path: string, refused: FileRefused, read: (path: string) => Buffer = readFileSync): string | null {
    const bytes = readWhole(path, refused, read, true);
    return bytes === null ? null : textOf(bytes);
}
