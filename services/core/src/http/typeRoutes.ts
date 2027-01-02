// The routes of a project's declared types (packages/surface/src/operations/types.ts): declareType and closeType, in the order of every
// administration's route (administrationRoute.ts); listTypes, in the order of the Spaces' list (spacesRoute.ts). A declaration: its body
// and its contract held to the catalog's rule before any statement; its caller read with the type it names and what the masker's call
// carries; refused what the catalog refuses -- an id it does not hold, a base type's name, read off the base vocabulary whatever the catalog
// stores so far, a name another type holds --; the type's texts masked, and refused where any names a person or holds a value, by the rule
// the schema step holds a proposal to (schemaStep.ts, typeHeld); the version held to the newest, compatible or none; then its one write. WHETHER
// TYPED WRITES ALONE FILL THE TYPE is kept as a request gives it, or the request refused: whichever gives it -- a version's declaration, one asked again,
// its contract the newest's, or a change of a type with no version, of a declared type alone -- is held to what stands behind the type's lock, never to
// what was read before the masker's call, since another administrator may have changed it meanwhile. A state is one statement, that change a transaction
// of two; the list is one, no masker, and says the choice of a type that made it, never of another.

import { randomBytes } from 'node:crypto';
import { TYPE_DECLARATION_MOST_BYTES, TypeDeclaration, TypeStateChange, heldWords } from '../../../../packages/surface/src/index.ts';
import type { DatabaseHandle } from '../../../../packages/db/src/index.ts';
import { numberDigits, type TypeMaskAnswer, type WireWrap } from '../../../../packages/masker-wire/src/index.ts';
import { KEY_OPERATION_OF, type SpaceReadCaller } from '../../../../packages/kernel-authorization/src/index.ts';
import { contractFault } from '../catalog/contractFault.ts';
import { PART_MEMBERS, partRequires } from '../catalog/contractWords.ts';
import { BASE_VOCABULARY, type TypeContract } from '../catalog/typeContract.ts';
import { keyIn, typeHeld } from '../ingest/document/schemaStep.ts';
import { isApiKeyBearer, proveApiKey } from '../keys/apiKeys.ts';
import { MaskerRefused, MaskerUnavailable, type MaskerChannel } from '../masker/channel.ts';
import { refusalKind } from '../masker/refusals.ts';
import { AdministrationReadFailure } from '../repositories/administration.ts';
import type { ListedVersion } from '../repositories/catalogNames.ts';
import type { CarriedWrap } from '../repositories/sealedIngestFacts.ts';
import type { ProjectReadFacts } from '../repositories/spaceReadFacts.ts';
import { readSpacesUnderApiKey, readSpacesUnderSession, SpaceReadFactsFailure } from '../repositories/spaceReadFacts.ts';
import type { NamedCandidate } from '../repositories/spaceCandidates.ts';
import { TypeStoreFailure, declareVersion, readDeclaration, setTypeState, setTypeWriters, type StoredVersion, type WritersSet } from '../repositories/typeDeclarations.ts';
import { admittedSpaces } from '../search/readerView.ts';
import type { SessionReader } from '../session/sessions.ts';
import { callerRefused, provenRequest, refusedUnread, type AdministrationRouteOptions } from './administrationRoute.ts';
import { internal, maskerDeadline, maskerUnavailable, pastAppRate, rateLimited, refusedSessionOrKey, statementFailure, thrown, unauthorized } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { limitedAs, type CredentialLimiter } from './credentialLimits.ts';
import { boundedIssues, invalidRequest, refused, schemaIssues, type BodyIssue } from './problem.ts';
import type { RequestProofVerifier } from './requestProof.ts';
import { presentedBearer } from './requestHeaders.ts';
import type { Handler, RouteAnswer } from './server.ts';
import { sortedJsonText } from '../jsonText.ts';

/** The most bytes a declaration's body holds: the operation's, a transport's choice (packages/surface, declareType's x-gb-body-most). */
export const TYPE_BODY_LIMIT_BYTES = TYPE_DECLARATION_MOST_BYTES;

/** Twice the structure of a declaration's largest body: 64 fields with a default list of 64, the key, the subject and the period's lists. */
const TYPE_STRUCTURE = twice({ depth: 4, values: 64 * (5 + 64) + 3 * 64 + 16, keys: 64 * 5 + 16 });

/** The base vocabulary's names, which no declaration takes: before a project's first third stage writes them into its catalog too (stageThree.ts). */
const BASE_NAMES: ReadonlySet<string> = new Set(BASE_VOCABULARY.map((type) => type.typeName));

/** A new type's id: 'typ_' and 24 lowercase hex from the CSPRNG, as the catalog mints one. */
export function mintTypeId(): string {
    return `typ_${randomBytes(12).toString('hex')}`;
}

/**
 * A version as the surface's TypeVersion writes it: who wrote it by its class, administrator for a declared one; and that typed writes alone fill its type
 * where they do, and only there, so that what a program reads of any other is what it always read.
 */
export function versionAnswer(version: StoredVersion | ListedVersion): Record<string, unknown> {
    return {
        typeId: version.typeId, name: version.typeName, version: version.version, origin: version.origin, state: version.state,
        ...(version.typedWritesOnly ? { typedWritesOnly: true } : {}),
        creator: version.origin === 'declared' ? 'administrator' : version.createdByClass ?? null,
        description: version.description, standard: version.standard, fields: version.fields, unitKey: version.unitKey, subject: version.subject,
        succession: version.succession, reference: version.reference, commonOrder: version.commonOrder, personalValues: version.personalValues, period: version.period,
    };
}

/** Two members of a contract of one content, whatever their keys' order; one absent is null, as its row holds it. */
const same = (a: unknown, b: unknown): boolean => sortedJsonText(a ?? null) === sortedJsonText(b ?? null);

/** The members a version keeps of the one before, but its fields and, at an adoption, its common order. */
const KEPT = ['description', 'standard', 'unitKey', 'personalValues', 'period', 'succession', 'subject', 'reference'] as const;

/**
 * How a declaration stands to the newest version of its type: the same (asked again), compatible -- the newest's fields first, as they are,
 * then only optional fields with their defaults, every other member kept, the common order too but where the newest is a write's, whose
 * adoption gives it --, or neither.
 */
export function versionStanding(newest: TypeContract, next: Omit<TypeContract, 'version' | 'origin' | 'typeName'>): 'same' | 'compatible' | 'incompatible' {
    if (KEPT.some((member) => !same(newest[member], next[member]))) return 'incompatible';
    if (newest.origin !== 'auto' && newest.commonOrder !== next.commonOrder) return 'incompatible';
    if (next.fields.length < newest.fields.length || newest.fields.some((field, i) => !same(field, next.fields[i]))) return 'incompatible';
    const added = next.fields.slice(newest.fields.length);
    if (added.some((field) => field.required || field.default === undefined)) return 'incompatible';
    return added.length === 0 && newest.origin === 'declared' ? 'same' : 'compatible';
}

/** What a declaration asks the masker to read, by where the request gives it: a list of names, or a text; `digits`, a number's, which is none of the request's. */
type DeclaredText = ReadonlyArray<{ readonly path: string; readonly name: string }> | { readonly path: string; readonly text: string; readonly digits?: true };

/**
 * A text of a declaration that holds what no type may (typeHeld), as its issues say it: one for each of the words read as a name or a value, by
 * where they stand in it and as what they were read, and of a list each name read so. Never the words, which its writer has.
 */
function heldIssues(asked: DeclaredText, { derived, read }: TypeMaskAnswer, { at, why }: ReturnType<typeof typeHeld>[number]): BodyIssue[] {
    const answer = derived[at]!;
    if (!('text' in asked)) {
        const held = asked.flatMap(({ path }, item): BodyIssue[] => {
            const verdict = 'identifiers' in answer ? answer.identifiers[item] : undefined;
            if (verdict === undefined || !(verdict.holdsMasked || verdict.holdsClear)) return [];
            const reading = read.find((one) => one.at === at && 'item' in one && one.item === item);
            return [{ path, code: why, ...(reading === undefined ? {} : { message: heldWords(reading.as) }) }];
        });
        return held.length > 0 ? held : [{ path: asked[0]!.path, code: why }];
    }
    const { path, text } = asked;
    const key = why === 'holds_key' ? keyIn(text) : null;
    const stretches = key !== null ? [{ ...key, as: 'KEY' as const }] : read.flatMap((one) => (one.at === at && 'start' in one ? [one] : []));
    if (stretches.length === 0) return [{ path, code: why }];
    if (asked.digits === true) return [{ path, code: why, message: heldWords(stretches[0]!.as) }];
    const pointsTo = (unit: number): number => Array.from(text.slice(0, unit)).length;
    return stretches.map(({ start, end, as }) => ({ path, code: why, position: pointsTo(start), message: heldWords(as, { from: pointsTo(start), to: pointsTo(end) }) }));
}

/** A failure of the masker's call, as a declaration answers it: absent, 503; its budget run out, 503 deadline_exceeded; its bound, 413 content_too_long. */
function maskerFailed(error: unknown): RouteAnswer {
    if (error instanceof MaskerUnavailable) return maskerUnavailable('masker_unavailable');
    if (error instanceof MaskerRefused) {
        const answer = refusalKind(error.refusal);
        if (answer.kind === 'deadline') return maskerDeadline(error.refusal);
        if (answer.kind === 'unavailable') return maskerUnavailable(error.refusal);
        if (answer.kind === 'problem' && answer.code === 'content_too_long') return refused('content_too_long', {}, { refusal: error.refusal });
        return internal({ maskerRefusal: error.refusal });
    }
    return thrown(error);
}

/** A wrap the first statement read, as the masker's call carries it. */
const wireOf = (wrap: CarriedWrap): WireWrap => ({ purpose: wrap.purpose as WireWrap['purpose'], space: wrap.space, counter: wrap.counter, kid: wrap.kid, blob: wrap.blob });

/** A statement's failure as a route answers it. */
function failed(error: unknown): RouteAnswer {
    if (error instanceof TypeStoreFailure || error instanceof AdministrationReadFailure || error instanceof SpaceReadFactsFailure) return statementFailure(error.name, error.code);
    return thrown(error);
}

/** What the request keeps past the masker's call, in milliseconds: its statement and its answer, as a write's (sealedIngestRoute.ts, AFTER_THE_CALL_MS). */
const AFTER_THE_MASKING_MS = 1_000;

export type TypeRouteOptions = AdministrationRouteOptions & {
    /** The channel to the masker, on mTLS: the type's masking alone. */
    readonly masker: Pick<MaskerChannel, 'typeMask'>;
    readonly reader: Pick<SessionReader, 'prove'>;
    readonly verifyRequestProof: RequestProofVerifier;
    /** The limits per client, this replica's: a list takes the search's. */
    readonly limiter?: CredentialLimiter;
};

/** A cursor of the catalog's list: a version's type id and number, as the page before wrote it. */
const TYPE_CURSOR = /^(typ_[a-f0-9]{24}):([1-9][0-9]{0,5})$/;

/** A page of the list, the versions the gate lets the caller read: none admitted, 403; a project absent, 404. */
function listAnswer(facts: ProjectReadFacts, candidates: readonly NamedCandidate[], caller: SpaceReadCaller, types: readonly ListedVersion[] | null, limit: number): RouteAnswer {
    if (facts.project === null) return refused('project_not_found');
    if (admittedSpaces(facts, candidates, caller, KEY_OPERATION_OF.listTypes).length === 0) return refused('not_a_member');
    const rows = types ?? [];
    const shown = rows.slice(0, limit);
    const last = shown.at(-1);
    return {
        status: 200, body: { data: shown.map(versionAnswer), nextCursor: rows.length > limit && last !== undefined ? `${last.typeId}:${last.version}` : null },
        outcome: { rows: shown.length },
    };
}

/** A change that says a version or its state, or nothing of who fills the type: held to both, each that it lacks an issue of its own. */
const VersionAndState = TypeStateChange.extend({ version: TypeStateChange.shape.version.unwrap(), state: TypeStateChange.shape.state.unwrap() });

/** What a change is held to: who fills the type where that is all it gives, else a version and its state, with that or without. */
const changeForm = (body: object): typeof TypeStateChange | typeof VersionAndState => ('typedWritesOnly' in body && !('version' in body) && !('state' in body) ? TypeStateChange : VersionAndState);

/** What a change of a type with no version is answered: what the caller may not, a type no administrator declared, one not there, or the version. */
function changeAnswer({ caller, version, origin }: Pick<WritersSet, 'caller' | 'version'> & { readonly origin?: WritersSet['origin'] }): RouteAnswer {
    const refusal = callerRefused(caller, 'admin');
    if (refusal !== null) return refusal;
    if (origin === 'standard') return refused('type_not_declarable');
    if (origin === 'auto') return refused('type_not_declared');
    return version === null ? refused('type_not_found') : { status: 200, body: versionAnswer(version), outcome: { rows: 1 } };
}

/** The routes of a project's types, by operationId. */
export function createTypeRoutes(options: TypeRouteOptions): Readonly<Record<'declareType' | 'closeType' | 'listTypes', Handler>> {
    const declareRoute: Handler = {
        bodyLimitBytes: TYPE_BODY_LIMIT_BYTES,
        bodyStructure: TYPE_STRUCTURE,
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const parsed = TypeDeclaration.safeParse(request.body ?? {});
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, request.body ?? {}), 'invalid_body');
            const body = parsed.data;
            if ((body.typeId === undefined) === (body.name === undefined)) return invalidRequest([{ path: '', code: 'one_type', message: 'A typeId or a name' }], 'invalid_body');
            const contract = {
                description: body.description, standard: body.standard ?? null, fields: body.fields, unitKey: body.unitKey, subject: body.subject,
                succession: body.succession, reference: body.reference ?? null, commonOrder: body.commonOrder ?? false, personalValues: body.personalValues ?? [],
                period: body.period ?? null,
            } as Omit<TypeContract, 'typeName' | 'version' | 'origin'>;
            const fault = contractFault(contract.fields, contract.unitKey, contract.personalValues, contract.period ?? undefined, contract.succession, contract.subject,
                contract.reference ?? undefined);
            if (fault !== null) return invalidRequest([{ path: `/${PART_MEMBERS[fault]}`, code: 'contract_fault' }], 'invalid_body', partRequires(fault));
            const projectId = request.params.projectId as string;
            try {
                const read = await readDeclaration(proven.db, proven.proof, projectId, body.typeId === undefined ? { typeName: body.name! } : { typeId: body.typeId });
                const refusal = callerRefused(read.caller, 'admin');
                if (refusal !== null) return refusal;
                const { newest } = read;
                if (body.typeId !== undefined && newest === null) return refused('type_not_found');
                const typeName = newest?.typeName ?? body.name!;
                // A base type's name, or a type of the base vocabulary under another: a person's erasure rewrites a standard type's name.
                if (BASE_NAMES.has(typeName) || newest?.origin === 'standard') return refused(body.typeId === undefined ? 'type_name_taken' : 'type_not_declarable');
                if (body.typeId === undefined && newest !== null && newest.origin !== 'declared') return refused('type_name_taken');
                // The type's names, its texts and its defaults' texts, masked by the rule a proposed type is held to: a number's default as its
                // digits, its sign aside, which a card's, a phone's or an account's number is a value as.
                const defaults = contract.fields.flatMap((field, i): Array<Extract<DeclaredText, { readonly text: string }>> => (typeof field.default === 'string' ? [{ path: `/fields/${i}/default`, text: field.default }]
                    : typeof field.default === 'number' ? [{ path: `/fields/${i}/default`, text: numberDigits(field.default) ?? String(field.default), digits: true }]
                    : Array.isArray(field.default) ? field.default.map((text, j) => ({ path: `/fields/${i}/default/${j}`, text })) : []));
                const prose = [{ path: '/description', text: contract.description }, ...contract.fields.map((field, i) => ({ path: `/fields/${i}/description`, text: field.description })),
                    ...defaults];
                // The type's name, the catalog's of a version by its type's id, with its fields' names. Its standard an identifier of its own, read as
                // they are, so that a name it holds refuses the type by its path.
                const names = [{ path: body.typeId === undefined ? '/name' : '/typeId', name: typeName }, ...contract.fields.map((field, i) => ({ path: `/fields/${i}/name`, name: field.name }))];
                const aligned = contract.standard === null ? [] : [{ path: '/standard', name: contract.standard }];
                const asked: readonly DeclaredText[] = [names, ...aligned.map((one) => [one]), ...prose];
                // The masker's call given the request's time left, in whole milliseconds, less what its statement and answer keep; none, no call.
                const budgetMs = Math.floor(request.timeLeft() - AFTER_THE_MASKING_MS);
                if (budgetMs < 1) return maskerDeadline('deadline_passed');
                let masked;
                try {
                    masked = await options.masker.typeMask({
                        workspace: projectId, roots: read.carried.roots.map(wireOf), knownIdentities: read.carried.known, vetoes: read.carried.vetoes,
                        registryGeneration: read.carried.registryGeneration, profile: read.carried.maskingProfile,
                        derived: asked.map((one) => ('text' in one ? { text: one.text } : { identifiers: one.map(({ name }) => name) })),
                    }, request.signal, request.traceId, budgetMs);
                } catch (error) {
                    return maskerFailed(error);
                }
                const held = typeHeld(masked.derived);
                if (held.length > 0) return refused('type_holds_data', { issues: boundedIssues(held.flatMap((one) => heldIssues(asked[one.at]!, masked, one))) });
                const texts = masked.derived.slice(1 + aligned.length).map((d) => ('masked' in d ? d.masked : ''));
                const maskedDefaults = new Map(defaults.map((d, i) => [d.path, texts[1 + contract.fields.length + i]!]));
                const declared = {
                    ...contract, description: texts[0]!,
                    fields: contract.fields.map((field, i) => ({
                        ...field, description: texts[1 + i]!,
                        ...(typeof field.default === 'string' ? { default: maskedDefaults.get(`/fields/${i}/default`)! }
                            : Array.isArray(field.default) ? { default: field.default.map((_, j) => maskedDefaults.get(`/fields/${i}/default/${j}`)!) } : {}),
                    })),
                };
                let version = 1;
                if (newest !== null) {
                    const standing = versionStanding(newest, declared);
                    // Asked again: the version as it is, nothing written. A choice of who fills the type that it gives is held to the one that stands now, not to the one read before the masker's call.
                    if (standing === 'same') {
                        if (body.typedWritesOnly === undefined) return { status: 200, body: versionAnswer(newest), outcome: { repeated: true } };
                        const set = await setTypeWriters(proven.db, proven.proof, projectId, newest.typeId, body.typedWritesOnly, { newest: newest.version });
                        const again = callerRefused(set.caller, 'admin');
                        if (again !== null) return again;
                        return set.version === null ? refused('type_moved') : { status: 200, body: versionAnswer(set.version), outcome: { repeated: true } };
                    }
                    // A name names a new type: one another type holds is no version of it.
                    if (body.typeId === undefined) return refused('type_name_taken');
                    if (standing === 'incompatible') return refused('incompatible_version');
                    version = newest.version + 1;
                }
                const vocabulary = masked.derived.map((d) => ({ entries: d.vocabulary.entries, kept: d.keptEntries }));
                const entries = [...new Set(vocabulary.flatMap((v) => v.entries))].sort();
                const uncounted = [...new Set(vocabulary.flatMap((v) => v.kept))].filter((e) => !entries.includes(e)).sort();
                const written = await declareVersion(proven.db, proven.proof, projectId, {
                    ...declared, typeName, version, typeId: newest?.typeId ?? mintTypeId(),
                }, proven.at, { entries, uncounted }, body.typedWritesOnly);
                const again = callerRefused(written.caller, 'admin');
                if (again !== null) return again;
                if (written.declared === null) return refused(newest === null ? 'type_name_taken' : 'type_moved');
                return { status: 201, body: versionAnswer(written.declared), outcome: { rows: 1 } };
            } catch (error) {
                return failed(error);
            }
        },
    };

    const stateRoute: Handler = {
        bodyLimitBytes: 1024,
        bodyStructure: twice({ depth: 1, values: 3, keys: 3 }),
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const body = request.body ?? {};
            const parsed = changeForm(Object(body)).safeParse(body);
            if (!parsed.success) return invalidRequest(schemaIssues(parsed.error.issues, body), 'invalid_body');
            const { version, state, typedWritesOnly } = parsed.data;
            const [projectId, typeId] = [request.params.projectId as string, request.params.typeId as string];
            try {
                return changeAnswer(typedWritesOnly !== undefined
                    ? await setTypeWriters(proven.db, proven.proof, projectId, typeId, typedWritesOnly, version === undefined ? null : { version, state: state! })
                    : await setTypeState(proven.db, proven.proof, projectId, typeId, version!, state!));
            } catch (error) {
                return failed(error);
            }
        },
    };

    const listRoute: Handler = {
        bodyLimitBytes: 0,
        async handle({ method, target, headers, bytes, params, query, signal, calledWith }): Promise<RouteAnswer> {
            const early = refusedSessionOrKey(headers);
            if (early !== null) return early;
            const bearer = presentedBearer(headers) as string;
            const verified = options.verifyRequestProof({ method, target, headers, bearer, ...(bytes === undefined ? {} : { bytes }) });
            if ('refusal' in verified) return verified.refusal;
            const { thumbprint } = verified;
            const limit = query.limit === undefined ? 25 : Number(query.limit);
            const cursor = query.cursor === undefined ? null : TYPE_CURSOR.exec(query.cursor);
            if (query.cursor !== undefined && cursor === null) return invalidRequest([{ in: 'query', name: 'cursor', code: 'malformed_parameter' }]);
            const types = { after: cursor === null ? null : { typeId: cursor[1]!, version: Number(cursor[2]) }, rows: limit };
            // The catalog reads under the search's limit, as a read of the memory does.
            const limited = options.limiter?.take(limitedAs(bearer, thumbprint), 'search');
            if (limited !== undefined && !limited.ok) return rateLimited(limited.retryAfterSeconds);
            const scope = { projectId: params.projectId as string };
            const db = options.database.forRequest(signal);
            const at = (options.now ?? Date.now)();
            try {
                if (isApiKeyBearer(bearer)) {
                    const keyProof = proveApiKey(bearer, thumbprint, at);
                    if (keyProof === null) return unauthorized('malformed_bearer');
                    const read = await readSpacesUnderApiKey(db, scope, keyProof, { types });
                    if (read.key === null) return unauthorized(read.reason);
                    const { key } = read;
                    calledWith?.(key.keyId);
                    const pastApp = pastAppRate(options.limiter, key);
                    if (pastApp !== null) return pastApp;
                    return listAnswer(read.facts, read.spaces, { kind: 'api_key', projectId: key.projectId, spaceIds: key.spaceIds, readSpaceIds: key.readSpaceIds, operations: key.operations },
                        read.types, limit);
                }
                const proof = options.reader.prove(bearer, thumbprint);
                if (proof === null) return unauthorized('malformed_bearer');
                const read = await readSpacesUnderSession(db, scope, proof, { types });
                if (read.session === null) return unauthorized(read.reason);
                if (read.session.use !== 'data') return refused('data_session_required');
                return listAnswer(read.facts, read.spaces, { kind: 'subject', subject: read.session.subject }, read.types, limit);
            } catch (error) {
                return failed(error);
            }
        },
    };

    return Object.freeze({ declareType: declareRoute, closeType: stateRoute, listTypes: listRoute });
}
