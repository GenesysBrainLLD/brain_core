// The rule of a type's contract (services/core/src/catalog/contractRule.ts) rendered at build, by ./emit.ts: core.type_contract_ok in
// PL/pgSQL, the TypeScript validator the schema step calls, and the rule's vectors as the rows tools/db/type-contract.sql calls the
// function on. Each check of the rule renders as a value never NULL in SQL and never undefined in TypeScript, a text one false where
// its value is no string, so that the two read every input alike: the vectors hold each (tools/db/type-contract.sql, the catalog's
// contractRule.test.ts), and services/core/src/repositories/typeCatalog.test.ts the two alike on contracts no vector holds.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTRACT_ARGUMENTS, CONTRACT_RULE, type ContractPart, type RuleCheck, type RuleStep, type RuleValue, type TextList } from '../../services/core/src/catalog/contractRule.ts';
import { REDACTED_PLACEHOLDER as REDACTED } from '../../services/core/src/schema/columns.ts';
import { NUMBER_LEAST, NUMBER_MOST } from '../../packages/masker-wire/src/typed.ts';

/** The rule and the vectors the rendering reads, and the files it writes, each of these held to it by gate 15. */
export const RULE_FILE = 'services/core/src/catalog/contractRule.ts';
export const CONTRACT_SQL = 'services/core/db/type_contract_ok.sql';
export const CONTRACT_TS = 'services/core/src/catalog/contractFault.ts';
export const VECTORS = 'services/core/src/catalog/contract-vectors.json';
export const VECTORS_SQL = 'tools/db/type-contract-vectors.sql';

/**
 * What the rendering reads and writes beside the schema: the rule, the module, the vocabulary and the field kinds it imports
 * (packages/masker-wire/src/typed.ts, a declared type's and a typed write's), the vectors, the validator and the rows.
 */
export const CONTRACT_FILES = [
    RULE_FILE, 'services/core/src/catalog/typeContract.ts', 'services/core/src/catalog/base-vocabulary.json', 'packages/masker-wire/src/typed.ts', VECTORS,
    CONTRACT_TS, VECTORS_SQL,
] as const;

/** A vector of the rule: its arguments, each SQL's NULL or a JSON value, and the part the rule refuses first, null for one contract. */
export type ContractVector = { readonly what: string; readonly args: Readonly<Record<ContractPart, 'NULL' | { readonly json: unknown }>>; readonly fault: ContractPart | null };

const LISTS: readonly TextList[] = ['field_names', 'field_types', 'days', 'period_words', 'key_names', 'seen'];
const camel = (name: string): string => name.replace(/_([a-z])/gu, (_, c: string) => c.toUpperCase());
const sqlText = (text: string): string => `'${text.replaceAll("'", "''")}'`;
const isText = (value: RuleValue): boolean => ('arg' in value ? CONTRACT_ARGUMENTS.find((a) => a.name === value.arg)!.sql === 'text' : 'at' in value);

// ------------------------------------------------------------------------------------------------------------- SQL

function sqlValue(value: RuleValue): string {
    if ('arg' in value) return value.arg;
    if ('item' in value) return value.item;
    if ('member' in value) return `(${sqlValue(value.of)} -> ${sqlText(value.member)})`;
    return `${value.take}[array_position(${value.in}, ${sqlTextOf(value.at)})]`;
}

/** A value's text: a text's own; a JSON string's, read as text. */
const sqlTextOf = (value: RuleValue): string => (isText(value) ? sqlValue(value) : `(${sqlValue(value)} #>> '{}')`);

/** A text check: on a JSON value, false where it is no string; on a text, false where it is NULL. */
function sqlOnText(value: RuleValue, test: (text: string) => string): string {
    return isText(value) ? `coalesce(${test(sqlValue(value))}, false)`
        : `(CASE WHEN jsonb_typeof(${sqlValue(value)}) = 'string' THEN ${test(`(${sqlValue(value)} #>> '{}')`)} ELSE false END)`;
}

const sqlArray = (texts: readonly string[]): string => `ARRAY[${texts.map(sqlText).join(', ')}]::text[]`;

function sqlCheck(check: RuleCheck): string {
    if ('isNull' in check) return `(${sqlValue(check.isNull)} IS NULL)`;
    if ('json' in check) return `(jsonb_typeof(${sqlValue(check.of)}) IS NOT DISTINCT FROM ${sqlText(check.json)})`;
    if ('dateHeld' in check) {
        // A year from 0001, a month of it, or a day that month holds, leap years the Gregorian calendar's: the casts behind the form's match alone.
        return sqlOnText(check.dateHeld, (t) => {
            const [year, month, day] = [`substr(${t}, 1, 4)::int`, `substr(${t}, 6, 2)::int`, `substr(${t}, 9, 2)::int`];
            const leap = `(${year} % 4 = 0 AND (${year} % 100 <> 0 OR ${year} % 400 = 0))`;
            const days = `(CASE ${month} WHEN 2 THEN CASE WHEN ${leap} THEN 29 ELSE 28 END WHEN 4 THEN 30 WHEN 6 THEN 30 WHEN 9 THEN 30 WHEN 11 THEN 30 ELSE 31 END)`;
            return `(CASE WHEN ${t} ~ '^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$' THEN ${year} >= 1 AND (length(${t}) = 4 OR (${month} BETWEEN 1 AND 12 `
                + `AND (length(${t}) = 7 OR ${day} BETWEEN 1 AND ${days}))) ELSE false END)`;
        });
    }
    if ('numberHeld' in check) {
        const n = `(${sqlValue(check.numberHeld)})::numeric`;
        return `(CASE WHEN jsonb_typeof(${sqlValue(check.numberHeld)}) = 'number' THEN abs(${n}) <= ${NUMBER_MOST} AND (${n} = 0 OR abs(${n}) >= ${NUMBER_LEAST.toFixed(6)}) ELSE false END)`;
    }
    if ('length' in check) {
        const v = sqlValue(check.length);
        const within = check.to === undefined ? `jsonb_array_length(${v}) >= ${check.from}` : `jsonb_array_length(${v}) BETWEEN ${check.from} AND ${check.to}`;
        return `(CASE WHEN jsonb_typeof(${v}) = 'array' THEN ${within} ELSE false END)`;
    }
    if ('keys' in check) {
        const v = sqlValue(check.keys);
        return `(CASE WHEN jsonb_typeof(${v}) = 'object' THEN ${v} ?& ${sqlArray(check.required)} AND ${v} - ${sqlArray(check.allowed)} = '{}'::jsonb ELSE false END)`;
    }
    if ('hasKey' in check) return `(CASE WHEN jsonb_typeof(${sqlValue(check.of)}) = 'object' THEN ${sqlValue(check.of)} ? ${sqlText(check.hasKey)} ELSE false END)`;
    if ('oneKeyOf' in check) {
        const v = sqlValue(check.of);
        return `(CASE WHEN jsonb_typeof(${v}) = 'object' THEN ${check.oneKeyOf.map((key) => `(${v} ? ${sqlText(key)})::integer`).join(' + ')} = 1 ELSE false END)`;
    }
    if ('matches' in check) return sqlOnText(check.of, (text) => `${text} ~ ${sqlText(check.matches)}`);
    if ('among' in check) return sqlOnText(check.of, (text) => `${text} = ANY (${sqlArray(check.among)})`);
    if ('erasable' in check) {
        return sqlOnText(check.of, (text) => `char_length(replace(${text}, ${sqlText(REDACTED)}, '_')) BETWEEN ${check.erasable[0]} AND ${check.erasable[1]}`);
    }
    if ('inList' in check) return sqlOnText(check.of, (text) => `${text} = ANY (${check.inList})`);
    if ('emptyList' in check) return `(cardinality(${check.emptyList}) = 0)`;
    if ('same' in check) {
        const [a, b] = check.same.map(sqlValue) as [string, string];
        return `(CASE WHEN jsonb_typeof(${a}) = 'string' AND jsonb_typeof(${b}) = 'string' THEN (${a} #>> '{}') = (${b} #>> '{}') ELSE false END)`;
    }
    if ('not' in check) return `(NOT ${sqlCheck(check.not)})`;
    if ('all' in check) return `(${check.all.map(sqlCheck).join(' AND ')})`;
    return `(${check.any.map(sqlCheck).join(' OR ')})`;
}

function sqlSteps(steps: readonly RuleStep[], indent: string, loops: { n: number }): string[] {
    return steps.flatMap((step): string[] => {
        if ('require' in step) return [`${indent}IF NOT ${sqlCheck(step.require)} THEN`, `${indent}    RETURN false;`, `${indent}END IF;`];
        if ('fail' in step) return [`${indent}RETURN false;`];
        if ('when' in step) return [`${indent}IF ${sqlCheck(step.when)} THEN`, ...sqlSteps(step.then, `${indent}    `, loops), `${indent}END IF;`];
        if ('each' in step) {
            const i = `i${++loops.n}`;
            return [`${indent}FOR ${i} IN 0 .. jsonb_array_length(${sqlValue(step.each)}) - 1 LOOP`, `${indent}    ${step.as} := ${sqlValue(step.each)} -> ${i};`,
                ...sqlSteps(step.do, `${indent}    `, loops), `${indent}END LOOP;`];
        }
        if ('add' in step) return [`${indent}named := ${sqlTextOf(step.add)};`, `${indent}${step.to} := ${step.to} || named;`];
        if ('empty' in step) return [`${indent}${step.empty} := '{}';`];
        const i = `i${++loops.n}`;
        const group = sqlValue(step.apartFromGroups);
        return [`${indent}FOR ${i} IN 0 .. jsonb_array_length(kept_groups) - 1 LOOP`, `${indent}    IF ${group} @> (kept_groups -> ${i}) OR (kept_groups -> ${i}) @> ${group} THEN`,
            `${indent}        RETURN false;`, `${indent}    END IF;`, `${indent}END LOOP;`, `${indent}kept_groups := kept_groups || jsonb_build_array(${group});`];
    });
}

/** The names each loop of the rule gives its element, each once. */
function itemsOf(steps: readonly RuleStep[]): string[] {
    return [...new Set(steps.flatMap((step): string[] => ('each' in step ? [step.as, ...itemsOf(step.do)] : 'when' in step ? itemsOf(step.then) : [])))];
}

/** core.type_contract_ok, the rule in PL/pgSQL. */
export function contractSql(): string {
    const loops = { n: 0 };
    const body = CONTRACT_RULE.flatMap((part) => [`    -- ${part.part}`, ...sqlSteps(part.steps, '    ', loops)]);
    const items = itemsOf(CONTRACT_RULE.flatMap((part) => part.steps));
    return [
        '-- core.type_contract_ok(jsonb, jsonb, jsonb, jsonb, text, jsonb, text) -> whether a type\'s fields, unit key, personal values, period,',
        '-- succession, subject and reference make one contract: rules no CHECK can read inline, jsonb_array_elements() being a set. Written by',
        '-- ./tools/emit-ddl from the rule\'s one description (services/core/src/catalog/contractRule.ts), as its TypeScript validator is, and',
        '-- held to it by gate 15: never edited here. Not STRICT, a NULL period or reference being a meaning; false on any shape, never NULL nor',
        '-- an error; PL/pgSQL by position with no query, its path pinned. tools/db/type-contract.sql calls it on the rule\'s vectors.',
        `CREATE OR REPLACE FUNCTION "core"."type_contract_ok"(${CONTRACT_ARGUMENTS.map((a) => `"${a.name}" ${a.sql}`).join(', ')})`,
        'RETURNS boolean',
        'LANGUAGE plpgsql',
        'IMMUTABLE PARALLEL SAFE',
        'SET search_path = pg_catalog, pg_temp',
        'AS $type_contract_ok$',
        'DECLARE',
        ...LISTS.map((list) => `    ${list} text[] := '{}';`),
        '    kept_groups jsonb := \'[]\';',
        '    named text;',
        ...items.map((item) => `    ${item} jsonb;`),
        'BEGIN',
        ...body,
        '    RETURN true;',
        'END',
        '$type_contract_ok$;',
        '',
    ].join('\n');
}

// ------------------------------------------------------------------------------------------------------------- TypeScript

function tsValue(value: RuleValue): string {
    if ('arg' in value) return camel(value.arg);
    if ('item' in value) return camel(value.item);
    if ('member' in value) return `memberOf(${tsValue(value.of)}, ${JSON.stringify(value.member)})`;
    return `${camel(value.take)}[${camel(value.in)}.indexOf(${tsValue(value.at)} as string)]`;
}

/** A text check: false where its value is no string. */
const tsOnText = (value: RuleValue, test: (text: string) => string): string => `(typeof ${tsValue(value)} === 'string' && ${test(`(${tsValue(value)} as string)`)})`;

const tsList = (texts: readonly string[]): string => `(${JSON.stringify(texts)} as readonly string[])`;

function tsCheck(check: RuleCheck): string {
    if ('isNull' in check) return `(${tsValue(check.isNull)} === undefined)`;
    if ('json' in check) {
        const v = tsValue(check.of);
        return check.json === 'array' ? `Array.isArray(${v})` : check.json === 'object' ? `isPlain(${v})` : `(typeof ${v} === '${check.json}')`;
    }
    if ('numberHeld' in check) return `(typeof ${tsValue(check.numberHeld)} === 'number' && numberDigits(${tsValue(check.numberHeld)} as number) !== null)`;
    if ('dateHeld' in check) return tsOnText(check.dateHeld, (text) => `dateHolds(${text})`);
    if ('length' in check) {
        const n = `(${tsValue(check.length)} as readonly unknown[]).length`;
        return `(Array.isArray(${tsValue(check.length)}) && ${n} >= ${check.from}${check.to === undefined ? '' : ` && ${n} <= ${check.to}`})`;
    }
    if ('keys' in check) {
        const v = tsValue(check.keys);
        return `(isPlain(${v}) && ${tsList(check.required)}.every((k) => Object.hasOwn(${v} as object, k)) && Object.keys(${v} as object).every((k) => ${tsList(check.allowed)}.includes(k)))`;
    }
    if ('hasKey' in check) return `(isPlain(${tsValue(check.of)}) && Object.hasOwn(${tsValue(check.of)} as object, ${JSON.stringify(check.hasKey)}))`;
    if ('oneKeyOf' in check) {
        const v = tsValue(check.of);
        return `(isPlain(${v}) && ${tsList(check.oneKeyOf)}.filter((k) => Object.hasOwn(${v} as object, k)).length === 1)`;
    }
    if ('matches' in check) return tsOnText(check.of, (text) => `new RegExp(${JSON.stringify(check.matches)}, 'u').test(${text})`);
    if ('among' in check) return tsOnText(check.of, (text) => `${tsList(check.among)}.includes(${text})`);
    if ('erasable' in check) return tsOnText(check.of, (text) => `erasable(${text}) >= ${check.erasable[0]} && erasable(${text}) <= ${check.erasable[1]}`);
    if ('inList' in check) return tsOnText(check.of, (text) => `${camel(check.inList)}.includes(${text})`);
    if ('emptyList' in check) return `(${camel(check.emptyList)}.length === 0)`;
    if ('same' in check) {
        const [a, b] = check.same.map(tsValue) as [string, string];
        return `(typeof ${a} === 'string' && typeof ${b} === 'string' && ${a} === ${b})`;
    }
    if ('not' in check) return `!${tsCheck(check.not)}`;
    if ('all' in check) return `(${check.all.map(tsCheck).join(' && ')})`;
    return `(${check.any.map(tsCheck).join(' || ')})`;
}

function tsSteps(part: ContractPart, steps: readonly RuleStep[], indent: string): string[] {
    return steps.flatMap((step): string[] => {
        if ('require' in step) return [`${indent}if (!${tsCheck(step.require)}) return '${part}';`];
        if ('fail' in step) return [`${indent}return '${part}';`];
        if ('when' in step) return [`${indent}if (${tsCheck(step.when)}) {`, ...tsSteps(part, step.then, `${indent}    `), `${indent}}`];
        if ('each' in step) return [`${indent}for (const ${camel(step.as)} of ${tsValue(step.each)} as readonly unknown[]) {`, ...tsSteps(part, step.do, `${indent}    `), `${indent}}`];
        if ('add' in step) return [`${indent}${camel(step.to)}.push(${tsValue(step.add)} as string);`];
        if ('empty' in step) return [`${indent}${camel(step.empty)}.length = 0;`];
        const group = `(${tsValue(step.apartFromGroups)} as readonly unknown[])`;
        return [`${indent}if (keptGroups.some((kept) => holds(kept, ${group}) || holds(${group}, kept))) return '${part}';`, `${indent}keptGroups.push(${group});`];
    });
}

/** The validator, the rule in TypeScript. */
export function contractTypeScript(): string {
    const parameters = CONTRACT_ARGUMENTS.map((a) => `${camel(a.name)}: unknown`).join(', ');
    return [
        '// The validator of a type\'s contract: written by ./tools/emit-ddl from the rule\'s one description (./contractRule.ts), as',
        '// core.type_contract_ok is (services/core/db/type_contract_ok.sql), and held to it by gate 15: never edited here. An argument',
        '// undefined is SQL\'s NULL, a null JSON\'s; a text counts [REDACTED] as one, so that an erasure keeps a type admitted.',
        '',
        'import { dateHolds, numberDigits } from \'../../../../packages/masker-wire/src/typed.ts\';',
        'import type { ContractPart } from \'./contractRule.ts\';',
        '',
        'const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === \'object\' && value !== null && !Array.isArray(value);',
        'const memberOf = (value: unknown, name: string): unknown => (isPlain(value) && Object.hasOwn(value, name) ? value[name] : undefined);',
        `const erasable = (text: string): number => [...text.replaceAll(${JSON.stringify(REDACTED)}, '_')].length;`,
        'const holds = (list: readonly unknown[], other: readonly unknown[]): boolean => other.every((one) => list.includes(one));',
        '',
        '/** Which document or member of a type\'s contract fails the rule first, in the rule\'s order, or null where they are one contract. */',
        `export function contractFault(${parameters}): ContractPart | null {`,
        ...LISTS.map((list) => `    const ${camel(list)}: string[] = [];`),
        '    const keptGroups: Array<readonly unknown[]> = [];',
        ...CONTRACT_RULE.flatMap((part) => [`    // ${part.part}`, ...tsSteps(part.part, part.steps, '    ')]),
        '    return null;',
        '}',
        '',
    ].join('\n');
}

// ------------------------------------------------------------------------------------------------------------- the vectors

/** The rule's vectors, as the repository holds them. */
export function contractVectors(repo: string): ContractVector[] {
    return JSON.parse(readFileSync(join(repo, VECTORS), 'utf8')) as ContractVector[];
}

/** An argument of a vector as SQL writes it: NULL, or its JSON as jsonb, or its string as text. */
function sqlArgument(name: ContractPart, value: 'NULL' | { readonly json: unknown }): string {
    const type = CONTRACT_ARGUMENTS.find((a) => a.name === name)!.sql;
    if (value === 'NULL') return `NULL::${type}`;
    if (type === 'text') {
        if (typeof value.json !== 'string') throw new Error(`${VECTORS}: ${name} is text, a JSON string or NULL`);
        return sqlText(value.json);
    }
    return `${sqlText(JSON.stringify(value.json))}::jsonb`;
}

/** The vectors as the rows tools/db/type-contract.sql reads, in pg_temp, each saying how many they are. */
export function vectorsSql(vectors: readonly ContractVector[]): string {
    return [
        '-- The rule of a type\'s contract\'s vectors as rows: written by ./tools/emit-ddl from services/core/src/catalog/contract-vectors.json,',
        '-- the one set the function and its TypeScript validator are held to, each argument SQL\'s NULL or a JSON value. Run by',
        '-- tools/db/check.ts in the session it then runs tools/db/type-contract.sql in, which reads them; held to its rendering by gate 15.',
        'SET search_path TO pg_catalog, pg_temp;',
        'CREATE TEMPORARY TABLE type_contract_vectors (n integer, total integer, what text, fields jsonb, unit_key jsonb, personal_values jsonb,',
        '    period jsonb, succession text, subject jsonb, reference text, fault text);',
        'INSERT INTO type_contract_vectors VALUES',
        vectors.map((v, n) => `    (${n + 1}, ${vectors.length}, ${sqlText(v.what)}, ${CONTRACT_ARGUMENTS.map((a) => sqlArgument(a.name, v.args[a.name])).join(', ')}, ${v.fault === null ? 'NULL' : sqlText(v.fault)})`).join(',\n') + ';',
        '',
    ].join('\n');
}
