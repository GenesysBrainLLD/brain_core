// The CLI's arguments, read off the table: a command's words are its view's (packages/surface/emitted/cli.json), its flags its
// operation's inputs in kebab case -- `appId` is `--app-id`, `heldBy` is `--held-by`, as the view writes `--held-by <subject>` --, each
// read as its declared schema types it: an integer, a boolean (`--dry-run`, `--no-dry-run`), a list of single values (repeated,
// comma-separated or one JSON list), a list of lists of them (a list a flag, comma-separated, or the whole list as one JSON value), a list
// of objects (one JSON value, the whole list), an object (JSON). The global flags stand anywhere
// on the line and are taken before the command's own: an input whose name one holds is given under another (main.ts, ownFlags). A
// project and a Space are context: a flag names them, or the manifest does, never a bare word; a bare word after the command names the
// resource it acts on -- a job, a key, an app -- or, for a creation, its name. What a deletion deletes its own line names, never the
// manifest; and a line that takes a thing away from a Space, or gives or takes a person's access to it, names the Space too where the
// manifest names several (context.ts, inputsOf and spaceNamed).

import { SCHEMAS, refusedHere, type ClientInput } from '../../../packages/sdk/src/index.ts';
import { atPlace, deref, isObject, resolverOf, validate, type Json } from '../../../packages/surface/src/jsonSchema.ts';

/** The global flags: a name and whether it takes a value. */
export const GLOBAL_FLAGS: Readonly<Record<string, 'switch' | 'value'>> = Object.freeze({
    admin: 'switch', profile: 'value', format: 'value', 'no-retry': 'switch', 'no-browser': 'switch', 'no-keep': 'switch', help: 'switch', version: 'switch',
    'allow-working-tree': 'switch',
});

/** A name in kebab case, as a flag spells it: `idempotencyKey` is `idempotency-key`. */
export const kebab = (name: string): string => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

export function usage(detail: string): never {
    throw refusedHere('usage', 'fix_request', 'The command line is not one the CLI reads', detail);
}

/**
 * The command line split: the global flags, the command's words, and what follows them; the place of each word and of each token of the
 * rest on the line, from 0, by which a refusal names what it does not read, never as written.
 */
export type Split = {
    readonly globals: Map<string, string | true>; readonly words: string[]; readonly rest: string[];
    readonly at: { readonly words: readonly number[]; readonly rest: readonly number[] };
};

/**
 * The global flags and the command's words, up to the first flag of the command's own; and the first thing of the line the CLI does
 * not read, kept and not thrown, so that its caller knows the command before it refuses the line: `gb mcp serve` answers a refusal on
 * its stderr alone, since an MCP host reads every line of its stdout as a message of the protocol (main.ts).
 */
export function readArgv(argv: readonly string[]): Split & { readonly problem: string | null } {
    const globals = new Map<string, string | true>();
    const words: string[] = [];
    const at = { words: [] as number[], rest: [] as number[] };
    let problem: string | null = null;
    let i = 0;
    const takeGlobal = (token: string): boolean => {
        const [name, inline] = token.slice(2).split(/=(.*)/s, 2) as [string, string | undefined];
        const kind = Object.hasOwn(GLOBAL_FLAGS, name) ? GLOBAL_FLAGS[name] : undefined;
        if (kind === undefined) return false;
        if (kind === 'switch') {
            if (inline !== undefined) problem ??= `--${name} takes no value`;
            else globals.set(name, true);
        } else {
            const value = inline ?? argv[i + 1];
            if (value === undefined || (inline === undefined && value.startsWith('--'))) {
                problem ??= `--${name} takes a value`;
                return true;
            }
            if (inline === undefined) i += 1;
            globals.set(name, value);
        }
        return true;
    };
    for (; i < argv.length; i++) {
        const token = argv[i]!;
        if (token.startsWith('--')) {
            if (takeGlobal(token)) continue;
            break;
        }
        words.push(token);
        at.words.push(i);
    }
    const rest: string[] = [];
    for (; i < argv.length; i++) {
        const token = argv[i]!;
        if (token.startsWith('--') && takeGlobal(token)) continue;
        rest.push(token);
        at.rest.push(i);
    }
    return { globals, words, rest, at, problem };
}

/** The global flags and the command's words, up to the first flag of the command's own; a line the CLI does not read refused. */
export function splitArgv(argv: readonly string[]): Split {
    const read = readArgv(argv);
    if (read.problem !== null) usage(read.problem);
    return read;
}

/**
 * The JSON, an object or a list, that opens at `from` on a line, bare or in single quotes, and where the line goes on past it; null where
 * none opens there, or where it closes at no word's end. A bracket in a text of it closes nothing.
 */
function jsonAt(line: string, from: number): { readonly text: string; readonly end: number } | null {
    const quote = line[from] === '\'' ? 1 : 0;
    const start = from + quote;
    if (line[start] !== '[' && line[start] !== '{') return null;
    let depth = 0;
    let inText = false;
    for (let i = start; i < line.length; i++) {
        const character = line[i]!;
        if (inText) {
            // An escape is read past with what it escapes: a quote among them ends no text.
            if (character === '\\') i += 1;
            else inText = character !== '"';
        } else if (character === '"') inText = true;
        else if (character === '[' || character === '{') depth += 1;
        else if (character === ']' || character === '}') depth -= 1;
        if (depth > 0) continue;
        const end = i + 1 + quote;
        return (quote === 0 || line[i + 1] === '\'') && (end === line.length || ' \t'.includes(line[end]!)) ? { text: line.slice(start, i + 1), end } : null;
    }
    return null;
}

/**
 * A shell's line as the words of a command line, parted at a space or a tab, and at no other character: a key that one follows is of another
 * form. The JSON of a flag among `json`, as `--fields`, after it or its equals sign, is one word to its end, its blanks kept, its quotes off;
 * so is a JSON list of texts after a flag among `lists`, whose value is otherwise the word it is.
 */
export function shellWords(line: string, json: ReadonlySet<string>, lists: ReadonlySet<string> = new Set()): string[] {
    const words: string[] = [];
    let read = 0;
    for (const { 0: word, index } of line.matchAll(/[^ \t]+/g)) {
        if (index < read) continue;
        const inline = /^--[^=]+=/.exec(word)?.[0] ?? '';
        const flag = inline === '' ? words.at(-1) : inline.slice(0, -1);
        const opened = flag !== undefined && (json.has(flag) || lists.has(flag)) ? jsonAt(line, index + inline.length) : null;
        const value = opened !== null && (json.has(flag!) || textsIn(opened.text) !== null) ? opened : null;
        words.push(value === null ? word : inline + value.text);
        read = value?.end ?? read;
    }
    return words;
}

/** A flag a command reads: the input it gives or the inputs its command fills from it, if any, and how its value is read. */
export type FlagSpec = {
    /** The input its value is, under the input's name or another's: what binds the two (context.ts, inputsOf). */
    readonly input?: string;
    /** The inputs its command fills from what it names, its value none of them: a question from --file's text, a call's members. */
    readonly fills?: readonly string[];
    readonly kind: 'switch' | 'value' | 'list';
    /** Its value is JSON, an object or a list whole, which a shell's line gives as one word to its end (shellWords). */
    readonly json?: true;
    /** A list of lists of single values, which a line may give a list a flag too, its values parted by commas. */
    readonly lists?: true;
    /** A list's empty items kept, for a command that refuses them: by default an empty item is dropped. */
    readonly empties?: true;
    /** A list given an item a flag, each whole, never split on its commas: a name may hold one. */
    readonly whole?: true;
    /** How the command line gives it, where its argument's schema does not say: what the command's help says beside the argument. */
    readonly syntax?: string;
    /** Taken on the line and never read, its input one the command makes by itself: a line that gives it is told so, and no help lists it. */
    readonly idle?: true;
    /** A switch that a line gives one way: one that gives it both, `--x` and `--no-x`, is refused, where of any other switch the last one holds. */
    readonly oneWay?: true;
};

/** The texts of a JSON list, or null for a value that is no such list. */
function textsIn(value: string): string[] | null {
    let read: unknown;
    try {
        read = JSON.parse(value);
    } catch {
        return null;
    }
    return Array.isArray(read) && read.every((item) => typeof item === 'string') ? read : null;
}

/**
 * The values one flag of a list of single values gives: a JSON list's texts, each as it is written there; else those its commas part, an empty
 * one dropped unless its command refuses it, or the one a flag that holds a name gives. No value that commas part opens with a bracket, so
 * that one that does and is no list of texts -- one whose quotes a shell took off, `[a,b]` -- is refused; a name may, as a masked tag does, and
 * is then the name it is.
 */
function itemsOf(flag: string, { whole, empties }: FlagSpec, value: string): string[] {
    const texts = value.startsWith('[') ? textsIn(value) : null;
    if (texts !== null) return texts;
    if (value.startsWith('[') && whole !== true) {
        usage(`--${flag} takes its values parted by commas, a,b, or one JSON list of texts in single quotes, '["a","b"]': what it was given opens a list and is no JSON list of texts`);
    }
    return (whole === true ? [value] : value.split(',')).filter((item) => empties === true || item !== '');
}

/** What a command's flags and bare words gave, `spec` what each flag was read by, and the place of each bare word on the line. */
export type Parsed = {
    readonly spec: ReadonlyMap<string, FlagSpec>; readonly flags: Map<string, string | boolean | string[]>; readonly positionals: string[]; readonly positionalsAt: number[];
};

/** The words of a split line from its `from`th on, with the rest after them, and each one's place on the line: what a command reads. */
export const tokensFrom = (line: Pick<Split, 'words' | 'rest' | 'at'>, from: number): { readonly tokens: string[]; readonly at: number[] } => ({
    tokens: [...line.words.slice(from), ...line.rest], at: [...line.at.words.slice(from), ...line.at.rest],
});

/**
 * A command's flags read off its tokens, by its spec, `at` each token's place on the line: a flag it does not take, with a value or
 * without, refused by that place alone, never as written.
 */
export function parseFlags(tokens: readonly string[], spec: ReadonlyMap<string, FlagSpec>, at: readonly number[] = tokens.map((_, i) => i)): Parsed {
    const flags = new Map<string, string | boolean | string[]>();
    const positionals: string[] = [];
    const positionalsAt: number[] = [];
    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i]!;
        if (!token.startsWith('--')) {
            positionals.push(token);
            positionalsAt.push(at[i]!);
            continue;
        }
        const [raw, inline] = token.slice(2).split(/=(.*)/s, 2) as [string, string | undefined];
        const negated = raw.startsWith('no-') && spec.get(raw.slice(3))?.kind === 'switch';
        const name = negated ? raw.slice(3) : raw;
        const flag = spec.get(name);
        if (flag === undefined) usage(`the argument ${atPlace(at[i]!)}, is no flag of this command`);
        if (flag.kind === 'switch') {
            if (inline !== undefined && inline !== 'true' && inline !== 'false') usage(`--${name} is true or false`);
            const given = negated ? false : inline === undefined ? true : inline === 'true';
            if (flag.oneWay === true && flags.get(name) === !given) usage(`--${name} and --no-${name} say opposite things: give one of them`);
            flags.set(name, given);
            continue;
        }
        const value = inline ?? tokens[i + 1];
        if (value === undefined) usage(`--${name} takes a value`);
        if (inline === undefined) i += 1;
        if (flag.kind === 'list') {
            const before = flags.get(name);
            flags.set(name, [...(Array.isArray(before) ? before : []), ...itemsOf(name, flag, value)]);
        } else {
            // A list of lists given a list a flag is given as often as it holds one; its one JSON value once, as any value is.
            const before = flags.get(name);
            const one = flag.lists === true && !value.startsWith('[');
            if (before !== undefined && !(one && Array.isArray(before))) usage(`--${name} is given twice`);
            flags.set(name, one ? [...(Array.isArray(before) ? before : []), value] : value);
        }
    }
    return { spec, flags, positionals, positionalsAt };
}

/** The components of the surface's schemas, by the pointers that name them. */
export const resolveSchema = resolverOf({ components: { schemas: SCHEMAS } } as unknown as Json);

/** The type a schema declares at its top, its $ref followed to the component it names; an object's where a union of objects declares none; or null. */
function typeOf(schema: unknown): string | null {
    const declared = deref(schema as Json, resolveSchema);
    const type = isObject(declared) ? declared.type : undefined;
    if (type === undefined) return structured(declared) ? 'object' : null;
    return [type as string | string[]].flat().find((t) => t !== 'null') ?? null;
}

/** Whether a schema, its $ref followed, admits an object or a list, by its type or by a branch's of its union: a value no bare word gives. */
function structured(schema: Json | undefined): boolean {
    const declared = deref(schema, resolveSchema);
    if (!isObject(declared)) return false;
    const types = Array.isArray(declared.type) ? declared.type : [declared.type];
    return types.some((type) => type === 'object' || type === 'array')
        || [declared.oneOf, declared.anyOf, declared.allOf].some((branches) => Array.isArray(branches) && branches.some((branch) => structured(branch)));
}

/** Whether a list's schema holds objects or lists in it, its items' or a place's admitting one: the line's commas would part what an item holds. */
function isJsonList(schema: unknown): boolean {
    const { items, prefixItems } = deref(schema as Json, resolveSchema) as { readonly items?: Json; readonly prefixItems?: Json };
    return [items, ...(Array.isArray(prefixItems) ? prefixItems : [])].some((item) => structured(item));
}

/** Whether a list's items are each a list of single values, which commas part. */
function listsOfSingles(schema: unknown): boolean {
    const { items } = deref(schema as Json, resolveSchema) as { readonly items?: Json };
    return typeOf(items) === 'array' && !isJsonList(items);
}

/** How a command line gives a list of objects, and a list of lists of single values, as its command's help says it. */
const JSON_LIST = '\'[...]\', the whole list as one JSON value, each item of the schema beside it; \'[]\' is an empty list, the flag left out none';
const LISTS = `${JSON_LIST}; or a list a flag, its values parted by commas`;

/** What a JSON list's refusal shows, by its input: a value its schema takes, of a type the guide declares. */
const RIGHT_ONE: Readonly<Record<string, string>> = Object.freeze({
    fields: '[{"name":"depot","type":"string","description":"The depot leased","required":true}]',
    personalValues: '[{"field":"iban","person":"tenant"}]',
    subject: 'depot,tenant',
});

/** The inputs whose switch a line gives one way: who fills a type, for a script that adds the one to a line with the other would let in the texts that line keeps out. */
const ONE_WAY: ReadonlySet<string> = new Set(['typedWritesOnly']);

/** The flag an input is given by: a switch for a boolean, a list for an array of single values, a value for the rest, JSON where it holds objects or lists. */
export function flagOf(input: ClientInput): FlagSpec {
    const type = typeOf(input.schema);
    if (type === 'array' && !isJsonList(input.schema)) return { input: input.name, kind: 'list' };
    if (type === 'array') return { input: input.name, kind: 'value', json: true, ...(listsOfSingles(input.schema) ? { lists: true, syntax: LISTS } : { syntax: JSON_LIST }) };
    return { input: input.name, kind: type === 'boolean' ? 'switch' : 'value', ...(ONE_WAY.has(input.name) ? { oneWay: true } : {}), ...(type === 'object' ? { json: true } : {}) };
}

/**
 * A flag's value as its input's schema types it, refused by the flag it was given with. A number's text empty after its trim is refused:
 * Number reads it as 0, and String's trim takes off the very white space and line ends Number skips.
 */
export function valueOf(flag: string, input: ClientInput, given: string | boolean | string[]): unknown {
    const type = typeOf(input.schema);
    if (type === 'boolean') return given === true || given === 'true';
    if (type === 'array' && isJsonList(input.schema)) return jsonList(flag, input, Array.isArray(given) ? given : String(given));
    if (type === 'array') return Array.isArray(given) ? given : String(given).split(',');
    if (type === 'integer' || type === 'number') {
        const number = Number(given);
        if (typeof given !== 'string' || given.trim() === '' || !Number.isFinite(number) || (type === 'integer' && !Number.isInteger(number))) usage(`--${flag} is a number`);
        return number;
    }
    if (type === 'object') {
        const text = String(given);
        const bare = bareWord(input.schema, text);
        if (bare !== null) return bare;
        if (!text.startsWith('{')) return text;
        try {
            return JSON.parse(text) as unknown;
        } catch {
            return usage(`--${flag} is a JSON object`);
        }
    }
    return String(given);
}

/**
 * A list of objects or of lists off its flag's one JSON value, or a list of lists off its flags, a list each, held to its input's schema before
 * any request: a value that is no JSON refused by its flag, one off the schema by its flag and each place in it, never by what it holds, and
 * either with a right one.
 */
function jsonList(flag: string, input: ClientInput, given: string | readonly string[]): Json {
    const right = RIGHT_ONE[input.name];
    const refused = (why: string): never => usage(right === undefined ? why : `${why}; a right one: --${flag} ${right.startsWith('[') ? `'${right}'` : right}`);
    const noJson = (): never => refused(`--${flag} is a JSON list, the whole list as one value: what it was given is no JSON`);
    const read = (text: string): Json => {
        try {
            // A number past a double's range, which JSON.parse reads as infinite and no JSON writes back, is none of JSON's.
            return JSON.parse(text, (_name, value: unknown) => (value === Infinity || value === -Infinity ? noJson() : value)) as Json;
        } catch {
            return noJson();
        }
    };
    const list = typeof given === 'string' ? read(given) : given.map((one) => one.split(',').filter((value) => value !== ''));
    const errors = validate(list, input.schema as Json, resolveSchema, `--${flag}`, 0, false);
    if (errors.length > 0) refused(errors.slice(0, 3).join('; '));
    return list;
}

/** The object a bare word stands for, where the schema is an object of one member of an enum that holds it: `--consent clear`, `{ mode: clear }`. */
function bareWord(schema: unknown, text: string): Readonly<Record<string, string>> | null {
    const properties = (schema as { readonly properties?: unknown } | null)?.properties;
    if (properties === null || typeof properties !== 'object') return null;
    const names = Object.keys(properties);
    const member = names.length === 1 ? (properties as Record<string, { readonly enum?: unknown }>)[names[0]!] : undefined;
    return Array.isArray(member?.enum) && member.enum.includes(text) ? { [names[0]!]: text } : null;
}

/** A duration in seconds, `flag`'s: a number of seconds, or with a unit, `90s`, `30m`, `1h`; one of another form refused by its flag. */
export function secondsOf(text: string, flag: string): number {
    const matched = /^(\d{1,7})([smh]?)$/.exec(text);
    if (matched === null) return usage(`--${flag} is a duration: seconds, or 30m, 1h`);
    return Number(matched[1]) * ({ '': 1, s: 1, m: 60, h: 3600 } as Record<string, number>)[matched[2]!]!;
}
