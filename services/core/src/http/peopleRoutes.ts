// The routes of a project's people: listAdministrators, addAdministrator, removeAdministrator, listMembers, addMember and removeMember, each
// a handler the composition serves on the public listener (application.ts), in the order of every administration's route
// (administrationRoute.ts). A person is named by their subject, in the body alone and in no outcome, so that no line of the log holds one;
// a subject no row can hold (session/sessions.ts, storableSubject) is refused before any statement. An add and a member's removal are one
// statement (repositories/people.ts); the end of a grant is a killer, whose caller is read before its subject's lock and again behind it.
// A page's cursor names a position and no one: one the list does not hold is refused, after the caller's refusals.

import { Person } from '../../../../packages/surface/src/index.ts';
import { AdministrationReadFailure } from '../repositories/administration.ts';
import { SessionStoreFailure } from '../repositories/authenticationSessions.ts';
import {
    addAdministrator, addMember, listAdministrators, listMembers, PeopleStoreFailure, POSITION, readGrant, readMembership, removeMember,
    type Administrator, type Member, type PeoplePage,
} from '../repositories/people.ts';
import { storableSubject } from '../session/sessions.ts';
import { admittedWriter, asKiller, callerRefused, provenRequest, refusedUnread, type AdministrationRouteOptions } from './administrationRoute.ts';
import { internal, statementFailure, thrown } from './answers.ts';
import { twice } from './bodyStructure.ts';
import { invalidRequest, refused, schemaIssues } from './problem.ts';
import type { Handler, RouteAnswer, RouteRequest } from './server.ts';

/** The most bytes a body that names a person may hold: a subject's 2,048 bytes, each written as six, and its member. */
export const PERSON_BODY_LIMIT_BYTES = 16 * 1024;

/** Twice the structure of a body that names a person, { subject }. */
export const PERSON_BODY_STRUCTURE = twice({ depth: 1, values: 2, keys: 1 });

const administratorAnswer = (a: Administrator): Record<string, unknown> => ({ subject: a.subject, role: a.role, grantedBy: a.grantedBy, grantedAt: a.grantedAt?.toISOString() ?? null });
const memberAnswer = (m: Member): Record<string, unknown> => ({ subject: m.subject, addedBy: m.addedBy, addedAt: m.addedAt.toISOString() });

/** What a subject is, as the issue of one no row can hold says it. */
export const MALFORMED_SUBJECT = 'A subject: not blank, no NUL, no unpaired surrogate, 2,048 bytes of UTF-8 at most';

/** The person a body names; or the 400 of a body that names none, or whose subject no row can hold. */
function personOf(request: RouteRequest): { readonly subject: string } | { readonly answer: RouteAnswer } {
    const parsed = Person.safeParse(request.body ?? {});
    if (!parsed.success) return { answer: invalidRequest(schemaIssues(parsed.error.issues, request.body ?? {}), 'invalid_body') };
    if (storableSubject(parsed.data.subject)) return { subject: parsed.data.subject };
    return { answer: invalidRequest([{ path: '/subject', code: 'malformed_subject', message: MALFORMED_SUBJECT }]) };
}

const NO_SUCH_POSITION = () => invalidRequest([{ in: 'query', name: 'cursor', code: 'invalid_cursor' }]);

/** The page a request asks for; or the 400 of a cursor of no position's shape. */
function pageOf(request: RouteRequest): { readonly after: string | null; readonly limit: number } | { readonly answer: RouteAnswer } {
    const after = request.query.cursor ?? null;
    if (after !== null && !POSITION.test(after)) return { answer: NO_SUCH_POSITION() };
    return { after, limit: request.query.limit === undefined ? 25 : Number(request.query.limit) };
}

/** A page's answer, its caller admitted; or the 400 of a position that is none of the list's. */
function pageAnswer<T>(page: PeoplePage<T>, entryAnswer: (entry: T) => Record<string, unknown>): RouteAnswer {
    if (!page.known) return NO_SUCH_POSITION();
    return { status: 200, body: { data: page.entries.map(entryAnswer), nextCursor: page.more ? page.last : null }, outcome: { rows: page.entries.length } };
}

/** A removal's answer. */
const removal = (removed: boolean): RouteAnswer => ({ status: 200, body: { removed }, outcome: { rows: removed ? 1 : 0 } });

/** A statement's failure as a route answers it. */
function failed(error: unknown): RouteAnswer {
    if (error instanceof PeopleStoreFailure || error instanceof AdministrationReadFailure || error instanceof SessionStoreFailure) return statementFailure(error.name, error.code);
    return thrown(error);
}

/** Nothing written, and nothing read that says why: a defect, never a refusal a client could act on. */
const unexplained = (): RouteAnswer => internal({ failure: 'PeopleStoreFailure' });

/** The routes of a project's people, by operationId. */
export function createPeopleRoutes(options: AdministrationRouteOptions): Readonly<Record<'listAdministrators' | 'addAdministrator' | 'removeAdministrator' | 'listMembers' | 'addMember' | 'removeMember', Handler>> {
    const now = options.now ?? Date.now;
    const read = { bodyLimitBytes: 0 } as const;
    const write = { bodyLimitBytes: PERSON_BODY_LIMIT_BYTES, bodyStructure: PERSON_BODY_STRUCTURE, refuseUnread: refusedUnread } as const;

    return Object.freeze({
        listAdministrators: {
            ...read,
            async handle(request) {
                const proven = provenRequest(request, options);
                if ('refusal' in proven) return proven.refusal;
                const asked = pageOf(request);
                if ('answer' in asked) return asked.answer;
                try {
                    const page = await listAdministrators(proven.db, proven.proof, request.params.projectId as string, asked.after, asked.limit);
                    return callerRefused(page.caller, 'any') ?? pageAnswer(page, administratorAnswer);
                } catch (error) {
                    return failed(error);
                }
            },
        },
        addAdministrator: {
            ...write,
            async handle(request) {
                const proven = provenRequest(request, options);
                if ('refusal' in proven) return proven.refusal;
                const person = personOf(request);
                if ('answer' in person) return person.answer;
                const projectId = request.params.projectId as string;
                try {
                    const added = await addAdministrator(proven.db, proven.proof, projectId, person.subject, proven.at);
                    const refusal = callerRefused(added.caller, 'admin');
                    if (refusal !== null) return refusal;
                    // None where it waited on another add of the person, whose grant its snapshot does not see: read after it.
                    const there = added.administrator === null ? await readGrant(proven.db, proven.proof, projectId, person.subject) : added;
                    return callerRefused(there.caller, 'admin') ?? (there.administrator === null ? unexplained() : { status: 200, body: administratorAnswer(there.administrator) });
                } catch (error) {
                    return failed(error);
                }
            },
        },
        removeAdministrator: {
            ...write,
            async handle(request) {
                const proven = provenRequest(request, options);
                if ('refusal' in proven) return proven.refusal;
                const person = personOf(request);
                if ('answer' in person) return person.answer;
                const projectId = request.params.projectId as string;
                try {
                    const allowed = await admittedWriter(proven, projectId);
                    if ('answer' in allowed) return allowed.answer;
                    const end = await asKiller(proven, person.subject, (tx) => tx.endGrant({ proof: proven.proof, projectId, at: now() }));
                    if (!end.callerOk) return callerRefused(end.caller, 'admin') ?? unexplained();
                    return end.owner ? refused('owner_not_removable') : removal(end.ended);
                } catch (error) {
                    return failed(error);
                }
            },
        },
        listMembers: {
            ...read,
            async handle(request) {
                const proven = provenRequest(request, options);
                if ('refusal' in proven) return proven.refusal;
                const asked = pageOf(request);
                if ('answer' in asked) return asked.answer;
                try {
                    const page = await listMembers(proven.db, proven.proof, request.params.projectId as string, request.params.spaceId as string, asked.after, asked.limit);
                    return callerRefused(page.caller, 'any') ?? (page.space ? pageAnswer(page, memberAnswer) : refused('space_not_found'));
                } catch (error) {
                    return failed(error);
                }
            },
        },
        addMember: {
            ...write,
            async handle(request) {
                const proven = provenRequest(request, options);
                if ('refusal' in proven) return proven.refusal;
                const person = personOf(request);
                if ('answer' in person) return person.answer;
                const { projectId, spaceId } = request.params as { projectId: string; spaceId: string };
                try {
                    const added = await addMember(proven.db, proven.proof, projectId, spaceId, person.subject, proven.at);
                    const refusal = callerRefused(added.caller, 'admin') ?? (added.space ? null : refused('space_not_found'));
                    if (refusal !== null) return refusal;
                    // None where it waited on another add of the person, whose membership its snapshot does not see: read after it.
                    const there = added.member === null ? await readMembership(proven.db, proven.proof, projectId, spaceId, person.subject) : added;
                    const changed = callerRefused(there.caller, 'admin') ?? (there.space ? null : refused('space_not_found'));
                    return changed ?? (there.member === null ? unexplained() : { status: 200, body: memberAnswer(there.member) });
                } catch (error) {
                    return failed(error);
                }
            },
        },
        removeMember: {
            ...write,
            async handle(request) {
                const proven = provenRequest(request, options);
                if ('refusal' in proven) return proven.refusal;
                const person = personOf(request);
                if ('answer' in person) return person.answer;
                const { projectId, spaceId } = request.params as { projectId: string; spaceId: string };
                try {
                    const left = await removeMember(proven.db, proven.proof, projectId, spaceId, person.subject, proven.at);
                    return callerRefused(left.caller, 'admin') ?? (left.space ? removal(left.removed) : refused('space_not_found'));
                } catch (error) {
                    return failed(error);
                }
            },
        },
    } satisfies Record<string, Handler>);
}
