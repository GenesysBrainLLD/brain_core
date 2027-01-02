// A project's declared types: what its administrators declare, a type's next version only compatibly, a version's state, who fills a type, and the
// catalog's list, which every reader of the project reads. An agent writes records of a declared version by its type's id and version, the selector
// of a typed write (docs/architecture/formats/client.md); a closed version takes none, and a type left to typed writes alone none of a text.

import type { Operation } from '../model.ts';
import { param } from '../parameters.ts';
import { TypeDeclaration, TypePage, TypeStateChange, TypeVersion } from '../schemas/types.ts';
import { REQUEST_PROOF_CODES, boundaryProblem, json, problems } from './shared.ts';

/** What every administration route answers besides its own. */
const ADMINISTERED = [
    ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'not_a_member', 'operation_not_permitted', 'project_not_found', 'unavailable',
] as const;

const types = {
    tags: ['types'],
    'x-gb-plane': 'core',
    'x-gb-unit': 'types',
    'x-gb-stability': 'stable',
    'x-gb-sealed': false,
    'x-gb-proof': 'request',
} as const;

/**
 * The most bytes a declaration's body holds, 256 KiB: a transport's choice, which a contract within its own bounds may pass -- 64 fields of a
 * 500-character description and default, JSON writing a character as six, write some 420,000 --, refused 413 body_too_large, never raised to fit.
 */
export const TYPE_DECLARATION_MOST_BYTES = 256 * 1024;

/** Who declares a type and sets a version's state or who fills a type: the two operations' words. */
const DECLARERS = "Its owner or an administrator alone, with the administrator's session and its request proof: a member of a Space who administers "
    + 'nothing is 403 operation_not_permitted, another person 403 not_a_member; a key never.';

export const declareType: Operation = {
    ...types,
    method: 'post',
    path: '/v1/projects/{projectId}/types',
    operationId: 'declareType',
    security: [{ session: [] }],
    summary: "Declares a type of the project's catalog, its owner or an administrator alone: a new type by its name, or the next version of a type by "
        + 'its id, which agents write records of by its id and version.',
    description: `${DECLARERS} A version is compatible or it is a new type: the newest version's contract with optional fields added, each with `
        + 'its default, and nothing else changed, else 409 incompatible_version; a type a write created is adopted by its next version, its common '
        + "order given then; a later version keeps the common order. A type of the base vocabulary, or one stored under a base type's name, takes no declared "
        + "version, 409 type_not_declarable; a new name a type holds, or a base type's whether or not the catalog holds it yet, 409 type_name_taken. "
        + "The contract is held to the catalog's rule before any statement, 400 invalid_request. "
        + "The caller read first, with the type it names; then the masker reads the type's names and texts, and a type that names a person or "
        + 'holds a value is 422 type_holds_data, an issue for each of the words read so, by its text\'s path, where in it they stand and as what '
        + "they were read, never the words; then one statement writes the version, open, behind the caller's "
        + 'own lock, with its audit line, where the type stands as the first statement read it, else 409 type_moved. Asked again with the newest '
        + "version's own declaration, 200 and that version: no new version. typedWritesOnly says whether typed writes alone fill the type, for every version "
        + 'of it. Given, it holds whatever stood before, with a new version or by a declaration asked again, and each change of it has a line of its own in the '
        + 'audit log; left out, the one that stands is kept. So a program that declares its type at each start, and gives it each time, undoes what an '
        + "administrator chose meanwhile, and one that leaves it out does not. Its body is 256 KiB at the most, a transport's choice a contract within "
        + 'its own bounds may pass, 413 body_too_large, which every client refuses before it sends it.',
    parameters: [param('ProjectId'), param('RequestProof')],
    requestBody: { required: true, content: json(TypeDeclaration) },
    responses: {
        '201': { description: 'The version declared.', content: json(TypeVersion) },
        '200': { description: 'The newest version is this declaration already: no new version, and the typedWritesOnly that it gives, where it gives one, is the type\'s.', content: json(TypeVersion) },
        ...problems('400', '401', '403', '404', '409', '413', '422', '503'),
        ...boundaryProblem(),
    },
    'x-gb-credential': 'bound-session',
    'x-gb-idempotency': 'none',
    'x-gb-body-most': TYPE_DECLARATION_MOST_BYTES,
    'x-gb-cli': 'gb types declare',
    'x-gb-mcp': false,
    'x-gb-round-trips': "2 statements, 4 round trips, 1 call from the core to the masker: the caller's session read with its administrator's facts, the type "
        + "it names and what the masker's call carries; the type's texts masked; the version written behind the caller's own lock. Asked again, the first "
        + "statement and the masker's call alone, and with typedWritesOnly closeType's 2 in a transaction more. A caller refused, 1 statement and 2 round trips",
    'x-gb-next-step': 'Agents write records of the version by its typeId and version (ingestMemory); its next version is declared by the same typeId, '
        + 'compatibly, and closeType closes a version or opens it again, and changes whether typed writes alone fill the type.',
    'x-gb-errors': [
        'invalid_request', ...ADMINISTERED, 'admin_session_required', 'type_not_found', 'type_name_taken', 'type_not_declarable', 'incompatible_version',
        'type_moved', 'type_holds_data', 'masker_unavailable', 'deadline_exceeded', 'content_too_long',
    ],
    'x-gb-session-use': 'admin',
};

export const closeType: Operation = {
    ...types,
    method: 'post',
    path: '/v1/projects/{projectId}/types/{typeId}/state',
    operationId: 'closeType',
    security: [{ session: [] }],
    summary: "Sets the state of a version of a type, or who fills the type, its owner or an administrator alone: a version closed takes no new record, and open "
        + 'takes them again; a type left to typed writes alone takes none from a text.',
    description: `${DECLARERS} One statement, behind the caller's own lock, their session and grant read again, sets the version's state and writes `
        + 'its line of the audit log; a version in that state already is answered as it stands. A closed version refuses a typed write before the '
        + "masker, 409 type_closed, and the ingest's extraction writes none of its records; a write admitted before it closed, asked again, is "
        + 'answered by its job. Its records stand. typedWritesOnly, alone or beside a version and its state, sets whether typed writes alone fill the type, for '
        + 'every version of it and with no new one, with an audit line of its own where it changes: true, no text gives a record of the type once this has '
        + 'answered, one being read then among them, and typed writes go on as they were; false, texts fill it too. What was read before stays as it is, until its '
        + "document is written again or deleted. It is an administrator's choice for a type they declared: of a type a write created, which takes it as it is "
        + "adopted by its next version (declareType), 409 type_not_declared; of the base vocabulary's, 409 type_not_declarable. A type or a version the catalog "
        + 'does not hold, 404 type_not_found.',
    parameters: [param('ProjectId'), param('TypeId'), param('RequestProof')],
    requestBody: { required: true, content: json(TypeStateChange) },
    responses: {
        '200': { description: 'The version, in its state: the one named, or the newest where none is.', content: json(TypeVersion) },
        ...problems('400', '401', '403', '404', '409', '503'),
        ...boundaryProblem(),
    },
    'x-gb-credential': 'bound-session',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb types state',
    'x-gb-mcp': false,
    'x-gb-round-trips': "1 statement, 2 round trips: the caller read, then read again behind their lock, the state set with its audit line; with typedWritesOnly, "
        + "2 statements in a transaction: the caller read so with the type's lock taken, then the type's versions written with their audit lines",
    'x-gb-next-step': 'A closed version takes no record: agents write under an open one (listTypes); to open it again and to give a type back to texts are two '
        + 'things, closeType with its version and the state open for the one, and with typedWritesOnly false for the other.',
    'x-gb-errors': ['invalid_request', ...ADMINISTERED, 'admin_session_required', 'type_not_found', 'type_not_declared', 'type_not_declarable'],
    'x-gb-session-use': 'admin',
};

export const listTypes: Operation = {
    ...types,
    method: 'get',
    path: '/v1/projects/{projectId}/types',
    operationId: 'listTypes',
    security: [{ session: [] }, { apiKey: [] }],
    summary: "The project's catalog, a page of its types' versions by their type's id and their number, an order no rename moves: each with its id, "
        + 'its origin, its state, who wrote it -- by its class, never a subject -- and its contract; and typedWritesOnly where typed writes alone fill its type.',
    description: "A person's data session or an API key that may search, with its request proof. One statement reads the credential, the project, the "
        + "Spaces a search admits for it and the page: the catalog is the project's, read by whoever the search's gate admits to one Space of it at "
        + 'least, else 403 not_a_member; a project absent or deleted 404 project_not_found. No masker: a type holds no name and no value. A typed '
        + "write names a version by its typeId and version; a closed version takes none.",
    parameters: [param('ProjectId'), param('RequestProof'), param('Limit'), param('Cursor')],
    responses: {
        '200': { description: 'A page of the catalog.', content: json(TypePage) },
        ...problems('400', '401', '403', '404', '429', '503'),
        ...boundaryProblem(),
    },
    'x-gb-credential': 'bound',
    'x-gb-idempotency': 'none',
    'x-gb-cli': 'gb types list',
    'x-gb-mcp': 'genesysbrain_types',
    'x-gb-round-trips': '1 statement, 2 round trips',
    'x-gb-next-step': "Read on by nextCursor; write records of an open version by its typeId and version (ingestMemory), and declare a type, the "
        + "project's owner or an administrator, with declareType.",
    'x-gb-errors': ['invalid_request', ...REQUEST_PROOF_CODES, 'unbound_credential_edge_only', 'unauthorized', 'data_session_required', 'not_a_member',
        'project_not_found', 'rate_limited', 'unavailable'],
    'x-gb-session-use': 'data',
};
