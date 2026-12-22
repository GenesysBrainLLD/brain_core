// What a later 1.x release may write more in an answer, by the schemas its operations declare today: for each place of each answer where
// something may grow, an answer of today and the same one grown there -- a member more, a value of a closed list, another constant, a
// text, a list or a number past its bound, a form more of a union, with what each of its forms holds --; and what no release may answer:
// a member every release requires gone, a value of another type, a text of another form. A component is reached once, on the first way to
// it. Read off the declared schemas alone, never the opened ones the clients read by.

import { deref, isObject, resolverOf, type Json, type JsonObject } from '../../../packages/surface/src/jsonSchema.ts';

/** An answer of today, and the same with one thing changed at `place`; `inUnion` where a union stands on the way to it. */
export type Growth = {
    readonly kind: 'member' | 'value' | 'bound' | 'form' | 'missing' | 'type' | 'text';
    readonly operationId: string; readonly status: string; readonly schema: Json; readonly place: string; readonly known: Json; readonly changed: Json; readonly inUnion: boolean;
};

/** A step into a value and its schema: a member, a list's first item, a union's branch, which is no step of the value. */
type Step = { readonly member: string } | 'item' | { readonly branch: number };

/** A text of each form an answer's schemas give one, by its pattern. */
const TEXTS: ReadonlyArray<readonly [RegExp, string]> = [
    ...['key_', 'req_', 'typ_', 'grt_', 'conv_', 'space_', 'eu_', 'prj_', 'app_'].map((prefix) => [new RegExp(`^${prefix}[a-f0-9]{24}$`), `${prefix}${'0'.repeat(24)}`] as const),
    ...['era_', 'job_', 'doc_'].map((prefix) => [new RegExp(`^${prefix}[a-f0-9]{32}$`), `${prefix}${'0'.repeat(32)}`] as const),
    [/^[a-z][a-z0-9_]*$/, 'test_word'], [/^schema\.org\/[A-Z][A-Za-z]{1,63}$/, 'schema.org/Test'], [/^\d{4}-\d{2}-\d{2}$/, '2027-01-15'],
    [/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/, '2027-01-15T08:00:00.000000Z'], [/^[A-Za-z0-9_-]{2,2731}\.[A-Za-z0-9_-]{86}$/, `TEST.${'A'.repeat(86)}`],
    [/^[0-9a-f]{16}$/, '0123456789abcdef'], [/^\[PERSON_[0-9a-f]{16}\]$/, '[PERSON_0123456789abcdef]'], [/^\[RESULT_[0-9a-f]{16}_1\]$/, '[RESULT_0123456789abcdef_1]'],
    [/^8[0-9a-f]{31}$/, `8${'0'.repeat(31)}`], [/^0[a-f0-9]{31}$/, '0'.repeat(32)], [/^person$/, 'person'], [/^[a-f0-9]{6}$/, '0a1b2c'],
];

/** A text of the form `pattern` gives, the first of TEXTS it takes; none is a form this module knows no text of. */
function textOf(pattern: string): string {
    const found = TEXTS.find(([, text]) => new RegExp(pattern, 'u').test(text));
    if (found === undefined) throw new Error(`no text of the form ${pattern}: give testing/growths.ts one`);
    return found[1];
}

const formsOf = (schema: JsonObject): readonly Json[] | null => (Array.isArray(schema.oneOf) ? schema.oneOf : Array.isArray(schema.anyOf) ? schema.anyOf : null);
const typesOf = (schema: JsonObject): readonly Json[] => (Array.isArray(schema.type) ? schema.type : [schema.type ?? null]);
const required = (schema: JsonObject): readonly string[] => (Array.isArray(schema.required) ? schema.required as string[] : []);

/** What makes an instance of a schema of `document`'s: the members it requires, and what `path` leads to where one is given. */
export function instanceOf(document: JsonObject): (given: Json | undefined, path?: readonly Step[]) => Json {
    const resolve = resolverOf(document);
    const schemaAt = (schema: Json | undefined): JsonObject => { const at = deref(schema, resolve); return isObject(at) ? at : {}; };
    const made = (given: Json | undefined, path: readonly Step[] = []): Json => {
        const schema = schemaAt(given);
        const [step, ...rest] = path;
        const forms = formsOf(schema);
        if (forms !== null) return typeof step === 'object' && 'branch' in step ? made(forms[step.branch], rest) : made(forms[0], path);
        if ('const' in schema) return schema.const!;
        if (Array.isArray(schema.enum)) return schema.enum.find((value) => value !== null) ?? null;
        const type = typesOf(schema).find((one) => one !== 'null');
        if (type === 'object') {
            const next = typeof step === 'object' && 'member' in step ? step.member : null;
            const names = Object.entries(isObject(schema.properties) ? schema.properties : {}).filter(([name]) => name === next || required(schema).includes(name));
            return Object.fromEntries(names.map(([name, member]) => [name, made(member, name === next ? rest : [])]));
        }
        if (type === 'array') return Array.from({ length: Math.max(Number(schema.minItems ?? 0), step === 'item' ? 1 : 0) }, (_, at) => made(schema.items, at === 0 && step === 'item' ? rest : []));
        if (type === 'string') return typeof schema.pattern === 'string' ? textOf(schema.pattern) : schema.format === 'date-time' ? '2027-01-15T08:00:00.000Z' : 'TEST';
        if (type === 'integer' || type === 'number') return Math.max(1, Number(schema.minimum ?? 1));
        return type === 'boolean' ? true : null;
    };
    return made;
}

/** The answers of `document`'s operations grown at each place, and what no release may answer; of the operations `of` takes. */
export function growthsOf(document: JsonObject, of: (operation: JsonObject) => boolean): Growth[] {
    const resolve = resolverOf(document);
    const schemaAt = (schema: Json | undefined): JsonObject => { const at = deref(schema, resolve); return isObject(at) ? at : {}; };
    const made = instanceOf(document);
    /** `value` with what stands at `path` given `change`. */
    const changedAt = (value: Json, path: readonly Step[], change: (at: Json) => Json): Json => {
        const steps = path.filter((step) => typeof step === 'string' || 'member' in step);
        const [step, ...rest] = steps;
        if (step === undefined) return change(value);
        if (step === 'item') return (value as Json[]).map((item, at) => (at === 0 ? changedAt(item, rest, change) : item));
        const { member } = step as { readonly member: string };
        return { ...(value as JsonObject), [member]: changedAt((value as JsonObject)[member]!, rest, change) };
    };

    const found: Growth[] = [];
    const seen = new Set<string>();
    const answers = Object.values(document.paths as JsonObject).flatMap((item) => Object.values(item as JsonObject)).filter((o): o is JsonObject => isObject(o) && of(o));
    for (const operation of answers) {
        for (const [status, given] of Object.entries(operation.responses as JsonObject)) {
            const response = given as JsonObject;
            const reply = response['x-gb-reply'] as JsonObject | undefined;
            const answered = reply?.plaintext ?? ((response.content as JsonObject | undefined)?.['application/json'] as JsonObject | undefined)?.schema;
            if (!status.startsWith('2') || answered === undefined) continue;
            const walk = (given: Json | undefined, path: readonly Step[], place: string, inUnion: boolean): void => {
                const name = isObject(given) && typeof given.$ref === 'string' ? given.$ref.slice(given.$ref.lastIndexOf('/') + 1) : null;
                if (name !== null && seen.has(name)) return;
                if (name !== null) seen.add(name);
                const at = name ?? place;
                const schema = schemaAt(given);
                const known = made(answered, path);
                const add = (kind: Growth['kind'], change: (value: Json) => Json) => {
                    found.push({ kind, operationId: String(operation.operationId), status, schema: answered, place: at, known, changed: changedAt(known, path, change), inUnion });
                };
                const forms = formsOf(schema);
                if (forms !== null) {
                    const objects = (union: readonly Json[]): JsonObject[] => union.map(schemaAt).flatMap((form) => { const inner = formsOf(form); return inner === null ? [form] : objects(inner); }).filter((form) => typesOf(form).includes('object'));
                    const all = objects(forms);
                    // A form more keeps what every form holds, as an addition does: the rest its own.
                    const kept = all.length === 0 ? [] : required(all[0]!).filter((member) => all.every((form) => required(form).includes(member)));
                    if (all.length > 0) add('form', (value) => ({ ...Object.fromEntries(kept.map((member) => [member, (value as JsonObject)[member]!])), later: 'TEST' }));
                    forms.forEach((form, branch) => { walk(form, [...path, { branch }], `${at}/${branch}`, true); });
                    return;
                }
                if ('const' in schema) add('value', (value) => (typeof value === 'number' ? value + 1 : typeof value === 'boolean' ? !value : 'later_value'));
                if (Array.isArray(schema.enum)) add('value', () => 'later_value');
                for (const [word, change] of [['maximum', () => Number(schema.maximum) + 1], ['maxLength', () => 'x'.repeat(Number(schema.maxLength) + 1)],
                    ['maxItems', () => Array.from({ length: Number(schema.maxItems) + 1 }, () => made(schema.items, []))]] as ReadonlyArray<readonly [string, () => Json]>) {
                    if (word in schema) add('bound', change);
                }
                if (typeof schema.pattern === 'string') add('text', () => 'TEST of another form');
                add('type', (value) => (typeof value === 'number' ? 'TEST' : 5));
                for (const [member, of] of Object.entries(isObject(schema.properties) ? schema.properties : {})) {
                    if (of !== false) walk(of, [...path, { member }], `${at}.${member}`, inUnion);
                    if (required(schema).includes(member)) add('missing', (value) => Object.fromEntries(Object.entries(value as JsonObject).filter(([name]) => name !== member)));
                }
                if (typesOf(schema).includes('object')) add('member', (value) => ({ ...(value as JsonObject), later: 'TEST' }));
                if (isObject(schema.items)) walk(schema.items, [...path, 'item'], `${at}[]`, inUnion);
            };
            walk(answered, [], String(operation.operationId), false);
        }
    }
    return found;
}
