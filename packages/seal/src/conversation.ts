// A conversation's members of an envelope's header (docs/architecture/formats/client.md, "A conversation's members"), one copy for the reader of the
// header (gbenv.ts) and for both sealers: on a turn, its conversation, the conversation's Space, its own id and what it wants, and, where
// its asker publishes a fact of hers kept private, that fact's id, and where its speaker's zone is given, that zone; on a history, the
// conversation and its Space, and the page it reads, its size and its cursor where said; each in its form. A module of its own, of no
// runtime's API, so that a client's sealer reads it.

import { CLIENT_MEMORY_ID, PAGE_MOST, QUESTION_WANTS, RESERVED_MEMORY_ID, isHistoryCursor, isZone } from '../../masker-wire/src/index.ts';
import { MINTED_CONVERSATION_ID, MINTED_SPACE_ID } from './formats.ts';

export type ConversationMember = 'conv' | 'csp' | 'msg' | 'want' | 'pub' | 'zone' | 'lim' | 'cur';

/** Every conversation's member, in the header's one order. */
export const CONVERSATION_MEMBERS: readonly ConversationMember[] = Object.freeze(['conv', 'csp', 'msg', 'want', 'pub', 'zone', 'lim', 'cur']);

/** The members each conversation's operation names, all of them; any other operation names none. */
export const CONVERSATION_HEADERS: Readonly<Record<'chat' | 'history', readonly ConversationMember[]>> = Object.freeze({
    chat: Object.freeze(['conv', 'csp', 'msg', 'want'] as const), history: Object.freeze(['conv', 'csp'] as const),
});

/**
 * The members an operation may name beside them: a turn's asker's gesture, the one private fact of hers it publishes, and its speaker's zone,
 * which the facts it remembers are written with; a history's page, its size and the cursor of the page before it, which a sealed route reads
 * in its header, declaring no query.
 */
export const CONVERSATION_OPTIONS: Readonly<Record<'chat' | 'history', readonly ConversationMember[]>> = Object.freeze({
    chat: Object.freeze(['pub', 'zone'] as const), history: Object.freeze(['lim', 'cur'] as const),
});

/**
 * Whether a conversation's member is of its form: an id the core minted, a Space's id, a client's memory id, a search's want, a fact's id
 * of the reserved form, a zone (packages/masker-wire, isZone), a page's size from 1 to PAGE_MOST, a history's cursor as its page wrote it.
 */
export function conversationMemberHolds(member: ConversationMember, value: unknown): boolean {
    if (member === 'zone') return isZone(value);
    if (member === 'lim') return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= PAGE_MOST;
    if (typeof value !== 'string') return false;
    switch (member) {
        case 'conv': return MINTED_CONVERSATION_ID.test(value);
        case 'csp': return MINTED_SPACE_ID.test(value);
        case 'msg': return CLIENT_MEMORY_ID.test(value);
        case 'want': return (QUESTION_WANTS as readonly string[]).includes(value);
        case 'pub': return RESERVED_MEMORY_ID.test(value);
        case 'cur': return isHistoryCursor(value);
    }
}
