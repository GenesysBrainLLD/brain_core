// The account service's tables of both SDKs, written by ./tools/emit-clients from the service's own document, pinned as
// packages/sdk/account-api.v1.json: packages/sdk/src/accountGenerated.ts and packages/anchor/python/genesysbrain/account_generated.py.
// An operation is a group and a name, `projects.list`; its inputs are flattened by the names the document gives them, its path's, its
// query's and its body's members, and two of one name refuse the generation. The service ships apart from the core, so that its table
// is no part of the core's (tools/clients/generate.ts); a shape read here for the first time refuses the generation, as there.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AccountInput, AccountOperation } from '../../packages/sdk/src/table.ts';
import {
    GenerationRefused, PYTHON_KEYWORDS, SCHEMA_REF, isObject, parsedTable, pythonLiteral, pythonSchemas, tsKey, typescriptType, type Json, type JsonObject,
} from './render.ts';

/** The service's document as this repository holds it: the service's own emission, pinned whole and never edited here. */
export const ACCOUNT_SOURCE = 'packages/sdk/account-api.v1.json';

/** Where each of the service's tables is committed. */
export const ACCOUNT_GENERATED = Object.freeze({
    typescript: 'packages/sdk/src/accountGenerated.ts',
    python: 'packages/anchor/python/genesysbrain/account_generated.py',
});

/** The inputs that carry a secret, which the document cannot mark on a value of several forms: known to the process before a refusal quotes one. */
const SECRET_INPUTS: ReadonlySet<string> = new Set(['credential']);

/** The names of the clients' own functions beside the groups, which no group takes. */
const OWN_NAMES: ReadonlySet<string> = new Set(['address', 'call', 'paginate']);

/** The keywords of a call of the Python client's own, which no input takes. */
const PYTHON_OWN: ReadonlySet<string> = new Set(['answered', 'page']);

const SPLIT_ID = /^(?<group>[a-z][A-Za-z]*)\.(?<name>[a-z][A-Za-z]*)$/;
const INPUT_NAME = /^[a-z][a-z0-9_]*$/;
const METHODS: ReadonlySet<string> = new Set(['get', 'post', 'put', 'patch', 'delete']);

/** A group's or an operation's name in Python's spelling: managementKeys is management_keys. */
const pythonWords = (name: string): string => name.replace(/[A-Z]/gu, (letter) => `_${letter.toLowerCase()}`);

/** An input's name as a Python keyword argument: a keyword of the language takes a last underscore, from_. */
const pythonArgument = (name: string): string => (PYTHON_KEYWORDS.has(name) ? `${name}_` : name);

export type AccountTable = { readonly operations: readonly AccountOperation[]; readonly schemas: JsonObject };

/** The document, as `repo` holds it. */
export function readAccountDocument(repo: string): JsonObject {
    return JSON.parse(readFileSync(join(repo, ACCOUNT_SOURCE), 'utf8')) as JsonObject;
}

function jsonSchemaOf(where: string, holder: Json | undefined): Json {
    const content = isObject(holder) ? holder.content : undefined;
    const media = isObject(content) ? Object.keys(content) : [];
    const json = isObject(content) ? content['application/json'] : undefined;
    if (media.length !== 1 || !isObject(json) || json.schema === undefined) throw new GenerationRefused(`${where}: not one JSON body with its schema`);
    return json.schema;
}

function componentOf(schemas: JsonObject, where: string, schema: Json): JsonObject {
    const named = isObject(schema) && typeof schema.$ref === 'string' && schema.$ref.startsWith(SCHEMA_REF) ? schemas[schema.$ref.slice(SCHEMA_REF.length)] : schema;
    if (!isObject(named) || named.type !== 'object') throw new GenerationRefused(`${where}: a body that is no object`);
    return named;
}

function operationOf(schemas: JsonObject, method: string, path: string, given: JsonObject): AccountOperation {
    const id = String(given.operationId);
    if (!SPLIT_ID.test(id)) throw new GenerationRefused(`${method} ${path}: an operationId of no group and name: ${id}`);
    const summary = String(given.summary ?? '');
    if (summary === '' || /[\r\n\u2028\u2029]|\*\//u.test(summary)) throw new GenerationRefused(`${id}: a summary no doc comment holds`);
    const inputs: AccountInput[] = [];
    const add = (name: string, place: AccountInput['in'], required: boolean, schema: Json) => {
        if (!INPUT_NAME.test(name) || PYTHON_OWN.has(name)) throw new GenerationRefused(`${id}: an input neither SDK names: ${name}`);
        if (inputs.some((other) => other.name === name)) throw new GenerationRefused(`${id}: two inputs named ${name}`);
        inputs.push({ name, python: pythonArgument(name), in: place, required, secret: SECRET_INPUTS.has(name), schema });
    };
    for (const parameter of Array.isArray(given.parameters) ? given.parameters : []) {
        if (!isObject(parameter) || (parameter.in !== 'path' && parameter.in !== 'query') || !isObject(parameter.schema)) throw new GenerationRefused(`${id}: a parameter the generator does not place`);
        // A path's text with no grammar could hold a segment a URL's parser reads as another path.
        if (parameter.in === 'path' && parameter.schema.type !== 'integer' && typeof parameter.schema.pattern !== 'string') throw new GenerationRefused(`${id}: a path's ${String(parameter.name)} of no pattern`);
        add(String(parameter.name), parameter.in, parameter.in === 'path' || parameter.required === true, parameter.schema);
    }
    if (given.requestBody !== undefined) {
        const body = componentOf(schemas, id, jsonSchemaOf(id, given.requestBody));
        if (!isObject(body.properties) || body.additionalProperties !== false) throw new GenerationRefused(`${id}: a body whose members are not all declared`);
        const required = Array.isArray(body.required) ? body.required : [];
        for (const [name, schema] of Object.entries(body.properties)) add(name, 'body', required.includes(name), schema);
    }
    const answers = Object.entries(isObject(given.responses) ? given.responses : {}).filter(([status]) => /^2\d\d$/u.test(status));
    if (answers.length !== 1) throw new GenerationRefused(`${id}: ${answers.length} answers of success`);
    const [status, answer] = answers[0]!;
    const schema = status === '204' ? null : jsonSchemaOf(`${id} ${status}`, answer);
    const members = schema === null ? {} : componentOf(schemas, `${id} ${status}`, schema).properties ?? {};
    const names = isObject(members) ? Object.keys(members) : [];
    const secrets = names.filter((name) => isObject((members as JsonObject)[name]) && ((members as JsonObject)[name] as JsonObject)['x-gb-secret'] === true).sort();
    const paged = names.includes('items') && names.includes('next');
    if (paged && !inputs.some((input) => input.name === 'after' && input.in === 'query')) throw new GenerationRefused(`${id}: a page with no after to ask the next by`);
    return { operationId: id, method: method.toUpperCase() as AccountOperation['method'], path, summary, inputs, body: given.requestBody !== undefined, answer: schema, secrets, paged };
}

/** The service's table, read off its document: its operations by their ids, each group's name free of the clients' own. */
export function accountTable(document: JsonObject): AccountTable {
    const schemas = isObject(document.components) && isObject(document.components.schemas) ? document.components.schemas : {};
    const operations: AccountOperation[] = [];
    for (const [path, item] of Object.entries(isObject(document.paths) ? document.paths : {})) {
        for (const [method, operation] of Object.entries(isObject(item) ? item : {})) {
            if (!METHODS.has(method) || !isObject(operation)) throw new GenerationRefused(`${path}: a member that is no operation: ${method}`);
            operations.push(operationOf(schemas, method, path, operation));
        }
    }
    operations.sort((a, b) => (a.operationId < b.operationId ? -1 : 1));
    if (operations.length === 0) throw new GenerationRefused('the account service\'s document holds no operation');
    const twice = operations.find((operation, at) => operations[at + 1]?.operationId === operation.operationId);
    if (twice !== undefined) throw new GenerationRefused(`two operations named ${twice.operationId}`);
    const own = operations.find((operation) => OWN_NAMES.has(operation.operationId.split('.')[0]!));
    if (own !== undefined) throw new GenerationRefused(`${own.operationId}: a group of a name the clients have`);
    return { operations, schemas };
}

const HEAD = ['GENERATED by ./tools/emit-clients (tools/clients/account.ts) from packages/sdk/account-api.v1.json: the operations of the account',
    'service, as an SDK calls them, and their schemas. Do not edit: tools/clients/generated.test.ts refuses a table that is not the',
    'generator\'s output.'];

/** The groups in order, each with its operations. */
function groupsOf(table: AccountTable): ReadonlyArray<readonly [string, readonly AccountOperation[]]> {
    const groups = new Map<string, AccountOperation[]>();
    for (const operation of table.operations) {
        const group = operation.operationId.split('.')[0]!;
        groups.set(group, [...(groups.get(group) ?? []), operation]);
    }
    return [...groups];
}

/** An input as the TypeScript SDK's caller writes it: a secret as the text it is or in a Secret. */
const inputType = (input: AccountInput): string => (input.secret ? `Secret | ${typescriptType(input.schema, '    ')}` : typescriptType(input.schema, '    '));

function typescriptOf(table: AccountTable): string {
    const out = [...HEAD.map((line) => `// ${line}`), '', "import type { Secret } from './secret.ts';", "import type { AccountOperation, TableJson } from './table.ts';", ''];
    out.push('/** The operations of the account service, by their ids. */');
    out.push(`export type AccountOperationId =\n${table.operations.map((o) => `    | ${JSON.stringify(o.operationId)}`).join('\n')};`, '');
    out.push('/** Each operation, as the clients call it. */');
    out.push(`export const ACCOUNT_OPERATIONS: Readonly<Record<AccountOperationId, AccountOperation>> = ${parsedTable(Object.fromEntries(table.operations.map((o) => [o.operationId, o as unknown as Json])))};`, '');
    out.push('/** The schemas the operations name, as the service\'s document declares them. */');
    out.push(`export const ACCOUNT_SCHEMAS: Readonly<Record<string, TableJson>> = ${parsedTable(table.schemas)};`, '');
    for (const name of Object.keys(table.schemas).sort()) out.push(`export type ${name} = ${typescriptType(table.schemas[name], '')};`);
    out.push('', '/** Each operation\'s input: its path\'s, its query\'s and its body\'s members by their names. */', 'export type AccountInputs = {');
    for (const operation of table.operations) {
        const lines = operation.inputs.map((input) => `        readonly ${tsKey(input.name)}${input.required ? '' : '?'}: ${inputType(input).replaceAll('\n', '\n    ')};`);
        out.push(`    readonly ${JSON.stringify(operation.operationId)}: ${lines.length === 0 ? '{}' : `{\n${lines.join('\n')}\n    }`};`);
    }
    out.push('};', '', '/** Each operation\'s answer: its body, a secret member a Secret, null for one with none. */', 'export type AccountOutputs = {');
    for (const operation of table.operations) out.push(`    readonly ${JSON.stringify(operation.operationId)}: ${operation.answer === null ? 'null' : typescriptType(operation.answer, '    ')};`);
    out.push('};', '', '/** The groups of the client\'s account, each operation a function of its group, `Options` the call\'s own. */', 'export interface AccountGroupsOf<Options> {');
    for (const [group, operations] of groupsOf(table)) {
        out.push(`    readonly ${group}: {`);
        for (const operation of operations) {
            const id = JSON.stringify(operation.operationId);
            const optional = operation.inputs.some((input) => input.required) ? '' : '?';
            out.push(`        /** ${operation.summary} (${operation.method} ${operation.path}) */`);
            out.push(`        readonly ${operation.operationId.split('.')[1]!}: (input${optional}: AccountInputs[${id}], options?: Options) => Promise<AccountOutputs[${id}]>;`);
        }
        out.push('    };');
    }
    out.push('}');
    return `${out.join('\n')}\n`;
}

function pythonOf(table: AccountTable): string {
    const out = [...HEAD.map((line) => `# ${line}`), '', 'from typing import TYPE_CHECKING, Any, Literal, Optional, Required, TypedDict, Union', '', 'if TYPE_CHECKING:', '    from .secret import Secret', ''];
    out.push('# Each operation, as the clients call it, by its id.');
    out.push(`ACCOUNT_OPERATIONS: dict[str, Any] = ${pythonLiteral(Object.fromEntries(table.operations.map((o) => [o.operationId, o as unknown as Json])))}`, '');
    out.push('# Each group of operations and each of its functions, by their Python names: the operation\'s id.');
    out.push(`ACCOUNT_GROUPS: dict[str, dict[str, str]] = ${pythonLiteral(Object.fromEntries(groupsOf(table).map(([group, operations]) => [pythonWords(group),
        Object.fromEntries(operations.map((o) => [pythonWords(o.operationId.split('.')[1]!), o.operationId]))])))}`, '');
    out.push('# The schemas the operations name, as the service\'s document declares them.');
    out.push(`ACCOUNT_SCHEMAS: dict[str, Any] = ${pythonLiteral(table.schemas)}`, '');
    out.push(...pythonSchemas(table.schemas));
    return `${out.join('\n')}\n`;
}

/** The service's tables, by the path each is committed at. */
export function accountGenerated(document: JsonObject): ReadonlyArray<readonly [string, string]> {
    const table = accountTable(document);
    return [[ACCOUNT_GENERATED.typescript, typescriptOf(table)], [ACCOUNT_GENERATED.python, pythonOf(table)]];
}
