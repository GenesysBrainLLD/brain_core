// The feed: what changed in the reader's Spaces since its cursor, pulled, the current state of what changed and not every change. No
// call to the masker or a model.

import type { Operation } from '../model.ts';
import { param } from '../parameters.ts';
import { ChangePage, ChangesAsked, FEED_PROMISE } from '../schemas/changes.ts';
import { REQUEST_PROOF_CODES, boundaryProblem, json, noStore, problems } from './shared.ts';

export const readChanges: Operation = {
    method: 'post',
    path: '/v1/projects/{projectId}/changes',
    operationId: 'readChanges',
    tags: ['changes'],
    summary: `What changed in the reader's Spaces since its cursor: ${FEED_PROMISE}.`,
    description: 'A safe POST without an Idempotency-Key, the request proof covering its body. Each document that changed past the cursor in the '
        + "Spaces followed, which its reader may read, as it stands: a new version, a later stage, an erasure's rewrite, its deletion -- its "
        + "tombstone kept 30 days --, by its ids, counts, writer's class and day, never a value or a name; narrowed by the types its records ever "
        + "held, by writer and by source. Many changes between two polls are one item. A Space's or a project's deletion leaves none: a "
        + 'follower naming it is refused. The cursor is sealed; a page reaches the head when nothing more is past it, and a poll at the head '
        + 'before nextPollMs, the very poll that sealed its cursor -- the same credential, project, Spaces and filters --, is answered from the '
        + 'cursor alone. A key reads with its operation search, in its two cones. '
        + 'A follower that must see every value records it itself, as a record of its own.',
    security: [{ session: [] }, { apiKey: [] }],
    parameters: [param('ProjectId'), param('RequestProof'), param('EndUser')],
    requestBody: { required: true, content: json(ChangesAsked) },
    responses: {
        '200': { description: 'A page of the changes past the cursor, and the cursor of the next poll.', headers: noStore(), content: json(ChangePage) },
        ...problems('400', '401', '403', '404', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-plane': 'core',
    'x-gb-unit': 'feed',
    'x-gb-stability': 'preview',
    'x-gb-credential': 'bound',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
    'x-gb-idempotency': 'none',
    'x-gb-safe': true,
    'x-gb-cli': 'gb changes',
    'x-gb-mcp': 'genesysbrain_changes',
    'x-gb-round-trips': "2 statements and 4 round trips: the credential, its project, the Spaces it reads and the identity classes' generation; "
        + 'the window of changes past the cursor. A poll at the head before nextPollMs, the very poll that sealed its cursor: none. No call to the '
        + 'masker or a model.',
    'x-gb-next-step': 'Pass its cursor to the next poll after nextPollMs, and read a document it names with search: the feed says what changed, never what it holds.',
    'x-gb-errors': [
        'invalid_request', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'not_a_member', 'operation_not_permitted', 'project_not_found',
        'project_not_active', 'space_not_found', 'end_user_not_found', 'data_session_required', 'rate_limited', 'unavailable',
    ],
    'x-gb-session-use': 'data',
};
