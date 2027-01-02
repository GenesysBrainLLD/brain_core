// What a person reads of a help: `gb --help`, the commands by their groups, a line each within the terminal's width; and of a command, its
// line, what it does, each flag it takes with what it is for and whether it is required, an example where the guide has one, and its next step.
// A program reads the same as JSON (main.ts, helpOf; commands/describe.ts). All of it is made off the table the CLI was built with, the
// flags those the command's line is read by (context.ts, flagsOf); what is written here is only what the declaration does not say: what the
// flags of the CLI's own are for, and the inputs' it declares by their type alone. An operation the declaration's words name is written as
// the command that calls it, which is what a person types.

import { deref, isObject, type Json } from '../../../packages/surface/src/jsonSchema.ts';
import { CLI_COMMANDS, OPERATIONS, RELEASE, type ClientInput, type ClientOperation, type LocalCommandView, type OperationId } from '../../../packages/sdk/src/index.ts';
import { GLOBAL_FLAGS, kebab, resolveSchema, type FlagSpec } from './args.ts';
import { deletedOf, flagsOf, ofTheSpaceSaid, targetsOf, type Io, type OwnFlags, type Pattern } from './context.ts';

/** The columns a help is written in where its stdout is no terminal, or one that does not say its own; and the fewest it is written in. */
const COLUMNS = 80;
const FEWEST_COLUMNS = 40;

/** The columns of the terminal a help is read at. */
export const columnsOf = (io: Pick<Io, 'terminal'>): number => Math.max(FEWEST_COLUMNS, io.terminal?.outColumns || COLUMNS);

/**
 * What a flag is for, in the CLI's own words, where the declaration's are not a person's; how its value is written where its schema does not
 * say it; whether it is required where the operation's route decides it; and whether the members of the call its file holds are said beneath.
 */
type Said = { readonly says?: string; readonly takes?: string; readonly required?: true; readonly members?: true };

/** The global flags', which any command's line takes. */
const GLOBAL_SAID: Readonly<Record<string, Said>> = Object.freeze({
    admin: { says: 'Runs it as an administrator, who signs in.' },
    profile: { takes: '<name>', says: 'The profile to run under, not the default.' },
    format: { takes: '<json|ndjson|text>', says: 'JSON unless given; text is for a person.' },
    'no-retry': { says: 'Retries no request the core puts off.' },
    'no-browser': { says: 'Prints the address to sign in at, opens none.' },
    'no-keep': { says: 'With --admin: keeps no session, takes none up.' },
    help: { says: 'What a command does and takes, no request made.' },
    version: { says: 'The CLI\'s own release.' },
    'allow-working-tree': { says: 'Lets --out write under version control.' },
});

const FILE = 'or - for the standard input';
const CLEAR_LEVEL = 'The level of the clear: on_request, a reply asked in clear may leave in clear where the project lets it; forbidden, never.';
const READ_BY = 'which people read, 100 characters at most.';
const CONSENT = 'masked, names as their tags alone; clear, their values beside them, where the project, the app and the key let them out.';

/**
 * The flags' of a command's own and the inputs' the declaration gives a type alone, or says for a program: by the flag that names the input,
 * or by the command and that flag where it is another thing there.
 */
const SAID: Readonly<Record<string, Said>> = Object.freeze({
    'project-id': { says: 'The project, by its id.' },
    'space-id': { says: 'The Space, by its id.' },
    'app-id': { says: 'The app, by its id.' },
    'key-id': { says: 'The key, by its id, which is no secret.' },
    'job-id': { says: 'The job, by the id its write answered.' },
    'conversation-id': { says: 'The conversation, by the id gb chat new answered.' },
    'document-id': { says: 'The document, by its id, as its write answered it or a search names it.' },
    'end-user-id': { says: 'The end user, by the id gb end-users create answered.' },
    'erasure-id': { says: 'The erasure, by the id its confirmation answered, or gb erasures list prints.' },
    'grant-id': { says: 'The closing grant, by its id.' },
    'request-id': { says: 'The request, by the id its asking answered.' },
    'held-by': { takes: '<subject>' },
    'end-user': { takes: '<endUserId>', says: 'With an API key alone: the end user the call is for, by the id gb end-users create answered.' },
    'idempotency-key': { takes: '<uuid>', says: 'The operation\'s key, a lowercase UUIDv4: the same line given again under it is done once. One is made where none is given.' },
    'if-match': { takes: '<revision>', required: true, says: 'The revision the change is made on, as gb apps get answers it: the change is refused on another one, and with none.' },
    'dry-run': { says: 'Has the core check the request, what its caller may do among it, and write nothing.' },
    consent: { says: CONSENT },
    want: { says: 'What it answers: rows, the passages nearest; answer, those and an answer; reason, those and an answer the model reads on for, step by step.' },
    spaces: { says: 'The Spaces read, by their ids, the first the one the call is of.' },
    all: { says: 'Every item, page after page to the last, in place of one page.' },
    out: { takes: '<path>', says: 'A new file at 0600 the secret is written in, in place of the keychain: never over one that is there.' },
    keychain: { says: 'The secret kept in the system\'s keychain, as it is where --out is not given.' },
    file: { takes: '<path>', members: true, says: `A file that holds the call, one JSON object, ${FILE}. Its members:` },
    wait: { says: 'Follows the write to the end of its job, which writes its passages: its brief and its records may go on after it. The exit status is 0 however the job '
        + 'ended, which its `state` says.' },
    'wait-all': { says: 'Follows the write to the end of its last stage, its brief and then its records: the exit status says how that one ended.' },
    'gb auth login --close-compromise': { says: 'Closes a compromise of your credentials: every session of yours ended, at the provider too, and every key you hold revoked, in every project.' },
    'gb search --file': { takes: '<path>', says: `A file that holds the question, ${FILE}: a command line never holds it.` },
    'gb search --clear': { takes: '<name>' },
    'gb chat send --file': { takes: '<path>', says: `A file that holds the turn, what its speaker says, ${FILE}: a command line never holds it.` },
    'gb chat send --clear': { takes: '<name>' },
    'gb chat send --message': { says: 'The turn\'s own id: 32 lowercase hex, its first digit 0 to 7. One is made where none is given.' },
    'gb chat delete --message': { takes: '<messageId>', says: 'The turn to delete with its answer, by its message\'s id: with none, the whole conversation.' },
    'gb chat delete --message <messageId> --message-id': { says: 'The turn to delete with its answer, by its message\'s id, as gb chat history prints it.' },
    'gb chat forget --message-id': { says: 'The turn whose answer proposed them, by its message\'s id.' },
    'gb chat history --clear': { says: 'Reads the thread in clear, each value beside its tag.' },
    'gb chat history --consent': { takes: '<masked|clear>', says: CONSENT },
    'gb chat history --clear --clear': { says: 'Reads the thread in clear, each value beside its tag.' },
    'gb memories ingest --file': { takes: '<path>', says: `A file that holds the text, ${FILE}. One of --content, --file, --document and --records is given.` },
    'gb memories ingest --document': { takes: '<path>', says: 'A file that holds a document, a JSON object whose `pages` are the texts of its pages. Keep the `sourceDoc` that the ingest '
        + 'prints, and put it beside `pages` in the file of the next edition: without it the pages are a new document\'s, and nothing gives it back later.' },
    'gb memories ingest --whole': { says: 'With --document: its pages are one version, which takes the place of the whole document. The pages that the file does not have go, and '
        + 'a reader reads the version before until all of the new one is written. Without it, each page is read once it is written, and the pages past the end of a shorter file stay.' },
    'gb memories ingest --type': { takes: '<typeId>@<version>', says: 'With --records: a version of a type the project declared, as gb types list prints it.' },
    'gb memories ingest --records': { takes: '<path>', says: `With --type: a file that holds a JSON list of its records, each an object of its fields by name, ${FILE}.` },
    'gb memories ingest --publish-to-space': { says: 'Publishes it to the people of its Space: without it, a key\'s write is read in its app alone, and a person\'s by themselves.' },
    'gb auth rotate-key --out': { takes: '<path>', says: 'For the session of the file GB_CREDENTIALS names: the new file, which keeps it under the new key.' },
    'gb keys create --replaces': { takes: '<keyId>' },
    'gb keys create --overlap': { takes: '<duration>', says: 'With --replaces: how long the key replaced still holds, as 90s, 30m or 1h.' },
    'gb keys create --name': { says: `The key's name, ${READ_BY}` },
    'gb keys create --operations': { says: 'What the key may do; ingest reads its own jobs too.' },
    'gb keys create --spaces': { says: 'The Spaces the key writes in, and reads its app\'s own rows in.' },
    'gb keys create --read-spaces': { says: 'The Spaces where it also reads what people and other agents published.' },
    'gb keys create --expires-at': { takes: '<instant>', says: 'When the key ends, as 2030-01-31T00:00:00Z: with none, at its revocation.' },
    'gb apps create --kind': { says: 'agent, a program of yours, which calls with the keys it is given; mcp_client, an MCP host.' },
    'gb apps create --name': { says: `The app's name, ${READ_BY}` },
    'gb apps update --name': { says: `The app's name, ${READ_BY}` },
    'gb apps create --clear': { says: CLEAR_LEVEL },
    'gb apps update --clear': { says: CLEAR_LEVEL },
    'gb apps create --limits': { says: 'The app\'s limits, as {"requestsPerMinute":600}.' },
    'gb jobs get --fields': { takes: '<field>,...', says: 'The members of the job to answer, in place of all of them but laterStages, which is answered where it is named.' },
    'gb erasures list --state': { takes: '<confirmed|erasing|erased>,...', says: 'Those in these states alone: confirmed,erasing lists the ones not finished. All with none.' },
    'gb types declare --unit-key': { takes: '<field>,...' },
    'gb types declare --subject': { takes: '<field>,...', says: 'What a record is about: a group of the key\'s fields, each whole enough, a flag a group; \'[]\' with no key.' },
    'gb types declare --typed-writes-only': { says: 'Whether typed writes alone fill the type, those sent with --type and --records, whoever sends them: no text, a document or a memory, then gives a '
        + 'record of it, though it is stored and searched as any. Given, it holds whatever the type had, in a declaration made again too; without it, the type keeps what it had, and texts fill a new '
        + 'one. --no-typed-writes-only: texts fill it too.' },
    'gb types state --type-id': { says: 'The type, by its id.' },
    'gb types state --state': { says: 'With --type-version: closed, the version takes no new record, typed or read in a text; open, it takes them again, a text\'s only where texts fill the type, '
        + 'which --no-typed-writes-only says and this does not.' },
    'gb types state --typed-writes-only': { says: 'For the whole type, every version of it: no record of it comes from a text any more, a document or a memory, while typed writes go on, whoever '
        + 'sends them. --no-typed-writes-only: texts fill it too, from the next one on. What was read before stays as it is.' },
    'gb init --project': { says: 'The project the folder\'s commands act in, by its id.' },
    'gb init --app': { says: 'The app whose key the folder\'s commands call with, by its id.' },
    'gb init --space': { says: 'A Space of the folder\'s commands, by its id, one a flag: the first is the one they write in.' },
    'gb init --spaces': { says: 'The same, several parted by commas.' },
    'gb init --force': { says: 'Writes over the manifest that is there.' },
    'gb profile add --endpoint': { says: 'The core\'s address, as whoever runs the installation gives it.' },
    'gb profile add --environment': { says: 'The masker\'s environment.' },
    'gb profile add --issuer': { says: 'The identity provider people sign in at.' },
    'gb profile add --client-id': { says: 'The CLI\'s client at that provider.' },
    'gb profile add --anchor': { says: 'The file of the anchor the masker\'s certificates are verified with.' },
    'gb profile add --keychain': { says: 'On a Mac, a keychain\'s file of its own, in place of the login keychain.' },
    'gb profile add --connect': { says: 'A loopback address its requests go to, signed for the endpoint all the same.' },
    'gb profile add --no-keep': { says: 'No gb --admin under it keeps its session, nor takes one up: each signs in, as with --no-keep on its own line.' },
    'gb profile add --default': { says: 'Makes it the profile a command runs under where none is named.' },
    'gb profile add --force': { says: 'Writes over the profile of that name.' },
});

/**
 * What a command does where it does more than call its operation, whose summary says the call, and what a list says of one of the CLI's own:
 * any other's words are the declaration's.
 */
const DOES: Readonly<Record<string, string>> = Object.freeze({
    'gb --admin': 'An administrator\'s command, or a shell of them.',
    'gb init': 'Writes the folder\'s project and Spaces down.',
    'gb profile add': 'Adds a profile: the installation gb calls.',
    'gb auth edge-token': 'Mints a credential for the REST edge, a child of the session, 15 minutes at the most: kept in the keychain, or in a new file with --out.',
    'gb auth login': 'Signs you in, in the browser, and keeps the session: in the keychain, or in a new file with --out.',
    'gb auth logout': 'Ends the session gb auth login keeps, and the administrator\'s the keychain keeps; under gb --admin, the administrator\'s alone.',
    'gb auth rotate-key': 'Gives a session a new key, the old one ended: the session the keychain keeps, or a file\'s, into a new file.',
    'gb chat history': 'A page of a conversation\'s thread, its names as their tags; with --clear, their values beside them.',
    'gb chat history --clear': 'A page of a conversation\'s thread in clear, each value beside its tag.',
    'gb chat send': 'Says a turn in a conversation, and prints the passages or the answer it wants.',
    'gb describe': 'Prints the document the core serves, as JSON; gb describe <command> prints one command\'s view, with no request.',
    'gb memories ingest': 'Writes a memory, a document\'s pages or a type\'s records, sealed for the masker, by a job it names.',
    'gb search': 'Finds the passages nearest a question in the Spaces named, and answers it where --want asks.',
});

/** What a command does, as a person reads it. */
const doesOf = (command: string, summary: string): string => typed(DOES[command] ?? summary);

/**
 * An example of each command the guide shows one of, as its page has it (docs/guide): what a person copies, never cut nor parted at the
 * terminal's width. It is typed as it stands, or once its blanks, between `<` and `>`, hold the ids that other commands printed: so an id
 * a page gives by a name of its own is a blank here, and a key's file that only the page's steps made is left out.
 */
export const EXAMPLES: Readonly<Record<string, string>> = Object.freeze({
    'gb apps create': 'gb --admin apps create agent-one --kind agent',
    'gb auth login': 'gb auth login',
    'gb auth status': 'gb auth status',
    'gb changes': 'gb changes --spaces <spaceId>',
    'gb chat delete': 'gb chat delete --space <spaceId> --conversation-id <conversationId>',
    'gb chat history': 'gb chat history --conversation-id <conversationId>',
    'gb chat history --clear': 'gb chat history --conversation-id <conversationId> --clear',
    'gb chat new': 'gb chat new',
    'gb chat send': 'echo \'Who signed the depot lease?\' | gb chat send --conversation-id <conversationId> --file - --want answer',
    'gb closing-grants create': 'gb --admin closing-grants create --writers <appId>,<appId> --type-id <typeId>',
    'gb documents delete': 'gb --admin documents delete --space <spaceId> --document-id <documentId>',
    'gb erasures confirm <identity>': 'gb --admin erasures confirm <identity> --generation <generation> --identities <identity>',
    'gb erasures get <erasureId>': 'gb erasures get <erasureId>',
    'gb erasures list': 'gb erasures list --state confirmed,erasing',
    'gb erasures propose <identity>': 'gb erasures propose <identity>',
    'gb erasures recipients <erasureId>': 'gb erasures recipients <erasureId>',
    'gb init': 'gb init --project <projectId> --space <spaceId>',
    'gb keys create': 'gb --admin keys create --app <appId> --spaces <spaceId> --operations ingest,search',
    'gb keys get': 'gb --admin keys get --key-id <keyId>',
    'gb keys list': 'gb --admin keys list',
    'gb memories ingest': 'gb memories ingest --content \'Zorabel Nuvvik signed the lease of the Harbour Road depot for Ostrava Freight.\' --wait',
    'gb policy get': 'gb policy get',
    'gb policy set': 'gb --admin policy set --families \'{"AMOUNT":"forbidden"}\'',
    'gb profile add': 'gb profile add <name> --endpoint <origin> --environment <prod|staging|dev> --issuer <url> --client-id <id> --anchor <file>',
    'gb projects create': 'gb --admin projects create first',
    'gb projects list': 'gb --admin projects list',
    'gb projects update': 'gb --admin projects update --masking \'{"off":["organization"]}\'',
    'gb search': 'echo \'Who signed the depot lease?\' | gb search --file - --want answer',
    'gb spaces create': 'gb --admin spaces create notes --project <projectId>',
    'gb tools records': 'echo \'{"type":"depot_lease"}\' | gb tools records --spaces <spaceId> --file -',
    'gb types declare': `gb --admin types declare --name depot_lease --description 'A lease of a depot: who holds it and until when.' \\
  --fields '[{"name":"depot","type":"string","description":"The depot leased","required":true},{"name":"tenant","type":"entity","description":"Who holds the lease","required":true},{"name":"ends","type":"date","description":"The day the lease ends","required":false}]' \\
  --unit-key depot --subject depot --succession state`,
    'gb types list': 'gb types list',
    'gb types state': 'gb --admin types state <typeId> --typed-writes-only',
});

/** The command that calls each operation, as a person types it, by the operation's id. */
const TYPED: ReadonlyMap<string, string> = new Map(CLI_COMMANDS.map(({ command, operationId, session }) => [operationId,
    command.replace(/ <[^>]+>/g, '').replace(/^gb/, session === 'admin' ? 'gb --admin' : 'gb')]));

/** The declaration's words as a person reads them: each operation they name written as the command that calls it. */
export const typed = (text: string): string => text.replace(/\b[a-z]+(?:[A-Z][a-z]+)+\b/g, (word) => TYPED.get(word) ?? word);

/** A description's first sentence: what the thing is for, its rules left to `gb describe`. */
export const firstSentence = (text: string): string => /^.*?\.(?=\s+[A-Z`"']|$)/s.exec(text)?.[0] ?? text;

/** `text` in lines of `width` characters at most, parted at its blanks, the first after `first` and every other after `next`: a word longer than the width stands alone, whole. */
function wrapped(text: string, width: number, first: string, next: string = first): string[] {
    const lines: string[] = [];
    let line = first;
    let bare = true;
    for (const word of text.split(/\s+/).filter((part) => part !== '')) {
        if (!bare && line.length + 1 + word.length > width) {
            lines.push(line);
            line = next;
            bare = true;
        }
        line += bare ? word : ` ${word}`;
        bare = false;
    }
    return [...lines, line];
}

/**
 * What a thing does on one line of `width` characters at most: whole where it fits; else its longest beginning a clause ends, where that fills
 * half the line; else cut at a word's end, three points after it.
 */
function oneLine(text: string, width: number): string {
    if (text.length <= width) return text;
    let [depth, clause] = [0, 0];
    for (let i = 0; i <= width; i++) {
        if (text[i] === '(') depth += 1;
        else if (text[i] === ')') depth -= 1;
        else if (depth === 0 && ',:;.'.includes(text[i]!) && text[i + 1] === ' ') clause = i;
    }
    if (clause >= width / 2) return text.slice(0, clause);
    const word = text.slice(0, width - 2).lastIndexOf(' ');
    return `${text.slice(0, word > 0 ? word : width - 3).replace(/[\s,:;(-]+$/, '')}...`;
}

/** A flag as a help lists it: the names it is given by, its value, whether it is required, and what it is for, of a call's file its members' among it. */
export type HelpFlag = { readonly flags: readonly string[]; readonly takes: string; readonly required: string; readonly says: string; readonly members: ReadonlyArray<{ readonly name: string; readonly says: string }> };

/** The inputs a folder's manifest gives a line that names none, where the operation requires them (profile.ts, withManifest). */
const OF_THE_MANIFEST: ReadonlySet<string> = new Set(['projectId', 'spaceId', 'appId', 'spaces']);

/** The values a schema holds a text to, its items' or its one member's where it is a list or an object of one: what a line writes in the flag's value. */
function valuesOf(schema: unknown): readonly unknown[] | null {
    const read = deref(schema as Json, resolveSchema);
    if (!isObject(read)) return null;
    if (Array.isArray(read.enum)) return read.enum;
    if (read.items !== undefined) return valuesOf(read.items);
    const members = isObject(read.properties) ? Object.values(read.properties) : [];
    const only = members.length === 1 ? members[0] : undefined;
    return isObject(only) && Array.isArray(only.enum) ? only.enum : null;
}

/** The most characters of the values a flag is held to that its own line writes; past them they are said beneath it. */
const VALUES_ON_LINE = 60;

/** How a line gives an input's flag its value: the values it is held to where they are few, its JSON, a number, or the input by its name. */
function takesOf(spec: FlagSpec, input: ClientInput): string {
    if (spec.kind === 'switch') return '';
    const values = valuesOf(input.schema);
    const type = (deref(input.schema as Json, resolveSchema) as { readonly type?: unknown } | null)?.type;
    if (spec.json === true && (values === null || type === 'array')) return type === 'array' ? '\'[...]\'' : '\'{...}\'';
    // A list's item by the list's name in the singular: a line gives them one by one.
    const item = spec.kind === 'list' ? input.name.replace(/ies$/, 'y').replace(/s$/, '') : input.name;
    const one = values !== null && values.join('|').length <= VALUES_ON_LINE ? `<${values.join('|')}>` : type === 'integer' || type === 'number' ? '<n>' : `<${/^(?:readS|s)pace$/.test(item) ? 'spaceId' : item}>`;
    return spec.kind === 'list' && spec.whole !== true ? `${one},...` : one;
}

/** What an input is for: the first sentence the declaration says of it, the values it is held to where they are many, and what holds where the line leaves it out. */
function saysOf(input: ClientInput, operation: ClientOperation, said?: Said): string {
    const schema = deref(input.schema as Json, resolveSchema) as { readonly description?: string; readonly default?: unknown } | null;
    const own = (input.schema as { readonly description?: string } | null)?.description ?? schema?.description;
    const words = said?.says ?? (own === undefined ? '' : typed(firstSentence(own)));
    const values = input.name === 'fields' ? valuesOf(input.schema) ?? operation.fields?.names ?? null : valuesOf(input.schema);
    const many = values === null || values.join('|').length <= VALUES_ON_LINE ? '' : ` Of ${values.join(', ')}.`;
    const unless = schema?.default;
    const left = typeof unless !== 'string' || new RegExp(`default[^.]*\\b${unless}\\b|\\b${unless}\\b[^.]*default`).test(words) ? '' : ` Unless given, ${unless}.`;
    return `${words}${many}${left}`;
}

/**
 * The flags of a command, each once with every name it is given by, those it requires first: the ones its line reads and no other -- none its
 * line takes and does nothing with (FlagSpec.idle).
 */
export function flagsForPerson(pattern: Pattern, own: OwnFlags): HelpFlag[] {
    const { command } = pattern.view;
    const operation = OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation;
    const spec = flagsOf(operation, own);
    const byName = new Map(operation.inputs.map((input) => [input.name, input]));
    const entries = new Map<string, string[]>();
    for (const [flag, { input, fills, idle }] of spec) {
        if (idle === true) continue;
        const name = input ?? (fills?.length === 1 && spec.has(kebab(fills[0]!)) ? fills[0]! : `--${flag}`);
        entries.set(name, [...(entries.get(name) ?? []), flag]);
    }
    const deleted = deletedOf(operation);
    const listed = [...entries].map(([name, flags]): HelpFlag => {
        const read = spec.get(flags[0]!)!;
        const filled = (read.fills ?? []).flatMap((fill) => (fill === name ? [] : [byName.get(fill)!]));
        const input = byName.get(name);
        const at = input === undefined ? flags[0]! : kebab(input.name);
        const said = SAID[`${command} --${at}`] ?? SAID[at];
        const required = said?.required === true || (input === undefined ? filled.some((one) => one.required) : input.required && !input.minted);
        return {
            flags: flags.sort((a, b) => a.length - b.length).map((flag) => `--${read.kind === 'switch' && input !== undefined && switchedOff(input) ? '[no-]' : ''}${flag}`),
            takes: said?.takes ?? (input === undefined ? (read.kind === 'switch' ? '' : '<value>') : takesOf(read, input)),
            required: !required ? '' : !OF_THE_MANIFEST.has(name) || name === deleted ? 'required' : name === 'spaceId' && ofTheSpaceSaid(operation) ? 'required, or the manifest\'s one Space' : 'required, or the manifest\'s',
            says: input === undefined ? said?.says ?? '' : saysOf(input, operation, said),
            members: said?.members !== true ? [] : filled.map((member) => ({ name: `${member.name}${member.required ? ', required' : ''}`, says: saysOf(member, operation) })),
        };
    });
    return [...listed.filter(({ required }) => required !== ''), ...listed.filter(({ required }) => required === '')];
}

/** Whether a switch left out is no `false`: a member its operation takes as true, as false or as neither, which `--no-` and its name says. */
function switchedOff(input: ClientInput): boolean {
    const schema = input.schema as { readonly default?: unknown; readonly const?: unknown };
    return schema.default === undefined && schema.const !== true;
}

/** A local command's flags, off the line its view declares: those outside the brackets required. */
export function localFlagsForPerson({ command, usage }: LocalCommandView): HelpFlag[] {
    const needed = usage.replace(/\[[^\]]*\](?:\.\.\.)?/g, '');
    return [...usage.slice(command.length).matchAll(/--([a-z][a-z-]*)(?: (<[^>]+>(?:,\.\.\.)?))?/g)].map(([, flag, takes]) => ({
        flags: [`--${flag}`], takes: takes ?? '', required: needed.includes(`--${flag}`) ? 'required' : '', says: SAID[`${command} --${flag}`]?.says ?? '', members: [],
    }));
}

/** The global flags, which any command's line takes. */
export const globalFlagsForPerson = (): HelpFlag[] => Object.keys(GLOBAL_FLAGS).map((flag) => ({
    flags: [`--${flag}`], takes: GLOBAL_SAID[flag]?.takes ?? '', required: '', says: GLOBAL_SAID[flag]?.says ?? '', members: [],
}));

/**
 * A command's line: its words, the bare words it takes, the flags its view's text names and those it requires beside, and that it takes others.
 * A resource it acts on and a creation's name are bare words, or their flags; what a folder's manifest gives is left to its flag.
 */
export function lineOf(pattern: Pattern, own: OwnFlags): string {
    const operation = OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation;
    const bare = targetsOf(pattern, operation).filter((name) => !pattern.embedded.some((flag) => own[flag]?.input === name || kebab(name) === flag));
    const byName = new Map(operation.inputs.map((input) => [input.name, input]));
    const name = byName.get('name');
    if (name?.in === 'body') bare.push('name');
    const words = bare.map((one) => (byName.get(one)?.required === true && !(OF_THE_MANIFEST.has(one) && one !== deletedOf(operation)) ? `<${one}>` : `[<${one}>]`));
    const embedded = pattern.embedded.map((flag) => /(--\S+(?: <[^>]+>)?)$/.exec(pattern.view.command)?.[1] ?? `--${flag}`);
    const flags = flagsForPerson(pattern, own);
    const given = new Set([...bare.map((one) => `--${kebab(one)}`), ...pattern.embedded.map((flag) => `--${flag}`)]);
    const needed = flags.filter((flag) => flag.required === 'required' && !flag.flags.some((one) => given.has(one)));
    const others = flags.some((flag) => !needed.includes(flag) && !flag.flags.some((one) => given.has(one)));
    return [pattern.view.session === 'admin' ? 'gb --admin' : 'gb', ...pattern.words, ...embedded, ...words, ...needed.map((flag) => `${flag.flags[0]} ${flag.takes}`.trim()), ...(others ? ['[flags]'] : [])].join(' ');
}

/** The lines of a list of flags: each its names and its value, whether it is required, and beneath, what it is for. */
function flagLines(flags: readonly HelpFlag[], width: number): string[] {
    return flags.flatMap(({ flags: names, takes, required, says, members }) => [
        ...wrapped(`${names.join(', ')}${takes === '' ? '' : ` ${takes}`}${required === '' ? '' : `  (${required})`}`, width, '  ', '      '),
        ...wrapped(says, width, '      '),
        ...members.flatMap((member) => wrapped(`${member.name}: ${member.says}`, width, '        ', '          ')),
    ]);
}

/** The lines of a table: a name and what it says on one line each, within the width. */
function tableLines(rows: ReadonlyArray<readonly [string, string]>, width: number, column: number): string[] {
    return rows.map(([name, says]) => `${name.padEnd(column)}  ${oneLine(says, Math.max(8, width - column - 2))}`);
}

/** The flags any command's line takes, each on its line, or on as many as the width parts it in. */
function globalLines(width: number): string[] {
    const rows = globalFlagsForPerson().map(({ flags, takes, says }): [string, string] => [`  ${flags[0]}${takes === '' ? '' : ` ${takes}`}`, says]);
    const column = Math.max(...rows.map(([name]) => name.length)) + 2;
    return ['', 'Flags of any command:', ...rows.flatMap(([name, says]) => (width - column < 20 ? [name, ...wrapped(says, width, '      ')] : wrapped(says, width, name.padEnd(column), ' '.repeat(column))))];
}

/** The end of a command's help: the flags any command takes, and the step that follows it. */
const closing = (width: number, nextStep: string): string[] => [...globalLines(width), '', ...wrapped(`Next: ${typed(nextStep)}`, width, '')];

/** The help of a command over an operation, as a person reads it, in lines of `width` characters at most, its example's aside. */
export function commandForPerson(pattern: Pattern, own: OwnFlags, width: number): string[] {
    const operation = OPERATIONS[pattern.view.operationId as OperationId] as ClientOperation;
    const flags = flagsForPerson(pattern, own);
    const example = EXAMPLES[pattern.view.command];
    return [
        ...wrapped(lineOf(pattern, own), width, '', '    '), '', ...wrapped(doesOf(pattern.view.command, operation.summary), width, ''),
        ...(flags.length === 0 ? [] : ['', 'Its flags:', ...flagLines(flags, width)]),
        ...(example === undefined ? [] : ['', 'Example:', ...example.split('\n').map((line) => `  ${line}`)]),
        ...closing(width, operation.nextStep),
        '', ...wrapped(`${pattern.view.command.replace(/ <[^>]+>/g, '').replace(/^gb/, 'gb describe')} prints as JSON each flag's schema, its answers and its refusals.`, width, ''),
    ];
}

/** The help of one of the CLI's own commands, off its view. */
export function localForPerson(local: LocalCommandView, width: number): string[] {
    const flags = localFlagsForPerson(local);
    const example = EXAMPLES[local.command];
    return [
        ...wrapped(local.usage, width, '', '    '), '', ...wrapped(typed(local.description), width, ''),
        ...(flags.length === 0 ? [] : ['', 'Its flags:', ...flagLines(flags, width)]),
        ...(example === undefined ? [] : ['', 'Example:', `  ${example}`]),
        ...closing(width, local.nextStep),
    ];
}

/**
 * The commands by their groups -- a group the first word its commands share --, a line each: its words after the group's, a star before an
 * administrator's, and what it does, cut at the terminal's width. The CLI's own come first, since a person starts by them.
 */
export function listForPerson(commands: ReadonlyArray<{ readonly command: string; readonly session: unknown; readonly summary: string }>, locals: readonly LocalCommandView[], width: number): string[] {
    const groups = new Map<string, Array<readonly [string, string]>>();
    const rowed = (group: string, row: readonly [string, string]): void => { groups.set(group, [...(groups.get(group) ?? []), row]); };
    for (const { command, usage, description } of locals) {
        // Its words and what they take, off its line up to its first flag.
        rowed('gb\'s own', [`  ${usage.slice(3).split(/ (?=\[?--)/)[0]!}`, doesOf(command, description)]);
    }
    for (const { command, session, summary } of commands) {
        const [group, ...words] = command.split(' ').slice(1) as [string, ...string[]];
        rowed(group, [words.length === 0 ? group : `${session === 'admin' ? '*' : ' '} ${words.join(' ')}`, doesOf(command, summary)]);
    }
    const column = Math.max(...[...groups.values()].flat().map(([name]) => name.length));
    const whole = commands.length === CLI_COMMANDS.length;
    const lines = [...groups].flatMap(([group, rows]) => [...(rows[0]![0] === group ? [] : [group]), ...tableLines(rows, width, column)]);
    return [
        ...wrapped(`gb ${RELEASE}, the command line of GenesysBrain: gb <command> [flags]. gb <command> --help says what a command does and each flag it takes.`, width, ''),
        ...(whole ? wrapped('Page by page: gb --help --format text | less', width, '') : []),
        ...(commands.some(({ session }) => session === 'admin') ? wrapped('* an administrator\'s: gb --admin <command>.', width, '') : []), '', ...lines,
        ...(whole ? globalLines(width) : []),
    ];
}
