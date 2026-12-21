// What the step's sealed archives cost a project, by kind: each row's content opened with the world's root and its length read, then the
// bytes its rows hold padded to a multiple of 32 and padded as the masker pads them (services/masker/src/identity/archives.ts), with how
// many lengths each padding shows. Counts only, never a row's content.

import { paddedBytes } from '../../services/masker/src/identity/archives.ts';

/** One kind's rows: how many, their bytes under each padding, and how many distinct lengths each shows. */
export type KindBytes = { readonly rows: number; readonly bytes32: number; readonly bytes: number; readonly lengths32: number; readonly lengths: number };

/** A row's fixed bytes beside its padded content: its version, its nonce and its tag. */
const FIXED = 1 + 12 + 16;

/** The bytes of rows whose contents, length-prefixed, are `contents` bytes long, under the two paddings. */
export function kindBytes(contents: readonly number[]): KindBytes {
    const by32 = contents.map((n) => FIXED + Math.ceil(n / 32) * 32);
    const padded = contents.map((n) => FIXED + paddedBytes(n));
    const sum = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0);
    return { rows: contents.length, bytes32: sum(by32), bytes: sum(padded), lengths32: new Set(by32).size, lengths: new Set(padded).size };
}

/** A content's length as sealArchive pads it: its JSON's UTF-8 bytes and their four-byte prefix. */
export const contentBytes = (content: unknown): number => 4 + Buffer.byteLength(JSON.stringify(content), 'utf8');
