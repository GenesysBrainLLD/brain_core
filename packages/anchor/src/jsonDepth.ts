// How deep a JSON text nests, read from its text before any parse: a module of its own, importing nothing, so that the client's package,
// which runs on WebCrypto where no node:crypto is (packages/client), holds every text of the core's to its depth with this one copy, as
// gbkey.ts holds a certificate's payload. Its twin is gbkey.py's within_depth.

/**
 * Whether a JSON text nests no list or object deeper than `most`, its own the first, read before it is parsed: its brackets outside its
 * strings counted, a string left open running to the end, in one loop over its code units, which holds no stack however long a string
 * runs. The twin of gbkey.py's within_depth, read by both readers alike.
 */
export function withinDepth(text: string, most: number): boolean {
    let depth = 0;
    let inString = false;
    for (let at = 0; at < text.length; at += 1) {
        const unit = text.charCodeAt(at);
        if (inString) {
            if (unit === 0x5c) at += 1;
            else if (unit === 0x22) inString = false;
        } else if (unit === 0x22) {
            inString = true;
        } else if (unit === 0x5b || unit === 0x7b) {
            depth += 1;
            if (depth > most) return false;
        } else if (unit === 0x5d || unit === 0x7d) {
            depth -= 1;
        }
    }
    return true;
}
