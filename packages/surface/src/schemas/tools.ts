// The opened tools' schemas (packages/masker-wire/src/tools.ts): each tool's sealed payload, its Spaces and its call's members as
// its entry writes them, and the one reply every tool answers, the tool's data beside the presentation. The payload's members are read by
// the masker for what it masks and by the tool, in the core, for what they mean: a call the tool cannot read is refused by name in its reply,
// with its code and its next step (problems.ts, TOOL_REFUSALS).

import {
    AMOUNT_OPERAND, COLUMN_MOST, COMPARATORS, COMPUTE_MOST_VALUES, CURSOR_MOST, CURSOR_TEXT, DAY, DOCUMENT_ID, FIELD_NAME, MEMORY_ID, OPENED_TOOLS, OPENED_TOOL_NAMES, PLAIN_NUMBER, PLAN_MOST_STEPS,
    ROW_ID_MOST_UNITS, ROW_LABEL_MOST_UNITS, STEP_OPS, TYPE_NAME, WHOLE_LEAST, WHOLE_MOST, WRITER, WRITERS_MOST, type OpenedToolName, type ToolMember,
} from '../../../masker-wire/src/index.ts';
import { MINTED_SPACE_ID } from '../../../seal/src/formats.ts';
import { z, annotate, component, exclusive } from '../zod.ts';
import { TOOL_REFUSALS } from '../problems.ts';
import { Presentation } from './common.ts';
import { writtenMembers } from './content.ts';

/**
 * A plan's steps in the forms the masker holds them to (packages/masker-wire/src/plan.ts, planFault): an operation and the keys it may read,
 * each of its form, an earlier step named {"step": n}. Which keys each operation reads, and that a step names only steps before it, are the
 * masker's to hold, and the core's to refuse by name.
 */
function planSchema(): z.ZodType {
    const earlier = () => z.strictObject({ step: z.number().int().min(1).max(PLAN_MOST_STEPS - 1) });
    const operand = () => exclusive([z.string().regex(new RegExp(`${AMOUNT_OPERAND.source}|${PLAIN_NUMBER.source}`)), z.number(), earlier()]);
    const word = () => z.string().min(1);
    const words = () => exclusive([word(), z.array(word()).min(1)]);
    const whole = () => z.number().int().min(1).max(WHOLE_MOST);
    const wholes = () => exclusive([whole(), z.array(whole()).min(1)]);
    const place = () => z.number().int().min(-COLUMN_MOST).max(COLUMN_MOST);
    const column = () => exclusive([word(), z.array(word()).min(1), place()]);
    const lines = () => z.strictObject({
        doc: exclusive([z.string().regex(DOCUMENT_ID), z.array(z.string().regex(DOCUMENT_ID)).min(1)]).optional(), page: wholes().optional(), table: wholes().optional(),
        contains: words().optional(), contains_any: words().optional(), cell: z.object({}).catchall(exclusive([word(), z.array(word()).min(1), z.number()])).optional(),
        value: column().optional(), label: exclusive([word(), place(), z.array(column()).min(1)]).optional(), distinct: column().optional(),
        lines: wholes().optional(), from: whole().optional(), to: whole().optional(), skip: wholes().optional(),
    });
    const listed = () => z.array(z.strictObject({ id: z.string().min(1).max(ROW_ID_MOST_UNITS), label: z.string().max(ROW_LABEL_MOST_UNITS), value: operand() })).max(COMPUTE_MOST_VALUES);
    const rows = () => exclusive([listed(), earlier(), lines()]);
    const step = z.strictObject({
        op: z.enum(STEP_OPS as [string, ...string[]]), values: z.array(operand()).min(1).max(COMPUTE_MOST_VALUES).optional(), rows: rows().optional(),
        cmp: z.enum(COMPARATORS as [string, ...string[]]).optional(), threshold: operand().optional(), n: z.number().int().min(1).max(COMPUTE_MOST_VALUES).optional(),
        order: z.enum(['asc', 'desc']).optional(), a: operand().optional(), b: operand().optional(), condition: earlier().optional(), when_true: earlier().optional(),
        when_false: earlier().optional(), left: rows().optional(), right: rows().optional(),
    });
    return z.array(step).min(1).max(PLAN_MOST_STEPS);
}

/**
 * A member's schema, by its kind, with its description: the forms the masker holds it to -- a field's and a filter's name among them
 * (propertyNames), a cursor's texts --, so that an SDK or an MCP host refuses a call off them by its member, before it is sealed.
 */
function memberSchema(member: ToolMember): z.ZodType {
    const text = () => z.string().min(1);
    const document = () => z.string().regex(DOCUMENT_ID);
    const whole = () => z.number().int().min(member.least ?? 1).max(WHOLE_MOST);
    const day = () => z.string().regex(DAY);
    // A field's value, or a value of a filter of no name of its own: a text the masker masks, or a number; fields by their names' form.
    const value = () => exclusive([z.string(), z.number()]);
    const fieldValues = () => z.record(z.string().regex(FIELD_NAME), value());
    const schema = ((): z.ZodType => {
        switch (member.kind) {
            case 'identity': case 'words': return text();
            case 'wordsOrList': return exclusive([text(), z.array(text()).min(1)]);
            case 'document': return document();
            case 'documents': return exclusive([document(), z.array(document()).min(1)]);
            case 'type': return z.string().regex(TYPE_NAME);
            case 'whole': return whole();
            case 'wholes': return exclusive([whole(), z.array(whole()).min(1)]);
            case 'period': return exclusive([day(), z.array(day()).min(2).max(2)]);
            case 'choice': return z.enum(member.choices as [string, ...string[]]);
            case 'cursor': return z.array(exclusive([z.string().regex(CURSOR_TEXT), z.number().int().min(WHOLE_LEAST).max(WHOLE_MOST)])).min(1).max(CURSOR_MOST);
            // Its places by their position, as the masker and the core read them: a Space's id, then a record's.
            case 'record': return z.tuple([z.string().regex(MINTED_SPACE_ID), z.string().regex(MEMORY_ID)]);
            case 'fieldValues': return fieldValues();
            case 'contains': return exclusive([text(), z.array(text()).min(1), fieldValues()]);
            case 'cells': return z.object({}).catchall(exclusive([z.string(), z.array(z.string()).min(1), z.number()]));
            case 'filters': return z.object(Object.fromEntries(Object.entries(member.filters ?? {}).map(([name, filter]) => [name, memberSchema(filter).optional()]))).catchall(value());
            case 'plan': return planSchema();
            case 'writers': return z.array(z.string().regex(WRITER)).min(1).max(WRITERS_MOST);
        }
    })();
    // The filters' names, their own and a field's, of a field's form: zod writes the form of a record's names alone; writers each once.
    const names = member.kind === 'filters' ? { propertyNames: { type: 'string', pattern: FIELD_NAME.source } } : member.kind === 'writers' ? { uniqueItems: true } : {};
    return annotate(schema, { description: member.description, ...names });
}

/** What is said of a tool's filters beside its words, masked as a question's: nothing of a tool that takes none. */
export const filtersAsRows = (name: OpenedToolName): string => (Object.values<ToolMember>(OPENED_TOOLS[name].members).some(({ kind }) => kind === 'filters')
    ? ", a filter's value, of a field or of a column, as its rows write it" : '');

/** A tool's payload's component id: its name in PascalCase, `Payload` after it, which names its envelope's operation. */
export const toolPayloadId = (name: OpenedToolName): string => `${name.split('_').map((word) => word[0]!.toUpperCase() + word.slice(1)).join('')}Payload`;

/** Each opened tool's payload, by its name: strict, its Spaces first, then its call's members. */
export const TOOL_PAYLOADS: Readonly<Record<OpenedToolName, z.ZodType>> = Object.freeze(Object.fromEntries(OPENED_TOOL_NAMES.map((name) => {
    const members = OPENED_TOOLS[name].members as Readonly<Record<string, ToolMember>>;
    const shape: Record<string, z.ZodType> = {
        spaces: annotate(z.array(z.string().regex(MINTED_SPACE_ID)).min(1).max(50), { uniqueItems: true, description: "The Spaces read, the envelope's own first." }),
    };
    for (const [member, spec] of Object.entries(members)) shape[member] = spec.required === true ? memberSchema(spec) : memberSchema(spec).optional();
    return [name, component(toolPayloadId(name), annotate(z.strictObject(shape), {
        description: `The payload in clear inside the envelope of ${name}, read strictly by the masker: its Spaces, and the tool's call, its clear words masked as a question's${filtersAsRows(name)}.`,
    }))];
})) as unknown as Record<OpenedToolName, z.ZodType>);

/**
 * What a tool's row says of its writing beside its own members, as a search's row says it (SearchRow), snake_case as the tools write
 * theirs: a passage's, a record's, a table's once a table, a page's read once the page. A record whose document the reader does not read shows no version.
 */
const writingMembers = (): Record<string, z.ZodType> => Object.fromEntries(Object.entries((({ writtenAt, ...rest }) => ({ written_at: writtenAt, ...rest }))(
    writtenMembers(annotate(z.number().int().min(1).nullable(), { description: "Its document's version the row is of; null for a record whose document the reader does not read." }))))
    .map(([name, member]) => [name, member.optional()]));

export const RowWriting = component('RowWriting', annotate(z.looseObject(writingMembers()), {
    description: "A tool's row, its own members as its tool writes them and its writing: every member of the writing on a row that has one, none on "
        + 'a table\'s line, whose table carries it, or on a passage of a page read, whose page does.',
}));

export const ToolResult = component('ToolResult', annotate(z.looseObject({
    data: annotate(z.looseObject({
        ...writingMembers(),
        rows: z.array(RowWriting).optional(), tables: z.array(RowWriting).optional(), passages: z.array(RowWriting).optional(), records: z.array(RowWriting).optional(),
        error: annotate(z.string(), { description: 'The call refused by the tool, in words a model reads: what it cannot read, by its name, and never a value.' }).optional(),
        code: annotate(z.string().regex(/^[a-z][a-z0-9_]*$/), { description: `Beside error alone, for a program: ${Object.keys(TOOL_REFUSALS).join(', ')}.` }).optional(),
        nextStep: annotate(z.string(), { description: 'Beside error alone: what its caller does next, one sentence.' }).optional(),
    }), {
        description: "The tool's reply, masked as the memory holds it, as the agent reads it: its rows, each with its writing (RowWriting), a page read "
            + 'with its page\'s, its counts, whether it is complete and where the next page starts; or { error, code, nextStep }, the call refused by '
            + 'the name of what it cannot read.',
    }),
    presentation: Presentation,
}), { description: "An opened tool's answer: the plaintext of the encrypted reply (gbcrep/1), the tool's data and its presentation." }));
