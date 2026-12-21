// The feed's body and its page (readChanges): what a follower asks -- its Spaces, the types and the writers it narrows to, its cursor -- and
// the changes it is told, ids, counts, closed words and a day or an instant, never a value or a name.

import { DOCUMENT_ID, PAGE_CURSOR_MOST, SEARCH_MOST_SPACES, SOURCES, WRITER, WRITERS_MOST } from '../../../masker-wire/src/index.ts';
import { MINTED_SPACE_ID } from '../../../seal/src/formats.ts';
import { z, annotate, component } from '../zod.ts';
import { TYPE_ID } from './common.ts';

/** What a document's change was: a new version, a later stage, an erasure's rewrite, its deletion (core.document_changes; services/core/src/http/feedRoute.test.ts holds the two equal). */
export const FEED_CHANGES = ['version', 'stage', 'erased', 'deleted'] as const;

/** The types a follower narrows to at most: as many as the writers it may name. */
export const FEED_TYPES_MOST = WRITERS_MOST;

/** The changes a page holds at most. */
export const FEED_PAGE_MOST = 100;

/**
 * What the feed promises, which every client says of it. A front can move with no document changing, on the day its records rows name in
 * `next_change`: no change tells it, as none tells a new generation.
 */
export const FEED_PROMISE = "the current state of what changed, not every change; a front that moves with no change, on the day a records row's next_change names, is read again then";

export const ChangesAsked = component('ChangesAsked', annotate(z.strictObject({
    spaces: annotate(z.array(z.string().regex(MINTED_SPACE_ID)).min(1).max(SEARCH_MOST_SPACES), {
        uniqueItems: true, description: 'The Spaces followed, each once: what changed in each the reader reads there.',
    }),
    typeIds: annotate(z.array(z.string().regex(TYPE_ID)).min(1).max(FEED_TYPES_MOST), {
        uniqueItems: true, description: "Types of the project's catalog by their ids, each once: a document whose records ever held one of them, its deletion among it.",
    }).optional(),
    writers: annotate(z.array(z.string().regex(WRITER)).min(1).max(WRITERS_MOST), {
        uniqueItems: true, description: "The writers followed, each once: 'mine', the reader's own rows, or an app by its id, its own namespace's.",
    }).optional(),
    source: annotate(z.enum(SOURCES), { description: "What the documents are: 'document', a text uploaded, or 'said', a statement." }).optional(),
    cursor: annotate(z.string().max(PAGE_CURSOR_MOST), { description: "The page's cursor the last poll answered, opaque; none from the start." }).optional(),
}), {
    description: 'What a follower asks: 1 to 50 Spaces, up to 20 types and up to 20 writers, its source, and the cursor of its last poll. '
        + 'Validated before any statement: a malformed id is refused, an unknown one matches nothing.',
}));

export const Change = component('Change', annotate(z.strictObject({
    documentId: z.string().regex(DOCUMENT_ID),
    spaceId: z.string().regex(MINTED_SPACE_ID),
    version: annotate(z.number().int().min(1), { description: 'The version a reader sees now.' }),
    stage: annotate(z.number().int().min(1).max(3), { description: 'How far it has committed: 1 its passages, 2 its brief, 3 its records.' }),
    change: annotate(z.enum(FEED_CHANGES), { description: 'Its last change: a new version, a later stage, an erasure\'s rewrite, or its deletion.' }),
    changes: annotate(z.number().int().min(1), { description: 'How many changes it folded: with documentId, the id of the event, the same for one state told twice.' }),
    writer: annotate(z.string(), { description: "Who wrote it, by class: an agent's app by its id, 'person', 'person_agent', or 'host_' and six hex digits of the host that wrote for its person." }),
    source: z.enum(SOURCES),
    written: annotate(z.string(), { description: "Its version's receipt: the instant on the reader's own rows, ISO 8601 in UTC; the day on another's." }),
    typeIds: annotate(z.array(z.string().regex(TYPE_ID)), { description: "The types of its records now, a deleted document's those it held, and the types of the memory it replaces where replaces names it." }),
    replaces: annotate(z.string().regex(DOCUMENT_ID).nullable(), { description: 'The memory its version replaces, named to a reader who reads it in the Spaces followed; else none.' }),
}), { description: `A document that changed: ${FEED_PROMISE}. Ids, counts and closed words, never a value or a name.` }));

export const ChangePage = component('ChangePage', annotate(z.strictObject({
    items: annotate(z.array(Change).max(FEED_PAGE_MOST), { description: 'The documents that changed past the cursor, in the order their changes committed, a document once.' }),
    cursor: annotate(z.string().max(PAGE_CURSOR_MOST), { description: 'The cursor of the next poll, opaque and sealed.' }),
    nextPollMs: annotate(z.number().int().min(0), { description: 'When to poll again: 0 while there is more past the cursor, else after the head\'s pause.' }),
    truncated: annotate(z.boolean(), { description: 'The cursor could not be read on: another reader\'s, a Space added or read wider, or too old for the deletions kept. The page is read from the start.' }),
    narrowed: annotate(z.boolean(), { description: 'The request follows fewer Spaces than the cursor, or one read narrower: read on.' }),
    reread: annotate(z.boolean(), { description: "The project's identity classes moved since the cursor: what a reader keeps that rests on identities is read again." }),
    fromStart: annotate(z.boolean(), { description: 'The page is read from the start: no cursor, or one truncated.' }),
}), { description: `A poll's page: ${FEED_PROMISE}. A follower that must see every value records it itself, as a record of its own.` }));
