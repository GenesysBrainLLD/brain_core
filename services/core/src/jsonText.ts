// One text of a JSON value, whatever order its objects' keys came in: what the core compares two values by, or keys a set by -- a type's
// contract against its newest version's (http/typeRoutes.ts), an answer's reads and their pages (answer/reads.ts).

/**
 * A JSON value's text, each object's keys sorted by their code units at every depth and its arrays in their order: two values written alike
 * whatever their keys' order. A member that is undefined is absent and an array's item undefined null, as JSON writes them; an undefined
 * value is none, refused: its caller says what an absent value stands for.
 */
export function sortedJsonText(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map((item: unknown) => (item === undefined ? 'null' : sortedJsonText(item))).join(',')}]`;
    if (value !== null && typeof value === 'object') {
        const object = value as Readonly<Record<string, unknown>>;
        return `{${Object.keys(object).filter((key) => object[key] !== undefined).sort().map((key) => `${JSON.stringify(key)}:${sortedJsonText(object[key])}`).join(',')}}`;
    }
    const text = JSON.stringify(value) as string | undefined;
    if (text === undefined) throw new TypeError('sortedJsonText: no JSON value');
    return text;
}
