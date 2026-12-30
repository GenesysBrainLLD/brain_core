// A person's erasure on the surface: an administrator's proposal, asked with one of her identities and the reply key its answer is
// encrypted for, since the answer is content -- what is hers at the project's current generation, each candidate with the masked
// passage it stands in --; the confirmation of exact ids at the generation that showed them, of her account, or of both, and what it
// answers; an erasure's state as its record says it, which never names her, and the project's erasures, each by its id, its state and its
// instants alone. An identity is named by its id, the 16 lowercase hex every tag of it carries; an account, by the subject the identity
// provider gives the person.

import { ERASURE_ID, ReplyKey, ReplyKeyBodyRead } from './common.ts';
import { identityId } from './identities.ts';
import { annotate, component, z } from '../zod.ts';

/** The most identities a confirmation names: the erasure's whole list, which the masker's erasure calls take at once (MAX_ERASURE_IDENTITIES), held equal by personErasures.test.ts. */
export const CONFIRMED_MOST = 257;

export const ErasureProposalRequest = component('ErasureProposalRequest', annotate(z.strictObject({
    identity: identityId(),
    replyKey: ReplyKey,
}), {
    description: 'One of her identities, and the reply key the proposal is encrypted for (gbcrep/1): the request proof covers both, so whoever '
        + 'repeats a captured request receives a proposal it cannot open. 1 KiB at most.',
}));

/** A proposal's body as the route first reads it: the identity held to its grammar, the reply key taken as it came for its own refusal. */
export const ErasureProposalBodyRead = z.strictObject({ identity: identityId(), replyKey: ReplyKeyBodyRead.shape.replyKey });

export const ErasureCandidate = component('ErasureCandidate', annotate(z.looseObject({
    identity: annotate(z.string(), { description: 'Its id.' }),
    type: annotate(z.string(), { description: 'Its type, as its tags carry it.' }),
    relation: annotate(z.enum(['class', 'step', 'url', 'seen', 'unlinked']), {
        description: "class, an identity of her class that an administrator's links reach from her; step, one the identity step linked to her "
            + "class, a model's reading that no administrator made; url, a writing inside a page's URL that stands for one of them; seen, an "
            + 'identifier, a domain, an e-mail or a phone a write holds beside one of them; unlinked, an identity the identity step read beside '
            + 'one of them and did not link: a name of hers its judge read below its threshold, or another entity\'s.',
    }),
    passage: annotate(z.looseObject({ documentId: z.string(), ordinal: z.number().int(), text: z.string() }).nullable(), {
        description: "The masked passage it stands in, as stored: the project's first, by document and place, whose tags hold its tag, of the write "
            + 'its relation was recorded at where it names one; null where none does.',
    }),
}), { description: 'A candidate of her erasure, which no erasure takes unconfirmed.' }));

export const ErasureProposal = component('ErasureProposal', annotate(z.looseObject({
    generation: annotate(z.number().int().min(0), {
        description: "The project's current generation of the classes, which a confirmation of these ids names: 0 where none was published.",
    }),
    identity: annotate(z.string(), { description: 'The identity asked.' }),
    candidates: annotate(z.array(ErasureCandidate).max(CONFIRMED_MOST), {
        description: 'What is hers at that generation, one for each id, by relation (class, seen, step, unlinked, url), then by id: at most as many '
            + "as a confirmation takes, the cut keeping her class first, an administrator's links and then the step's, then the writings, then the "
            + 'values, then the identities unlinked.',
    }),
    truncated: annotate(z.boolean(), {
        description: 'True where more ids stand than a confirmation takes: the candidates are the first of them, her class first, and the values seen '
            + 'beside her that are left out are proposed no more once her identity is erased.',
    }),
}), { description: "A person's erasure proposed, given one of her identities." }));

/** What a confirmation names together or not at all: the identity proposed of, the generation and the ids. */
const BY_IDENTITY = ['identity', 'generation', 'identities'] as const;

export const ErasureConfirmationRequest = component('ErasureConfirmationRequest', annotate(z.strictObject({
    identity: identityId().optional(),
    generation: annotate(z.number().int().min(0), {
        description: 'The generation the proposal showed the ids at, one the project keeps: 0 where none was published.',
    }).optional(),
    identities: annotate(z.array(identityId()).min(1).max(CONFIRMED_MOST), {
        description: 'The ids confirmed, each once, the identity among them, each one a candidate of the proposal at that generation and at the '
            + 'current one, a cut one included: the erasure acts on this list alone, whatever generation is published since.',
    }).optional(),
    account: annotate(z.string().min(1).max(2048), {
        description: "Her account, the subject of a person of the project, as her request's askedBy.id or a member's entry answers it: what she wrote as a "
            + 'writer goes too, or alone where no identity is named.',
    }).optional(),
}).refine((body) => {
    const named = BY_IDENTITY.filter((member) => body[member] !== undefined).length;
    return named === BY_IDENTITY.length || (named === 0 && body.account !== undefined);
}, { message: 'The identity, the generation and the ids together, the account, or both' }), {
    description: "A person's erasure confirmed: by her identities -- the identity proposed of, exact ids, and the generation that showed them, the three "
        + 'together --, by her account alone, or by both at once.',
    oneOf: [
        { type: 'object', properties: { identity: { type: 'string' }, generation: { type: 'integer' }, identities: { type: 'array', items: { type: 'string' } } }, required: [...BY_IDENTITY] },
        { type: 'object', properties: { account: { type: 'string' } }, required: ['account'], additionalProperties: false },
    ],
}));

export const ErasureAccepted = component('ErasureAccepted', annotate(z.looseObject({
    status: annotate(z.literal('Accepted'), { description: "The 202's status, as an ingest's." }),
    erasureId: z.string().regex(ERASURE_ID),
    state: annotate(z.literal('confirmed'), { description: 'What its confirmation made it; its state since is the one Location names.' }),
    repeated: annotate(z.boolean(), { description: "True for an operation asked again: the erasure is the first time's, and nothing was written." }),
}), { description: "A person's erasure confirmed: its record, which Location names, its runner told at its commit." }));

/** The states of an erasure, as its record says them. */
export const ERASURE_STATES = ['confirmed', 'erasing', 'erased'] as const;
const erasureState = () => annotate(z.enum(ERASURE_STATES), {
    description: 'confirmed, no attempt taken; erasing, from its first attempt; erased, its last step done.',
});
const finishedAt = () => annotate(z.iso.datetime().nullable(), { description: 'When its last step was done; null until then.' });

export const ErasureState = component('ErasureState', annotate(z.looseObject({
    erasureId: z.string().regex(ERASURE_ID),
    generation: annotate(z.number().int().min(0), { description: "The generation that showed the ids confirmed, or the one current at an account's confirmation: 0 where none was published." }),
    state: erasureState(),
    steps: annotate(z.array(z.looseObject({ name: z.string(), done: z.boolean() })), {
        description: "Its steps, in their order, each done or not: those of her identities, the reading of every text of the project for her names among them, her account's, and the three that end it; one that names no identity starts past the first.",
    }),
    attempts: annotate(z.number().int().min(0), { description: 'The attempts a runner took it for.' }),
    lastFailure: annotate(z.string().nullable(), {
        description: "The code its last attempt was put off by; null since its last success. Two are no failure: requests_in_flight, her account's step waiting for the "
            + 'requests begun before its closing to end, some quarter of an hour, to take what they wrote, or its end, where she was signed in of late, waiting some hour '
            + 'from that closing to take the rows of her sign-ins; and upkeep_pending, its end waiting for the upkeep of the Spaces that held her. One waits for a document: '
            + "handles_missing, no sealed value left of a name of hers to find it by where it stands in clear; nothing of hers is taken until a document names her again, "
            + "and the project's other erasures go on.",
    }),
    confirmedAt: z.iso.datetime(),
    finishedAt: finishedAt(),
    outcome: annotate(z.looseObject({}).nullable(), { description: 'What it came to, in counts, nothing that names her, accountDocuments the documents her account had written: null until it ended.' }),
}), { description: "A person's erasure as its record says it: never her identities, which the record holds until its last step." }));

export const ErasureEntry = component('ErasureEntry', annotate(z.looseObject({
    erasureId: z.string().regex(ERASURE_ID),
    state: erasureState(),
    confirmedAt: annotate(z.iso.datetime(), { description: 'When it was confirmed.' }),
    finishedAt: finishedAt(),
}), { description: "A person's erasure as the project's administrators list it: its id, its state and its instants, and never whom it is of." }));

export const ErasurePage = component('ErasurePage', annotate(z.looseObject({
    data: z.array(ErasureEntry),
    nextCursor: annotate(z.string().nullable(), { description: 'The cursor of the next page; null on the last.' }),
}), { description: "A page of the project's erasures, the first confirmed first." }));

export const ErasureRecipients = component('ErasureRecipients', annotate(z.looseObject({
    erasureId: z.string().regex(ERASURE_ID),
    recipients: annotate(z.array(z.looseObject({
        destination: annotate(z.string(), { description: "The destination a release sent its answer's request to, as the project's switches name it." }),
        day: annotate(z.iso.date(), { description: 'The day, in UTC, of the releases it counts.' }),
        releases: annotate(z.number().int().min(1), { description: 'How many of that day\'s releases to it showed one of her names.' }),
    })).nullable(), {
        description: "Each destination a release showed one of her names to, by day, oldest first, read by the erasure's step of her identities before it wrote "
            + 'her tags [REDACTED] in the lines of those releases; an empty list where none did; null until that step, and for an erasure by her account alone.',
    }),
}), {
    description: "The recipients of an erased person's names (GDPR art. 19), for whoever erases her to decide whether to tell them and what to answer her: the product tells none.",
}));
