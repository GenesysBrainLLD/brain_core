// What a JSON body's structure costs, counted on its bytes before anything parses it: its depth, its values and its keys. JSON.parse
// makes every value of a body before anything can refuse it, and a body within its route's bytes holds as many as its bytes allow:
// brackets nested millions deep can exhaust the heap inside the parse, which no catch holds, and millions of numbers or keys take
// hundreds of MiB, before any credential is read. So each route that reads a body bounds its structure (Handler.bodyStructure, server.ts),
// twice its largest valid body's -- the masked ingest's, twice a page's at its bounds (ingestBody.ts, LARGEST_INGEST_BODY) --, and the
// boundary refuses a body past it before decoding it. WHAT IS COUNTED, outside the strings: the depth, one deeper at each [ and {; the
// values, an upper bound of those a parse makes -- the root, one for each comma and each container, an empty one counted once too many --;
// and the keys, one for each colon. A string is passed over whole, so that a bracket, a comma or a colon inside one counts nothing. Every
// structural character is ASCII, and no byte of a character of more than one byte in UTF-8 is, so the bytes are counted as they came, valid
// UTF-8 or not. A text the parse refuses may be counted wrong, one it takes never; and the count of a prefix of a text is at most the
// whole's, so a parse that fails late has made no more than the count allows.

/** The most of each a body may hold. */
export type StructureBudget = { readonly depth: number; readonly values: number; readonly keys: number };

/** Which bound a body passed. */
export type StructureBound = keyof StructureBudget;

/** A body's structure, as counted here. */
export type StructureCount = { readonly depth: number; readonly values: number; readonly keys: number };

const QUOTE = 0x22;
const BACKSLASH = 0x5c;
const OPEN_ARRAY = 0x5b;
const CLOSE_ARRAY = 0x5d;
const OPEN_OBJECT = 0x7b;
const CLOSE_OBJECT = 0x7d;
const COMMA = 0x2c;
const COLON = 0x3a;

const UNBOUNDED: StructureBudget = Object.freeze({ depth: Number.POSITIVE_INFINITY, values: Number.POSITIVE_INFINITY, keys: Number.POSITIVE_INFINITY });

/**
 * The index of the quote that ends a string whose text starts at `from`: the first quote with an even run of backslashes
 * before it; the text's length when no quote ends it. A run never reaches back past `at`, the byte before it being a
 * quote -- the string's own or one escaped --, so each backslash is counted once and the walk is linear.
 */
function stringEnd(bytes: Uint8Array, from: number): number {
    for (let at = from; ;) {
        const quote = bytes.indexOf(QUOTE, at);
        if (quote === -1) return bytes.length;
        let backslashes = 0;
        for (let back = quote - 1; back >= at && bytes[back] === BACKSLASH; back--) backslashes += 1;
        if (backslashes % 2 === 0) return quote;
        at = quote + 1;
    }
}

/**
 * A JSON text's structure, counted on its bytes, and the first bound of `budget` it passes, or null; the count stops
 * there.
 */
export function countStructure(bytes: Uint8Array, budget: StructureBudget = UNBOUNDED): { readonly count: StructureCount; readonly over: StructureBound | null } {
    let depth = 0;
    let deepest = 0;
    let values = 1;
    let keys = 0;
    let over: StructureBound | null = null;
    for (let at = 0; at < bytes.length && over === null; at++) {
        switch (bytes[at]) {
            case QUOTE:
                at = stringEnd(bytes, at + 1);
                break;
            case OPEN_ARRAY:
            case OPEN_OBJECT:
                depth += 1;
                values += 1;
                if (depth > deepest) deepest = depth;
                if (depth > budget.depth) over = 'depth';
                else if (values > budget.values) over = 'values';
                break;
            case CLOSE_ARRAY:
            case CLOSE_OBJECT:
                depth -= 1;
                break;
            case COMMA:
                values += 1;
                if (values > budget.values) over = 'values';
                break;
            case COLON:
                keys += 1;
                if (keys > budget.keys) over = 'keys';
                break;
            default:
                break;
        }
    }
    return { count: Object.freeze({ depth: deepest, values, keys }), over };
}

/** The first bound of `budget` a JSON text passes, or null. */
export function structureOver(bytes: Uint8Array, budget: StructureBudget): StructureBound | null {
    return countStructure(bytes, budget).over;
}

/** Twice a body's structure: a route's budget. */
export function twice(largest: StructureCount): StructureBudget {
    return Object.freeze({ depth: 2 * largest.depth, values: 2 * largest.values, keys: 2 * largest.keys });
}
