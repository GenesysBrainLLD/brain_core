// A project's identities on the surface: the bodies of an administrator's manual link, veto, unmerge and removal of an unmerge's cut, each
// with the generation its caller read, and what each answers, the classes it leaves at the generation it published; and the administrator's
// list of them, each with its class, its counts and, asked in clear, its forms beside its tag and the pairs the judge is unsure of, which
// the masker renders for the reply key, or at the edge in its own TLS. An identity is named by its id, the 16 lowercase hex every tag of
// it carries, [TYPE_<id>].

import { TIER12_TYPES } from '../../../gbtag/src/index.ts';
import { LIST_PAIRS_MOST } from '../../../masker-wire/src/index.ts';
import { Presentation, ReplyKey, ReplyKeyBodyRead, TagValue } from './common.ts';
import { annotate, component, z } from '../zod.ts';

/** The most members an unmerge takes out of a class: all of a class of 257 but one. */
export const UNMERGED_MOST = 256;

/** An identity's id, the 16 lowercase hex its tags carry. */
const HEX16 = /^[0-9a-f]{16}$/u;

/** A tag of a Tier 1 or 2 type and an identity's id, [TYPE_<id>]: the grammar packages/masker-wire/src/edge.ts reads a listed identity's in. */
export const TIER12_TAG = new RegExp(`^\\[(${TIER12_TYPES.join('|')})_[0-9a-f]{16}\\]$`, 'u');

/** The same grammar with any type, a later release's among them: what a client holds an identity's tag to (widerForms.ts). */
export const ANY_TAG = /^\[[A-Z]+(?:_[A-Z]+)*_[0-9a-f]{16}\]$/u;

export const identityId = () => annotate(z.string().regex(HEX16), { description: "An identity of the project: the 16 lowercase hex of its tags' id." });
const entityType = () => annotate(z.enum(TIER12_TYPES), { description: 'A type of entity, as a tag carries it.' });
const generationRead = () => annotate(z.number().int().min(0), {
    description: "The project's generation of the classes its caller read, 0 while none is published: another current one is 409 generation_moved, nothing written.",
});

export const IdentityPair = component('IdentityPair', annotate(z.strictObject({
    identity: identityId(),
    other: identityId(),
    generation: generationRead().optional(),
}), { description: 'Two identities of the project, another each: what a veto names.' }));

export const IdentityLink = component('IdentityLink', annotate(z.strictObject({
    identity: identityId(),
    other: identityId(),
    type: annotate(entityType().optional(), {
        description: "The class's type, which whoever links chooses: named across two types, one of the two; none, or its own, within one.",
    }),
    generation: generationRead().optional(),
}), { description: 'Two identities of the project that are one entity: what a manual link names.' }));

export const IdentityUnmerge = component('IdentityUnmerge', annotate(z.strictObject({
    members: annotate(z.array(identityId()).min(1).max(UNMERGED_MOST), { description: 'The members taken out of their class, each once: a part of it, never all.' }),
    generation: generationRead(),
}), { description: 'Members of one class taken out of it, as the generation its caller read holds them: a veto between each of them and each of the rest.' }));

export const IdentityUnmergeRemoval = component('IdentityUnmergeRemoval', annotate(z.strictObject({
    unmerge: annotate(z.number().int().min(1), { description: 'The unmerge, by the generation its answer gave: the one it published, which its vetoes were written at.' }),
    generation: generationRead(),
}), { description: "An unmerge's cut removed: the vetoes it wrote that still stand, as the generation its caller read holds them." }));

export const IdentityClass = component('IdentityClass', annotate(z.looseObject({
    root: annotate(z.string(), { description: 'Its smallest id, which the class is published under.' }),
    type: annotate(z.string(), { description: "Its type: its members', or the one a manual link across two types named." }),
    members: annotate(z.array(z.string()), { description: 'Its identities by id, in order; one alone for an identity in no class.' }),
}), { description: 'A class of identities, one entity.' }));

export const RefusedLink = component('RefusedLink', annotate(z.looseObject({
    identity: z.string(),
    other: z.string(),
    version: annotate(z.number().int(), { description: 'The version of the inputs it was written at.' }),
    reason: annotate(z.enum(['veto', 'size', 'type']), {
        description: 'veto, it would hold a pair a veto keeps apart; size, a class of more than 257; type, two types and neither named.',
    }),
}), { description: 'A manual link that stands in no class, in the order of the inputs: each that met a veto said.' }));

export const IdentityClasses = component('IdentityClasses', annotate(z.looseObject({
    generation: annotate(z.number().int().min(1), { description: 'The generation the operation published, which every request from its commit reads.' }),
    classes: annotate(z.array(IdentityClass), { description: 'The classes of the identities the operation named, an unmerge the whole class it parted.' }),
    refused: annotate(z.array(RefusedLink), { description: 'The manual links among them that stand in no class.' }),
}), { description: 'What an operation on the classes leaves.' }));

/** The consent of a list, inline so that the CLI takes its mode as a bare word, --consent clear: masked, none rendered, unless clear is asked. */
const listConsent = () => annotate(z.strictObject({ mode: z.enum(['masked', 'clear']) }), {
    description: "masked, the list as the core holds it, the default of the API and of the CLI's command run alone or read as JSON or NDJSON; "
        + "clear, each identity's forms rendered by the masker beside its tag, which the project's exit switches can only narrow, a family "
        + "switched off staying its tag (not_output), the CLI's default for a command typed in a shell a person opened (gb shell, gb --admin) "
        + 'and read in text at a terminal, which asks the list masked with --consent masked.',
});

/** How many pairs the judge is unsure of a list's rendering holds: as many as a page of a list, none unless asked. */
const listPairs = () => annotate(z.number().int().min(0).max(LIST_PAIRS_MOST), {
    description: "How many pairs of identities the judge is unsure of the rendering holds, those nearest its threshold first: each a record of the "
        + 'masker\'s alone, the same length whatever it holds, none past them. 0, the default, none; read asked in clear alone.',
});

export const IdentityListRequest = component('IdentityListRequest', annotate(z.strictObject({
    replyKey: ReplyKey,
    consent: listConsent().optional(),
    pairs: listPairs().optional(),
}), {
    description: 'The reply key the list is encrypted for (gbcrep/1), and the masker\'s rendering sealed for, asked in clear (gbreply/1), the consent and '
        + 'the pairs asked: the request proof covers them, the masker reading the reply key from the body that proof signs. 1 KiB at most.',
}));

/** A list's body as the route first reads it: the consent and the pairs held to their grammar, the reply key taken as it came for its own refusal. */
export const IdentityListBodyRead = z.strictObject({ replyKey: ReplyKeyBodyRead.shape.replyKey, consent: listConsent().optional(), pairs: listPairs().optional() });

export const EdgeIdentityListRequest = component('EdgeIdentityListRequest', annotate(z.strictObject({
    consent: listConsent().optional(),
    pairs: listPairs().optional(),
}), { description: "The edge's list body, in clear on TLS: the consent, none masked, and the pairs asked." }));

const count = (description: string) => annotate(z.number().int().min(0), { description });

/** An identity's members as the core holds them, the sealed list's and the edge's, each list's own. */
const listedMembers = () => ({
    identity: identityId(),
    type: entityType(),
    tag: annotate(z.string().regex(TIER12_TAG), { description: 'Its tag, [TYPE_<id>], which its passages write where it stands and its forms stand beside.' }),
    root: annotate(z.string().regex(HEX16), { description: "Its class's root at the list's generation: its smallest id, its own where it is in no class." }),
    members: annotate(z.array(z.string().regex(HEX16)), { description: 'Its class at the generation, every identity of it by id in order, its own among them; it alone where it is in no class.' }),
    documents: count('How many documents present name it.'),
    passages: count('How many of their passages hold it.'),
    writings: count('How many writings -- the pages it was masked on, each a dictionary of its forms -- name it.'),
    forms: count("How many of its writings' forms the rendering holds of it beside its tag, the first of them by the writings' order: as many as "
        + 'it has writings up to the page\'s limit within the bound of the masker\'s call, fewer past it, asked in clear; 0 asked masked.'),
});

export const ListedIdentity = component('ListedIdentity', annotate(z.looseObject(listedMembers()), {
    description: "An identity of the project, as the core holds it: its type, its class, its counts, and how many forms its rendering holds.",
}));

export const EdgeListedIdentity = component('EdgeListedIdentity', annotate(z.looseObject({
    ...listedMembers(),
    values: annotate(z.array(TagValue), {
        description: "Rendered in clear: a form slot each beside its tag, as many as its forms, each a form its writings hold, those the most of them "
            + 'hold first, or why it stays a tag: not_held past its distinct forms, not_output where its family stays in, too_long past its cap.',
    }).optional(),
}), { description: "An identity of the project at the edge, as the core holds it, and rendered in clear in the masker's TLS its forms beside its tag." }));

/** A page's members, the sealed list's and the edge's: its generation, its identities of `identity`, its next page's cursor, its presentation. */
const pageMembers = (identity: z.ZodType) => ({
    generation: annotate(z.number().int().min(0), { description: "The project's current generation of the classes, which the list's classes are read at; 0 while none is published." }),
    data: annotate(z.array(identity), { description: "The page's identities by id, from the cursor's on." }),
    nextCursor: annotate(z.string().regex(HEX16).nullable(), { description: "The next page's cursor, an identity's id, none past the last identity." }),
    pairs: count("How many records of pairs the judge is unsure of the rendering holds: the pairs asked, in clear, where the project's last "
        + 'generation keeps its identity step\'s judgments and they fit what the page leaves of the call\'s bound; 0 otherwise, none read, and then '
        + 'neither unsure nor unsureOf: pairs not read are no total of none.'),
    presentation: Presentation,
});

export const IdentityList = component('IdentityList', annotate(z.looseObject(pageMembers(ListedIdentity)), {
    description: "A page of the project's identities for its administrator, masked: the core holds each member, no name among them.",
}));

const score = (description: string) => annotate(z.number().min(0).max(1), { description });

export const UnsurePair = component('UnsurePair', annotate(z.looseObject({
    identity: identityId(),
    other: identityId(),
    score: score("The pair's score, the judge's, within a step of its calibration's grid of its threshold."),
    threshold: score("The judge's threshold, past which a score links a pair."),
    values: annotate(z.array(TagValue).min(2).max(2), {
        description: "Beside identity's tag, then beside other's, [TYPE_<id>], its first form, as its first writing holds it, or why it stays a tag: "
            + 'not_output where its family stays in, not_held where no writing read holds it, too_long past its family\'s cap.',
    }),
}), {
    description: "A pair of identities the judge is unsure of, identity's id the smaller, as a client takes one from a sealed list's rendering: a "
        + 'link of the two (linkIdentities) confirms it, a veto (vetoIdentities) discards it.',
}));

export const EdgeIdentityList = component('EdgeIdentityList', annotate(z.looseObject({
    ...pageMembers(EdgeListedIdentity),
    unsure: annotate(z.array(UnsurePair), {
        description: 'Where the page\'s pairs is past 0, the pairs read: those of identities the judge is unsure of, nearest its threshold first, then '
            + 'by their ids, as many as the page\'s pairs at most; none where it is 0, none asked or none read.',
    }).optional(),
    unsureOf: annotate(z.number().int().min(0), {
        description: 'Where the page\'s pairs is past 0, how many pairs the judge is unsure of in all, past any an administrator linked or vetoed, those '
            + 'beyond the pairs asked among them, 0 for none; none where it is 0, none asked or none read.',
    }).optional(),
}), { description: "A page of the project's identities for its administrator at the edge: masked as the core holds it, rendered in clear beside it." }));
