// A tool's call member by member, as its entry reads it (packages/masker-wire/src/tools.ts): the one walk of tool.mask, an outside agent's
// call (calls/toolMask.ts), and of the completion, the search agent's (calls/completion.ts). An identity masked: a client's tag or key as
// written, its text handed on as no text where its masking is no whole tag; a model's text and tags masked as its answer's are, handed on as
// masked, its own words as it wrote them; words, a column's name, a field's or a filter's text and a plan's texts masked; every other member
// as written, its grammar holding no text. A name where the call names the catalog is held to the catalog the core read, one it does not
// hold marking its member. Each caller's `take` masks its texts its way.

import { ERASURE_KEY, LINES_TYPE, isStepName, type ToolMember } from '../../../../packages/masker-wire/src/index.ts';
import { TIER12_TYPES } from '../../../../packages/gbtag/src/index.ts';

/** An identity as a reply writes it: a Tier 1 or 2 tag of gbtag/1, or a person's erasure key, whole. */
const WRITTEN_IDENTITY = new RegExp(`^\\[(?:${TIER12_TYPES.join('|')})_[0-9a-f]{16}\\]$`);
const isWrittenIdentity = (text: string): boolean => WRITTEN_IDENTITY.test(text.trim()) || ERASURE_KEY.test(text.trim());

/** A text worth the masking: one with a character a name could stand in. An empty one is passed on, which the tool refuses by name. */
const holdsWords = (text: string): boolean => text.trim() !== '';

/**
 * What a filter asks a text of: a field of the call's type, or a column of its lines, and whether of a part of what a field holds. And `within`, where the store looks for the text
 * inside what a row holds, a line, a cell or a value: there a rare name's tag would stand in the place of letters that longer words hold too, `pay` of `payment`.
 */
export type AskedOf = { readonly field?: string; readonly part?: true; readonly within?: true };
/** A text's masking asked, and what a filter asks it of, where one does; what it became, once every text is masked. */
export type Take = (text: string, of?: AskedOf) => () => string;
export type Built = () => unknown;
const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Words masked: a text, each handed to `take`, with what it is asked of, which answers the masked text's place; anything else, a number, as written. */
const words = (value: unknown, take: Take, of?: AskedOf): Built => {
    if (Array.isArray(value)) {
        const items = value.map((item) => words(item, take, of));
        return () => items.map((item) => item());
    }
    return typeof value === 'string' && holdsWords(value) ? take(value, of) : () => value;
};

/** An object's members by name, each name as `named` reads it and each value as `valued` does. */
function members(value: Readonly<Record<string, unknown>>, named: (name: string) => () => string, valued: (name: string, held: unknown) => Built): Built {
    const built = Object.entries(value).map(([name, held]) => [named(name), valued(name, held)] as const);
    return () => Object.fromEntries(built.map(([name, held]) => [name(), held()]));
}

/** The names a call writes where it names the catalog: the fields its type has, none for the lines; and the members a name is no field's in. */
export type Names = { readonly fields: ReadonlySet<string>; readonly unknown: Set<string> };

/**
 * A member as its kind reads it, at its path in the call, its shape the payload reader's to hold (envelope/payload.ts, readToolPayload);
 * `model`, a model's call, whose identity is masked whatever it holds, a tag held to where it comes from (calls/completion.ts).
 */
export function walk(value: unknown, member: ToolMember, take: Take, names: Names, path: string, model = false): Built {
    const asWritten = (name: string) => () => name;
    // A field's name the type does not have marks the member it stands in: the call goes back with none of its names.
    const field = (name: string) => { if (!names.fields.has(name)) names.unknown.add(path); return asWritten(name); };
    switch (member.kind) {
        case 'identity': {
            if (typeof value !== 'string' || !holdsWords(value) || (isWrittenIdentity(value) && !(model && WRITTEN_IDENTITY.test(value.trim())))) return () => value;
            const masked = take(value);
            // A client's identity the masking took for no whole tag reaches the core as no text, which the tool refuses by name; a model's
            // reaches it as masked -- a tag, the user's parts tagged, the rest as it wrote them --, which the tool reads or refuses with its next step.
            return () => (model ? masked() : isWrittenIdentity(masked()) ? masked() : '');
        }
        case 'words': return words(value, take);
        case 'wordsOrList': return words(value, take, { within: true });
        case 'fieldValues': return isObject(value) ? members(value, field, (name, held) => words(held, take, { field: name })) : () => value;
        case 'contains': return isObject(value) ? members(value, field, (name, held) => words(held, take, { field: name, part: true, within: true })) : words(value, take, { within: true });
        // A column's name is the table's text, as its first line writes it, and asked whole.
        case 'cells': return isObject(value) ? members(value, (name) => (holdsWords(name) ? take(name) : asWritten(name)), (name, held) => words(held, take, { field: name, within: true })) : () => value;
        case 'filters': {
            const filters = member.filters ?? {};
            return isObject(value) ? members(value, (name) => (Object.hasOwn(filters, name) ? asWritten(name) : field(name)),
                (name, held) => (Object.hasOwn(filters, name) ? walk(held, filters[name]!, take, names, `${path}.${name}`, model) : words(held, take, { field: name }))) : () => value;
        }
        case 'plan': return Array.isArray(value) ? list(value.map((step) => (isObject(step) ? members(step, asWritten, (key, held) => stepMember(key, held, take)) : () => step))) : () => value;
        default: return () => value;
    }
}

/** A list of members built in its order. */
const list = (items: readonly Built[]): Built => () => items.map((item) => item());
/** A column as a step's lines name it: its name masked as a cell's column's is, a list of names each, a cell's place as written. */
const columnOf = (value: unknown, take: Take): Built => (Array.isArray(value) ? list(value.map((item) => columnOf(item, take))) : words(value, take));

/**
 * A plan's step's member, its shape the payload reader's to hold (packages/masker-wire/src/plan.ts, planHolds): rows listed, their ids and
 * labels masked as words; a table's lines, their words, columns' names and cells' texts masked as a question's; an earlier step's result,
 * an operand, an operation and a number as written.
 */
export function stepMember(key: string, value: unknown, take: Take): Built {
    if (key !== 'rows' && key !== 'left' && key !== 'right') return () => value;
    if (Array.isArray(value)) {
        return list(value.map((row) => (isObject(row) ? members(row, (name) => () => name, (name, held) => (name === 'value' ? () => held : words(held, take))) : () => row)));
    }
    if (!isObject(value) || isStepName(value)) return () => value;
    return members(value, (name) => () => name, (name, held) => {
        switch (name) {
            case 'contains': case 'contains_any': return words(held, take, { within: true });
            case 'cell': return isObject(held) ? members(held, (column) => (holdsWords(column) ? take(column) : () => column), (_, texts) => words(texts, take, { within: true })) : () => held;
            case 'value': case 'distinct': case 'label': return columnOf(held, take);
            default: return () => held;
        }
    });
}

/** The fields of the type a call names, none for the lines; null where the catalog holds no such type, or the call names none. */
export function fieldsOf(call: Readonly<Record<string, unknown>>, entry: Readonly<Record<string, ToolMember>>, catalog: ReadonlyMap<string, ReadonlySet<string>>):
    { readonly member: string; readonly fields: ReadonlySet<string> | null } | null {
    const member = Object.keys(entry).find((name) => entry[name]!.kind === 'type');
    if (member === undefined) return null;
    const type = call[member];
    return { member, fields: type === LINES_TYPE ? new Set() : typeof type === 'string' ? catalog.get(type) ?? null : null };
}
