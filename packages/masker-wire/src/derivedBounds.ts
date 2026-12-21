// The measures derived.mask holds a call to, one copy for both sides: the masker refuses a call past them (services/masker/src/calls/
// derivedMask.ts, bound and sourceBound), and the core packs what it sends within them (services/core/src/ingest/document/records.ts,
// services/core/src/ingest/document/derivedWrite.ts, services/core/src/answer/source.ts), counting the very strings the masker counts. A
// source is counted in public measures alone -- its texts' units, the writes it names, and the bytes they take in a call's body, each
// write's dictionary as it is stored, a length its write's shape alone sizes (docs/architecture/formats/codec.md, "What the parts show
// the core") --, so that no value's length moves what a call keeps or what the masker refuses (rule 0). The bounds are this package's.

/** What the masker's model reads of a call's prose: the context first, where there is one, then the derived texts, a blank line apart. */
export function derivedProse(context: string | undefined, texts: readonly string[]): string {
    return [...(context === undefined ? [] : [context]), ...texts].join('\n\n');
}

/** A call's identifiers as the one content the masker bounds them as: a blank line apart. */
export function derivedNames(identifiers: readonly string[]): string {
    return identifiers.join('\n\n');
}

/**
 * A stored write's dictionary at the most, whatever its values: MAX_DICTIONARY_PIECES pieces, the most the densest page within its content's
 * bound takes (services/masker/src/codec/gbc1.ts, MAX_PIECES, derived there), each at most MAX_DICTIONARY_PIECE_BYTES, the cap a piece is cut
 * at, as the codec seals them and the store's CHECKs hold them (suites hold all three equal).
 */
export const MAX_DICTIONARY_PIECES = 151;
export const MAX_DICTIONARY_PIECE_BYTES = 18_000;
export const MAX_WRITE_DICTIONARY_BYTES = MAX_DICTIONARY_PIECES * MAX_DICTIONARY_PIECE_BYTES;

/**
 * A call's source as the masker bounds it: its texts' UTF-16 units together, the writes it names, and their dictionaries' bytes together,
 * each piece's read off the length of its base64url text, three bytes in four characters, never decoded.
 */
export function derivedSourceSize(source: { readonly texts: readonly string[]; readonly writes: ReadonlyArray<{ readonly dictionary: readonly string[] }> }): {
    readonly units: number; readonly writes: number; readonly dictionaryBytes: number;
} {
    let units = 0;
    for (const text of source.texts) units += text.length;
    let dictionaryBytes = 0;
    for (const write of source.writes) for (const piece of write.dictionary) dictionaryBytes += Math.floor((piece.length * 3) / 4);
    return { units, writes: source.writes.length, dictionaryBytes };
}

/** A text's bytes in UTF-8, as the channel writes a call's body, off its UTF-16 units: a pair four, a lone surrogate's replacement three. */
export function utf8Bytes(text: string): number {
    let bytes = 0;
    for (let i = 0; i < text.length; i++) {
        const unit = text.charCodeAt(i);
        if (unit < 0x80) bytes += 1;
        else if (unit < 0x800) bytes += 2;
        else if (unit >= 0xd800 && unit < 0xdc00 && i + 1 < text.length && (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00) {
            bytes += 4;
            i += 1;
        } else bytes += 3;
    }
    return bytes;
}

/** The bytes a value takes in a call's body, as JSON in UTF-8, with the comma that parts it from the next. */
export const bodyBytesOf = (value: unknown): number => utf8Bytes(JSON.stringify(value)) + 1;

/** A text's list of entries as a call sends it, each list once (SourceMacs): the same entries are the same list, in any order. */
export const entriesKey = (entries: readonly string[]): string => [...entries].sort().join(' ');

/**
 * A source in public counts alone, whatever its writes' values: its texts' units, its writes, and the bytes its texts, their lists of
 * entries -- each list once, its index beside each text -- and its writes take in a call's body, each write's dictionary as stored.
 */
export function derivedSourceCount(source: {
    readonly texts: readonly string[]; readonly macs: ReadonlyArray<readonly string[]>; readonly writes: ReadonlyArray<{ readonly dictionary: readonly string[] }>;
}): { readonly units: number; readonly writes: number; readonly bodyBytes: number } {
    let units = 0;
    let bodyBytes = 0;
    const lists = new Set<string>();
    source.texts.forEach((text, i) => {
        const entries = source.macs[i] ?? [];
        const key = entriesKey(entries);
        units += text.length;
        bodyBytes += bodyBytesOf(text) + bodyBytesOf(lists.size) + (lists.has(key) ? 0 : bodyBytesOf(entries));
        lists.add(key);
    });
    for (const write of source.writes) bodyBytes += bodyBytesOf(write);
    return { units, writes: source.writes.length, bodyBytes };
}
