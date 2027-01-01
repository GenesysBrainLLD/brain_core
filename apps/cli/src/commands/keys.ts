// An API key's issue, rotation and adoption through the CLI. The CLI makes the
// client's key the new API key is bound to -- K_a, extractable, since it must be stored --, and the SDK proves it in the body
// (clientKeyProof); the answer's secret goes with K_a's PKCS#8 to the keychain, as the manifest's app's item, or to a file at 0600 for a
// CI (GB_API_KEY and GB_CLIENT_KEY), and the command prints the declared projection: the key's metadata and where it went, never the
// secret. The same operation asked again answers without the secret, which no store then gets: the command says so, and what recovers it.
// For an issue, to revoke the key and issue another. For an adoption not: the old key is revoked and adopting it again writes nothing, so
// the recovery is the heir's rotation with overlap 0, which the adopter holds, and the CLI prints that command. A STORE REFUSED OR NOT
// CONFIRMED ONCE THE CORE COMMITTED is said as such, structured, never the secret (context.ts, CredentialNotStored): the destination reserved
// before the request (reserveDestination), the key named by what the command sent and of the answer only by what holds its declared
// grammar (madeKey).

import { GenesysBrainError, SCHEMAS, Secret, exportClientKey, generateClientKey, refusedHere } from '../../../../packages/sdk/src/index.ts';
import { validate, type Json } from '../../../../packages/surface/src/jsonSchema.ts';
import { resolveSchema, secondsOf } from '../args.ts';
import {
    CredentialNotStored, clockOf, commandLine, destinationProblem, inputsOf, instantOf, outputFor, recoveryFile, reserveDestination, type CommandLine, type CommandRun, type Context,
    type Destination, type Handler, type NotStored,
} from '../context.ts';
import { keyIssuedHere, recordKeyIssued, type KeyIssued } from '../keysHere.ts';
import { EXIT, failureSaid, printDiagnostic, printProjection, printResult, printStepOf, whole } from '../output.ts';
import { keyAccount, keychainItem, readFromKeychain, type Stored } from '../store.ts';

/** Where an issued key's secret went, as the adoption's warning says it. */
const placeOf = (key: KeyIssued): string => (key.store === 'keychain' ? `the keychain item ${key.location}` : `the file ${key.location}`);

/** The adoption's warning of an old key issued on this machine, its advice: the CLI's own words, put in the line whole. */
const HOLDER_REACHES = 'Whoever held it here reaches this machine\'s keychain, where the new key goes, too: adopt it on a machine the holder cannot reach, or with --out to a place they cannot read.';

/** What an adoption the core answered once already says before the command that recovers: the CLI's own words, put in the line whole. */
const ADOPTED_AGAIN = 'the old key is revoked, and adopting it again writes nothing. If the secret did not reach a store, rotate the heir with no overlap:';

/** The same, where no command recovers the heir from here: the CLI's own words, put in the line whole before the reason. */
const ADOPTED_AGAIN_UNRECOVERED = 'the old key is revoked, and adopting it again writes nothing. No command recovers the heir from here:';

/** `keys create`'s request as the declaration gives it (ApiKeyCreate): the grammar of each member of the command that recovers. */
const KEYS_CREATE = (SCHEMAS.ApiKeyCreate as unknown as { readonly properties: Readonly<Record<string, Json & { readonly default?: string }>> }).properties;

/** `value` where it holds the grammar `keys create` declares for its member `name`, else null: no text of another form taken. */
const asDeclared = <T>(name: 'replaces' | 'appId' | 'spaces' | 'readSpaces' | 'operations' | 'clear' | 'readClear', value: unknown): T | null =>
    (value !== undefined && validate(value as Json, KEYS_CREATE[name], resolveSchema).length === 0 ? value as T : null);

/** `answered` where it is a list of values `sent` holds, each once: a cone of the key the core made, never a Space the command did not name. */
const listedIn = (answered: unknown, sent: unknown): unknown =>
    (Array.isArray(answered) && Array.isArray(sent) && new Set(answered).size === answered.length && answered.every((value) => sent.includes(value)) ? answered : null);

/** The key the core made, as the CLI names it once an answer carries its secret -- its item, its store's outcome --; a member null where it is not known (madeKey). */
type MadeKey = {
    readonly keyId: string | null; readonly appId: string | null; readonly spaces: readonly string[] | null; readonly readSpaces: readonly string[] | null;
    readonly operations: readonly string[] | null; readonly clear: string | null; readonly readClear: string | null;
};

/**
 * The key the core made: an issue's or a rotation's app, operations and levels as the command sent them, the declaration's default where
 * it sent none, and its cones as the core answered them where each lists what the command sent, an heir's read cone dropping a Space
 * gone; an adoption's as answered, its app the one read before the request where given (`app`).
 */
function madeKey(input: Readonly<Record<string, unknown>>, answer: Readonly<Record<string, unknown>>, adoption: boolean, app: string | undefined): MadeKey {
    const sent = { ...input, clear: input.clear ?? KEYS_CREATE.clear!.default, readSpaces: input.readSpaces ?? [], readClear: input.readClear ?? KEYS_CREATE.readClear!.default };
    const scope = adoption ? answer : { ...sent, spaces: listedIn(answer.spaces, input.spaces), readSpaces: listedIn(answer.readSpaces, sent.readSpaces) };
    // Each member held to the grammar `keys create` declares for it, the command that recovers being one: a member that holds none is
    // null, printed nowhere, and one that holds it is bounded by it.
    return {
        keyId: asDeclared('replaces', answer.keyId), appId: asDeclared('appId', app ?? scope.appId), spaces: asDeclared('spaces', scope.spaces),
        readSpaces: asDeclared('readSpaces', scope.readSpaces), operations: asDeclared('operations', scope.operations), clear: asDeclared('clear', scope.clear),
        readClear: asDeclared('readClear', scope.readClear),
    };
}

/** Why no command recovers a key: the members of it the answer named in no form of theirs. */
function unrecoveredOf(key: MadeKey): string {
    const unknown = Object.entries({
        id: key.keyId, app: key.appId, Spaces: key.spaces, 'read Spaces': key.readSpaces, operations: key.operations, clear: key.clear, 'read clear': key.readClear,
    }).filter(([, value]) => value === null);
    return `the answer named its ${unknown.map(([name]) => name).join(', ')} in no form the declaration gives`;
}

/**
 * The words of the command that recovers a key no store is known to hold -- an adoption's heir answered without it, a key whose store was
 * refused or not confirmed --: that key rotated with overlap 0, ending it and storing its heir, under the same profile and project, its
 * --allow-working-tree, --no-browser and --no-keep kept, the key's app, Spaces, operations and clear text, into the store named or the file
 * `into`.
 */
function rotationWords(ctx: Context, run: CommandRun, projectId: string, key: MadeKey, into?: string): string[] | null {
    const { keyId, appId, spaces, readSpaces, operations, clear, readClear } = key;
    // Null where a member of it is not known (madeKey): no command is made of a peer's text.
    if (keyId === null || appId === null || spaces === null || readSpaces === null || operations === null || clear === null || readClear === null) return null;
    const out = into ?? run.parsed.flags.get('out');
    // The project as the command had it, by its flag or its folder's, so that the recovery runs as printed where it ran; the read cone named
    // only where the key has one, its level only where it is not the default: the command names what the key holds.
    return ['gb', '--profile', ctx.profileName, ...['allow-working-tree', 'no-browser', 'no-keep'].filter((flag) => ctx.globals.has(flag)).map((flag) => `--${flag}`), '--admin',
        'keys', 'create', '--project', projectId, '--replaces', keyId, '--overlap', '0', '--app', appId, '--spaces', spaces.join(','), ...(readSpaces.length === 0 ? [] : ['--read-spaces', readSpaces.join(',')]),
        '--operations', operations.join(','), '--clear', clear, ...(readClear === KEYS_CREATE.readClear!.default ? [] : ['--read-clear', readClear]),
        ...(typeof out === 'string' ? ['--out', out] : [])];
}

/** The command that recovers a key (rotationWords), as a person copies it; null where none is made. */
const rotationOf = (ctx: Context, run: CommandRun, projectId: string, key: MadeKey): string | null => {
    const words = rotationWords(ctx, run, projectId, key);
    return words === null ? null : commandLine(words);
};

/**
 * The key a replacement left behind, off the command and the answer, with no request. An adoption's: the key the command adopted, never the
 * answer's word for it, which may name another live key, revoked when the answer says. A rotation's: ended by its heir's creation, or with an
 * overlap live until that much later at most. An instant is the answer's only where it is a date-time, else null. Null for a plain issue.
 */
function replacedOf(input: Readonly<Record<string, unknown>>, answer: Readonly<Record<string, unknown>>, adoption: boolean): NotStored['replaced'] {
    if (adoption) {
        const replaced = answer.replaced as { readonly revokedAt?: unknown } | undefined;
        return { keyId: String(input.keyId), replaceKind: 'adoption', state: 'revoked', at: instantOf(replaced?.revokedAt) };
    }
    if (typeof input.replaces !== 'string') return null;
    const overlap = typeof input.overlapSeconds === 'number' ? input.overlapSeconds : 0;
    const from = instantOf(answer.createdAt);
    const ends = from === null ? null : new Date(Date.parse(from) + overlap * 1000).toISOString();
    return overlap === 0 ? { keyId: input.replaces, replaceKind: 'rotation', state: 'expired', at: ends } : { keyId: input.replaces, replaceKind: 'rotation', state: 'live', until: ends };
}

/**
 * Whether the key an item holds still works at the core: one read of it (getKey), made only when the app's item holds a key, so that
 * an item whose key was revoked, has expired or is no key of this project's is replaced by a plain issue, as nothing lives on behind
 * it, and one whose key lives is kept from being written over.
 */
async function liveAtTheCore(run: CommandRun, projectId: string, keyId: string, nowMs: number): Promise<boolean> {
    try {
        const key = await run.client.getKey({ projectId, keyId }, run.options) as { readonly revokedAt?: string | null; readonly expiresAt?: string | null };
        if (key.revokedAt !== null && key.revokedAt !== undefined) return false;
        return key.expiresAt === null || key.expiresAt === undefined || Date.parse(key.expiresAt) > nowMs;
    } catch (error) {
        if (error instanceof GenesysBrainError && error.status === 404) return false;
        throw error;
    }
}

/**
 * The app of the key `keyId`, as the core answers it, read before an adoption to the keychain: the item the heir goes to is named after
 * it and checked before the request, never after the adoption's answer. A key the core does not know is refused by the core's answer
 * here, `key_not_found`, as the adoption would be, one request sooner: no adoption to the keychain is sent with no app to name the item.
 */
async function appOfKey(run: CommandRun, projectId: string, keyId: string): Promise<string> {
    const named = (await run.client.getKey({ projectId, keyId }, run.options) as { readonly appId?: unknown }).appId;
    // The app held to the grammar `keys create` declares for one (ApiKeyCreate.appId), the answer's own schema giving it none: an app of
    // another form -- a quote, 50,000 characters of a peer's -- refuses the adoption before it is sent, the old key untouched, or it
    // would name the item, the store and the outcome. ITS LIMIT: an app of the right form is the core's word -- a peer that names another
    // app of the project, and that app's key as ended, has the heir put in that app's item.
    const appId = asDeclared<string>('appId', named);
    if (appId === null) {
        throw refusedHere('response_invalid', 'none', 'The core named the adopted key\'s app in no form of an app\'s id',
            `${keyId}: the core answered its app in no form of an app's id, and the adoption is not sent`);
    }
    return appId;
}

/** A key's issue or adoption prepared: its inputs, `--overlap` read, and its secret's destination held to its rules, nothing reserved. */
function prepareIssue(ctx: Context, line: CommandLine): Record<string, unknown> {
    const input = inputsOf(ctx, line.pattern, line.operation, line.parsed);
    if (line.parsed.flags.has('overlap')) input.overlapSeconds = secondsOf(String(line.parsed.flags.get('overlap')), 'overlap');
    destinationProblem(ctx, line.parsed);
    return input;
}

async function issue(ctx: Context, run: CommandRun, adoption: boolean, input: Record<string, unknown>): Promise<number> {
    const destination = reserveDestination(ctx, run.parsed);
    try {
        return await issueTo(ctx, run, adoption, input, destination);
    } finally {
        // Nothing once the secret is stored; the reservation removed on every other path, a refusal and a signal among them.
        destination.release();
    }
}

async function issueTo(ctx: Context, run: CommandRun, adoption: boolean, input: Record<string, unknown>, destination: Destination): Promise<number> {
    const say = printDiagnostic(ctx.io.streams);
    // A secret for the keychain, over the app's item while it holds a live key this command does not replace -- an issue's, or a
    // rotation's or an adoption's of another key --: refused before the request, or that key would live at the core and be stored
    // nowhere. A rotation or an adoption of the key the item holds replaces it, as it replaces the key. An adoption names no app: the
    // adopted key's is read, one request made only for an adoption to the keychain. That app is the request's own, the one the key goes
    // under: the item checked here is the item the key goes to, never one the answer names.
    let appId = typeof input.appId === 'string' ? input.appId : undefined;
    if (run.parsed.flags.get('out') === undefined && input.dryRun !== true && typeof input.projectId === 'string') {
        const replaced = adoption ? String(input.keyId) : (typeof input.replaces === 'string' ? input.replaces : undefined);
        if (appId === undefined && adoption) appId = await appOfKey(run, input.projectId, String(input.keyId));
        if (appId !== undefined) {
            const account = keyAccount(ctx.profileName, input.projectId, appId);
            const held = await readFromKeychain(ctx.keychain, account);
            if (held !== null && held.keyId !== replaced && (held.keyId === undefined || await liveAtTheCore(run, input.projectId, held.keyId, clockOf(ctx.io.env)()))) {
                const keyId = held.keyId ?? '<keyId>';
                throw refusedHere('keychain_item_exists', 'fix_request', 'The keychain holds a key of this app already',
                    `the keychain's item ${keychainItem(account)} holds ${keyId}, which this command does not replace: a key put there would leave it live at the core and stored nowhere. Rotate it with --replaces ${keyId}, or name --out <path>`);
            }
        }
    }
    const bound = await generateClientKey({ extractable: true });
    // AN ADOPTION gives the adopter a new key and revokes the old one at once: whoever held the old one is out only if the new client key
    // is born where they do not reach. So when the destination is this machine's keychain and the old key was issued on this machine --
    // under any profile, to its keychain or to a file, every issue recorded (keysHere.ts) --, the CLI warns, saying where the old key
    // went: an agent on its holder's machine is moved, not adopted there.
    if (adoption && run.parsed.flags.get('out') === undefined) {
        let old: KeyIssued | null = null;
        try {
            old = keyIssuedHere(ctx.places, String(input.keyId));
        } catch (error) {
            say`gb: warning: this machine's record of the keys it issued could not be read (${failureSaid(error)}): whether ${String(input.keyId)} was issued here is not known`;
            printStepOf(ctx.io.streams, error);
        }
        if (old !== null) {
            say`gb: warning: ${old.keyId} was issued on this machine, to ${whole(placeOf(old))}${old.profile === ctx.profileName ? '' : ` (the profile ${old.profile})`}. ${whole(HOLDER_REACHES)}`;
        }
    }
    const answer = await run.client.call(run.pattern.view.operationId as 'createKey' | 'adoptKey', { ...input, clientKey: bound } as never, run.options) as Readonly<Record<string, unknown>>;
    const output = outputFor(run.pattern.view, run.status());
    if (output.kind !== 'projection') {
        printResult(ctx.io.streams, ctx.format, answer);
        return EXIT.ok;
    }
    const secret = answer.apiKey;
    let stored: Stored | null = null;
    if (secret instanceof Secret) {
        const projectId = String(input.projectId);
        const made = madeKey(input, answer, adoption, appId);
        // The request's own app, the item the check above read; for an adoption to a file, whose path names its place, the answer's app
        // where it is an app's id, or none.
        const app = appId ?? made.appId;
        const account = keyAccount(ctx.profileName, projectId, app ?? '');
        try {
            stored = await destination.store(account, {
                format: 'gb-credential/1', kind: 'apiKey', bearer: secret.reveal(), clientKey: await exportClientKey(bound), projectId,
                ...(made.keyId === null ? {} : { keyId: made.keyId }), ...(app === null ? {} : { appId: app }), expiresAt: (answer.expiresAt as string | null | undefined) ?? null,
            });
        } catch (error) {
            const replaced = replacedOf(input, answer, adoption);
            // A key it replaced that still holds may be what the keychain's item holds, which refuses a rotation into it until that key ends:
            // the recovery goes to a new file the CLI chooses (recoveryFile), or where none can be, its template.
            const file = run.parsed.flags.get('out') === undefined && replaced?.state === 'live' ? recoveryFile(ctx, 'credentials') : null;
            const words = rotationWords(ctx, run, projectId, made, file === null ? undefined : 'path' in file ? file.path : '<path>');
            const unheld = file !== null && 'why' in file ? `the CLI's state folder cannot take a file (${file.why})` : undefined;
            const recovery = words === null || unheld !== undefined ? null : commandLine(words);
            throw new CredentialNotStored({
                credential: { kind: 'apiKey', keyId: made.keyId, projectId, appId: app }, replaced, recovery,
                ...(words !== null && unheld !== undefined ? { recoveryTemplate: `${commandLine(words.slice(0, -1))} <path>` } : {}),
            }, destination.where(account), error, words === null ? { unrecovered: unrecoveredOf(made) } : unheld !== undefined ? { unrecovered: unheld } : { intoFile: file !== null });
        }
        try {
            recordKeyIssued(ctx.places, { keyId: String(answer.keyId), profile: ctx.profileName, store: stored.kind, location: stored.location });
        } catch (error) {
            // The key is issued and stored: a record that could not be written costs an adoption's warning, not this answer.
            say`gb: warning: ${String(answer.keyId)} is not in this machine's record of the keys it issued (${failureSaid(error)}): an adoption will not warn of it`;
            printStepOf(ctx.io.streams, error);
        }
    } else if (adoption) {
        // The heir's rotation, of what holds its grammar (madeKey); where a member of it does not, no command, and why.
        const heir = madeKey(input, answer, true, appId);
        const recovery = rotationOf(ctx, run, String(input.projectId), heir);
        if (recovery === null) {
            say`gb: the core answered this adoption once already: its heir ${String(answer.keyId)}'s secret was in that answer and is not shown again; ${whole(ADOPTED_AGAIN_UNRECOVERED)} ${whole(unrecoveredOf(heir))}.`;
        } else {
            say`gb: the core answered this adoption once already: its heir ${String(answer.keyId)}'s secret was in that answer and is not shown again; ${whole(ADOPTED_AGAIN)} ${whole(recovery)}`;
        }
    } else {
        say`gb: the core answered this operation once already: ${String(answer.keyId)}'s secret was in that answer and is not shown again. If it did not reach a store, revoke the key and issue another.`;
    }
    printProjection(ctx.io.streams, ctx.format, output, answer, stored);
    return EXIT.ok;
}

/** Of a key whose making had no answer: its secret is in no store, and a run makes its client key anew, so that the line is another request under the same key. */
const SECRET_LOST = 'The key may have been made, and its secret went with the answer: gb --admin keys list names it where it is there. Rotate it then with no overlap, '
    + 'gb --admin keys create --replaces <keyId> --overlap 0 with its app, its Spaces and its operations, which ends it and stores the one in its place. '
    + 'Where no new key is there, give the line again.';

/** `gb keys create --spaces s --operations ingest,... [--app a] [--replaces k --overlap 1h] [--keychain | --out <path>]`. */
export const createKey: Handler<Record<string, unknown>> = {
    flags: { out: { kind: 'value' }, keychain: { kind: 'switch' }, overlap: { kind: 'value' } },
    prepare: prepareIssue,
    run: (ctx, run, input) => issue(ctx, run, false, input),
    unrepeatable: SECRET_LOST,
};

/** `gb keys adopt <keyId> [--keychain | --out <path>]`. */
export const adoptKey: Handler<Record<string, unknown>> = {
    flags: { out: { kind: 'value' }, keychain: { kind: 'switch' } },
    prepare: prepareIssue,
    run: (ctx, run, input) => issue(ctx, run, true, input),
    unrepeatable: SECRET_LOST,
};
