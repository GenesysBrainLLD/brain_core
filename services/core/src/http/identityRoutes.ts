// The routes of a project's identity classes: linkIdentities, vetoIdentities, unmergeIdentities and removeUnmerge, each a handler the
// composition serves on the public listener (application.ts), in the order of every administration's route (administrationRoute.ts):
// the Idempotency-Key and the body before any statement, the caller read before the project's lock of identities, then the operation's
// one transaction (repositories/identityClasses.ts), its classes computed by the masker, absent a 503, each of its refusals a problem.
// Asked again with its key and the same request, an operation answers what it did the first time, nothing written; another request under
// the key is 422 (administrationOperation.ts, the fingerprint); a generation the body names that is not the project's current one, 409.
// An identity is named by its id in the body and in the answer, never in an outcome.

import { IdentityLink, IdentityPair, IdentityUnmerge, IdentityUnmergeRemoval, UNMERGED_MOST } from '../../../../packages/surface/src/index.ts';
import { AdministrationReadFailure } from '../repositories/administration.ts';
import { ClassesRefused, classesFailure, writeClasses, type ClassesAnswer, type ClassesMasker, type ClassesOperation } from '../repositories/identityClasses.ts';
import { idempotencyKeyDigest, operationFingerprint, readIdempotencyKey, type FingerprintMember } from './administrationOperation.ts';
import { admittedWriter, callerRefused, provenRequest, refusedUnread, type AdministrationRouteOptions } from './administrationRoute.ts';
import { MaskerRefused, MaskerUnavailable } from '../masker/channel.ts';
import { refusalAnswer } from '../masker/refusals.ts';
import { internal, maskerDeadline, maskerUnavailable, statementFailure } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { invalidRequest, refused, schemaIssues, type BodyIssue } from './problem.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';

/** The most bytes a body of a link or a veto may hold: two ids and a type, each character written as six, and its members. */
export const PAIR_BODY_LIMIT_BYTES = 4 * 1024;

/** The most bytes an unmerge's body may hold: its UNMERGED_MOST ids, each character written as six. */
export const UNMERGE_BODY_LIMIT_BYTES = 32 * 1024;

/** The most bytes a removal's body may hold: two generations, each digit written as six. */
export const REMOVAL_BODY_LIMIT_BYTES = 1024;

/** Twice the structure of a body of a pair, { identity, other, type, generation }, and of an unmerge's, { members: [ids], generation }. */
const PAIR_STRUCTURE = twice({ depth: 1, values: 5, keys: 4 });
const UNMERGE_STRUCTURE = twice({ depth: 2, values: UNMERGED_MOST + 3, keys: 2 });

/** Twice the structure of a removal's body, { unmerge, generation }. */
const REMOVAL_STRUCTURE = twice({ depth: 1, values: 3, keys: 2 });

/** Each kind's bounds of its body: its bytes and its structure. */
const BOUNDS: Readonly<Record<ClassesOperation['kind'], { readonly bytes: number; readonly structure: ReturnType<typeof twice> }>> = {
    link: { bytes: PAIR_BODY_LIMIT_BYTES, structure: PAIR_STRUCTURE }, veto: { bytes: PAIR_BODY_LIMIT_BYTES, structure: PAIR_STRUCTURE },
    unmerge: { bytes: UNMERGE_BODY_LIMIT_BYTES, structure: UNMERGE_STRUCTURE }, removal: { bytes: REMOVAL_BODY_LIMIT_BYTES, structure: REMOVAL_STRUCTURE },
};

const issue = (path: string, code: string, message: string): BodyIssue => ({ path, code, message });

/** What a body asks: its operation, and the generation its caller read, none where it names none. */
type Asked = { readonly operation: ClassesOperation; readonly generation: number | null };

/** The operation a body names, or the 400 of one that names none: a pair of one identity twice, a member named twice. */
function operationOf(kind: ClassesOperation['kind'], request: RouteRequest): Asked | { readonly answer: RouteAnswer } {
    const body = request.body ?? {};
    if (kind === 'removal') {
        const parsed = IdentityUnmergeRemoval.safeParse(body);
        if (!parsed.success) return { answer: invalidRequest(schemaIssues(parsed.error.issues, body), 'invalid_body') };
        return { operation: { kind, unmerge: parsed.data.unmerge }, generation: parsed.data.generation };
    }
    if (kind === 'unmerge') {
        const parsed = IdentityUnmerge.safeParse(body);
        if (!parsed.success) return { answer: invalidRequest(schemaIssues(parsed.error.issues, body), 'invalid_body') };
        if (new Set(parsed.data.members).size !== parsed.data.members.length) return { answer: invalidRequest([issue('/members', 'member_twice', 'Each member once')], 'invalid_body') };
        return { operation: { kind, members: parsed.data.members }, generation: parsed.data.generation };
    }
    const parsed = (kind === 'link' ? IdentityLink : IdentityPair).safeParse(body);
    if (!parsed.success) return { answer: invalidRequest(schemaIssues(parsed.error.issues, body), 'invalid_body') };
    const { identity, other } = parsed.data;
    const generation = parsed.data.generation ?? null;
    if (identity === other) return { answer: invalidRequest([issue('/other', 'same_identity', 'Two identities: the other is another')], 'invalid_body') };
    if (kind === 'veto') return { operation: { kind, pair: [identity, other] }, generation };
    return { operation: { kind, pair: [identity, other], type: (parsed.data as { type?: string }).type ?? null }, generation };
}

/** The operations by their kind, as their fingerprints name them. */
const OPERATION_ID: Readonly<Record<ClassesOperation['kind'], string>> = {
    link: 'linkIdentities', veto: 'vetoIdentities', unmerge: 'unmergeIdentities', removal: 'removeUnmerge',
};

/**
 * What shapes an operation, as its fingerprint covers it: the project, the identities it names, a pair's smaller first, an unmerge's in
 * order, or the unmerge a removal names; and the generation read.
 */
function fingerprintOf(projectId: string, { operation, generation }: Asked): string {
    const members: FingerprintMember[] = operation.kind === 'unmerge' ? [[...operation.members].sort()] : operation.kind === 'removal' ? [operation.unmerge]
        : [...operation.pair].sort();
    if (operation.kind === 'link') members.push(operation.type);
    return operationFingerprint(OPERATION_ID[operation.kind], [projectId, ...members, generation]);
}

/** An operation's answer: the generation it published, the classes it leaves, the manual links among them that stand in none. */
const classesAnswer = (answer: ClassesAnswer): RouteAnswer => ({
    status: 200,
    body: {
        generation: answer.generation,
        classes: answer.classes.map((c) => ({ root: c.root, type: c.type, members: [...c.members] })),
        refused: answer.refused.map((r) => ({ identity: r.a, other: r.b, version: r.version, reason: r.why })),
    },
    outcome: { rows: answer.classes.length, ...(answer.repeated === true ? { repeated: true } : {}) },
});

/** What the operation met, as the route answers it. */
function failed(error: unknown): RouteAnswer {
    if (error instanceof ClassesRefused) {
        if (error.code !== 'caller') return refused(error.code);
        return (error.caller === null ? null : callerRefused(error.caller, 'admin')) ?? internal({ failure: error.name });
    }
    if (error instanceof AdministrationReadFailure) return statementFailure(error.name, error.code);
    // The masker computes the classes: absent, 503; its budget run out, 503; any refusal of what the core sent, the core's own defect.
    if (error instanceof MaskerUnavailable) return maskerUnavailable('masker_unavailable');
    if (error instanceof MaskerRefused) {
        const answer = refusalAnswer(error.refusal);
        if (answer.kind === 'deadline') return maskerDeadline(error.refusal);
        if (answer.kind === 'unavailable') return maskerUnavailable(error.refusal);
        return internal({ maskerRefusal: error.refusal });
    }
    const failure = classesFailure(error);
    return statementFailure(failure.name, failure.code);
}

/** The routes of a project's identity classes, by operationId. */
export function createIdentityRoutes(options: AdministrationRouteOptions & { readonly masker: ClassesMasker }):
    Readonly<Record<'linkIdentities' | 'vetoIdentities' | 'unmergeIdentities' | 'removeUnmerge', Handler>> {
    const route = (kind: ClassesOperation['kind']): Handler => ({
        bodyLimitBytes: BOUNDS[kind].bytes,
        bodyStructure: BOUNDS[kind].structure,
        refuseUnread: refusedUnread,
        async handle(request) {
            const proven = provenRequest(request, options);
            if ('refusal' in proven) return proven.refusal;
            const key = readIdempotencyKey(request.headers);
            if (!key.ok) return refused(key.reason);
            const asked = operationOf(kind, request);
            if ('answer' in asked) return asked.answer;
            const projectId = request.params.projectId as string;
            const classesRequest = { keyDigest: idempotencyKeyDigest(key.key), fingerprint: fingerprintOf(projectId, asked), generation: asked.generation };
            try {
                const allowed = await admittedWriter(proven, projectId);
                if ('answer' in allowed) return allowed.answer;
                return classesAnswer(await writeClasses(proven.db, options.masker, proven.proof, projectId, asked.operation, classesRequest, proven.at));
            } catch (error) {
                return failed(error);
            }
        },
    });
    return Object.freeze({ linkIdentities: route('link'), vetoIdentities: route('veto'), unmergeIdentities: route('unmerge'), removeUnmerge: route('removal') });
}
