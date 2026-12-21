// A bound on what a JSON text's parse would build, counted on its bytes before anything is decoded or parsed: how deep its lists and
// objects nest and how many there are. A parse makes whatever the bytes hold -- the core's boundary measured one within 10 MB exhaust a heap
// of 256 MiB (services/core/src/http/bodyStructure.ts, which the masker may not reach) -- and a recursive writer of what it made overflows
// the stack. One pass, inside a string only an escape read; a text that is no JSON passes here and meets its parse.

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const OPEN_LIST = 0x5b;
const OPEN_OBJECT = 0x7b;
const CLOSE_LIST = 0x5d;
const CLOSE_OBJECT = 0x7d;

/** Whether a JSON text nests at most `maxDepth` levels and holds at most `maxContainers` lists and objects. */
export function structureWithin(bytes: Uint8Array, maxDepth: number, maxContainers: number): boolean {
    let depth = 0;
    let containers = 0;
    let inString = false;
    for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i]!;
        if (inString) {
            if (b === BACKSLASH) i += 1;
            else if (b === QUOTE) inString = false;
        } else if (b === QUOTE) {
            inString = true;
        } else if (b === OPEN_LIST || b === OPEN_OBJECT) {
            depth += 1;
            containers += 1;
            if (depth > maxDepth || containers > maxContainers) return false;
        } else if (b === CLOSE_LIST || b === CLOSE_OBJECT) {
            depth -= 1;
        }
    }
    return true;
}
