// The canonical JSON of a body, gbkey/1's (docs/architecture/formats/anchor.md) and every proof's of a client's key
// (docs/architecture/formats/client.md), and of an envelope's protected header: a module of its own, importing nothing, so that the
// client's package, which runs on WebCrypto where no node:crypto is (packages/client), writes a proof's payload and an
// envelope's header with this one copy, and every reader holds them to it.

/** Whether every surrogate of a text is half of a pair: a string of Unicode scalar values, which UTF-8 can write. */
function wellFormed(text: string): boolean {
    for (let i = 0; i < text.length; i++) {
        const unit = text.charCodeAt(i);
        if (unit >= 0xdc00 && unit <= 0xdfff) return false;
        if (unit >= 0xd800 && unit <= 0xdbff) {
            const next = text.charCodeAt(i + 1);
            if (!(next >= 0xdc00 && next <= 0xdfff)) return false;
            i++;
        }
    }
    return true;
}

/**
 * The canonical JSON of a body: the members of an object sorted by their names' UTF-16 code units, no whitespace, a
 * string as JSON.stringify writes it, a non-negative safe integer in decimal, null. Anything else -- a boolean, an
 * array, a float, a negative number, a string with a lone surrogate -- is no body's, and throws.
 */
export function canonicalJson(value: unknown): string {
    if (value === null) return 'null';
    if (typeof value === 'string') {
        if (!wellFormed(value)) throw new TypeError('no body holds a string with a lone surrogate');
        return JSON.stringify(value);
    }
    if (typeof value === 'number') {
        if (!Number.isSafeInteger(value) || value < 0 || Object.is(value, -0)) throw new TypeError(`no body holds the number ${String(value)}`);
        return String(value);
    }
    if (typeof value === 'object' && !Array.isArray(value)) {
        const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return `{${entries.map(([k, v]) => `${canonicalJson(k)}:${canonicalJson(v)}`).join(',')}}`;
    }
    throw new TypeError(`no body holds a ${Array.isArray(value) ? 'list' : typeof value}`);
}

/**
 * The canonical JSON of an envelope's protected header (docs/architecture/formats/client.md): a body's, with a list's elements in their order,
 * the form `sp` takes, and a negative safe integer in decimal, the form a turn's zone west of UTC takes; a member that is undefined is
 * none. What a client seals and every reader holds the header's segment to, byte for byte.
 */
export function canonicalHeaderJson(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(canonicalHeaderJson).join(',')}]`;
    if (typeof value === 'number' && Number.isSafeInteger(value) && value < 0) return String(value);
    if (value !== null && typeof value === 'object') {
        const entries = Object.entries(value as Record<string, unknown>).filter(([, member]) => member !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return `{${entries.map(([k, v]) => `${canonicalJson(k)}:${canonicalHeaderJson(v)}`).join(',')}}`;
    }
    return canonicalJson(value);
}
