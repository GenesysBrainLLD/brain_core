// What people ask of the installation in memory about what it knows of them: an app's end users, each made and deleted on its key; and the
// requests of a member, or of an end user in whose name the app asks, for an erasure or a veto, read by their asker, listed while they are
// open and closed by an administrator. A request, and its closure, change nothing but the request.

import { Refused, paged, type Answers, type Asked } from './core.ts';
import { classOf, pairOf } from './identities.ts';
import { at, minted, type Project, type Row } from './state.ts';

/** An end user of the app whose key asks. */
function endUserOf({ project, caller }: Asked, endUserId: unknown): Row {
    const held = project.endUsers.find((u) => u.endUserId === endUserId && u.appId === caller.key?.appId);
    if (held === undefined) throw new Refused('end_user_not_found');
    return held;
}

/** Who asks: a member, on her session; or the end user the request of an app names. */
function askerOf(asked: Asked): Row {
    const { caller, input } = asked;
    if (caller.key === null) return { kind: 'member', id: caller.subject };
    const { endUserId, appId } = endUserOf(asked, input.endUser);
    return { kind: 'end_user', id: endUserId, appId };
}

const without = ({ askedBy: _by, ...request }: Row): Row => request;

/** A request made open by whoever asks, of the identities `of` gives once it is known who. */
function opened(asked: Asked, kind: string, of: () => readonly [string | null, string | null]): Row {
    const askedBy = askerOf(asked);
    const [identity, other] = of();
    const request = { requestId: minted(asked.state, 'req_', 24), kind, identity, other, state: 'open', askedAt: at(asked.state), closedAt: null, askedBy };
    asked.project.requests.push(request);
    return without(request);
}

function requestOf(project: Project, requestId: unknown): Row {
    const held = project.requests.find((x) => x.requestId === requestId);
    if (held === undefined) throw new Refused('person_request_not_found');
    return held;
}

export const REQUESTS: Answers = {
    createEndUser({ state, project, caller }) {
        const user = { endUserId: minted(state, 'eu_', 24), createdAt: at(state) };
        project.endUsers.push({ ...user, appId: caller.key?.appId });
        return user;
    },
    deleteEndUser(asked) {
        const { project, input } = asked;
        project.endUsers.splice(project.endUsers.indexOf(endUserOf(asked, input.endUserId)), 1);
        return null;
    },
    askErasure: (asked) => (asked.input.account === true ? opened(asked, 'account', () => [null, null]) : opened(asked, 'erasure', () => {
        classOf(asked.project, asked.input.identity);
        return [String(asked.input.identity), null];
    })),
    askVeto: (asked) => opened(asked, 'veto', () => {
        const [identity, other] = [...pairOf(asked)].sort() as [string, string];
        return [identity, other];
    }),
    getPersonRequest(asked) {
        const { id } = askerOf(asked);
        const held = requestOf(asked.project, asked.input.requestId);
        if ((held.askedBy as Row).id !== id) throw new Refused('person_request_not_found');
        return without(held);
    },
    listPersonRequests: ({ project, input }) => paged(project.requests.filter((x) => x.state === 'open'), 'requestId', input),
    closePersonRequest({ state, project, input }) {
        const held = requestOf(project, input.requestId);
        if (held.state !== 'open') throw new Refused('person_request_closed');
        Object.assign(held, { state: input.outcome, closedAt: at(state) });
        return without(held);
    },
};
