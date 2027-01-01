// A person's request on the surface: what she asks the project's administrators about herself -- her erasure, by one of her identities or
// by her account, or a veto between two identities --, its state as she reads it, and the administrators' list and closure. An identity is
// named by its id, the 16 lowercase hex every tag of it carries, as the administrators' own operations name it; her account is who asks.

import { PERSON_REQUEST_ID } from './common.ts';
import { identityId } from './identities.ts';
import { annotate, component, z } from '../zod.ts';

export const ErasureRequest = component('ErasureRequest', annotate(z.strictObject({
    identity: identityId().optional(),
    account: annotate(z.literal(true), { description: "Her own account, a member's alone, with her session: what she wrote in the project." }).optional(),
}).refine((body) => (body.identity === undefined) !== (body.account === undefined), { message: 'One of her identities, or her account' }), {
    description: 'What she asks the administrators to erase: what the project holds of her under one of her identities, or what she wrote, by her account.',
    oneOf: [{ type: 'object', properties: { identity: { type: 'string' } }, required: ['identity'] }, { type: 'object', properties: { account: { type: 'boolean' } }, required: ['account'] }],
}));

/** A veto she asks, two identities and nothing more: its own, apart from IdentityPair, which the administrators' operation takes and widens. */
export const VetoRequest = component('VetoRequest', annotate(z.strictObject({
    identity: identityId(),
    other: identityId(),
}), { description: 'Two identities of the project, another each: what she asks the administrators to veto, that they are not one entity.' }));

const requestFields = {
    requestId: annotate(z.string().regex(PERSON_REQUEST_ID), { description: "The person's request's id, the server's: req_ and 24 lowercase hex. An HTTP request's, which its answer's GB-Request-Id names, is of the same form and is none of these." }),
    kind: annotate(z.enum(['erasure', 'veto', 'account']), { description: 'erasure, of one identity; veto, between two; account, of what she wrote by her account.' }),
    identity: annotate(z.string().nullable(), { description: "The identity it names, a veto's smaller one; null for an account's, and once her erasure took it." }),
    other: annotate(z.string().nullable(), { description: "A veto's other identity; null for an erasure, and once her erasure took it." }),
    state: annotate(z.enum(['open', 'done', 'refused']), { description: 'open until an administrator closes it, done or refused.' }),
    askedAt: annotate(z.string(), { description: 'When it was asked.' }),
    closedAt: annotate(z.string().nullable(), { description: 'When an administrator closed it; null while it is open.' }),
};

export const PersonRequest = component('PersonRequest', annotate(z.looseObject(requestFields), {
    description: "A person's request, as she reads it: it erases, links or splits nothing itself.",
}));

export const PersonRequestEntry = component('PersonRequestEntry', annotate(z.looseObject({
    ...requestFields,
    askedBy: annotate(z.looseObject({
        kind: annotate(z.enum(['member', 'end_user']), { description: 'member, by her session; end_user, through her app\'s key.' }),
        id: annotate(z.string().nullable(), {
            description: "The member's subject, which an account's confirmation takes, or the end user's id, eu_ and 24 lowercase hex; null once her account's erasure, "
                + 'or the end user\'s deletion, took it.',
        }),
        appId: annotate(z.string().optional(), { description: "An end user's app, while her id is there." }),
    }), { description: 'Who asked.' }),
}), { description: "A person's request, as the administrators list it, with who asked." }));

export const PersonRequestPage = component('PersonRequestPage', annotate(z.looseObject({
    data: z.array(PersonRequestEntry),
    nextCursor: annotate(z.string().nullable(), { description: 'The cursor of the next page; null on the last.' }),
}), { description: "A page of the project's open requests, oldest first." }));

export const PersonRequestClosure = component('PersonRequestClosure', annotate(z.strictObject({
    requestId: annotate(z.string().regex(PERSON_REQUEST_ID), { description: 'The request closed.' }),
    outcome: annotate(z.enum(['done', 'refused']), { description: "done, an administrator acted on it with the operations that do; refused, they did not." }),
}), { description: "An open request closed by an administrator, done or refused, with its audit line." }));
