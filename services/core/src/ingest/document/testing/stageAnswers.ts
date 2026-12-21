// What a suite's provider double answers a version's later stages (packages/model-client/src/testing/transport.ts, providerDouble), so that
// a write the worker takes runs its three stages to their end: a brief, a schema step that uses the base vocabulary's event, and one record
// of it on the version's first passage -- each held to the schema its caller asks for (brief.ts, schemaStep.ts, records.ts), invented, and
// naming no one, so that the masker's double hands every text back as it was sent (services/core/src/repositories/testing/maskedJob.ts,
// derivedMaskAsSent). The suites of the worker, the routes and the queue run a write's version on them; the lessons of each stage's
// generation are its own suites', on doubles of their own (doubles.ts).

import { BRIEF_CALLER } from '../brief.ts';
import { RECORDS_CALLER } from '../records.ts';
import { SCHEMA_CALLER } from '../schemaStep.ts';

/** The brief a stage 2 is answered: a card of the document, no party, no period. */
export const STAGE_BRIEF = Object.freeze({
    title: 'A meeting', kind: 'notes', summary: 'The notes of a meeting.', parties: [], defined_terms: [], sections: [], period: null, attribution: [],
});

/** The schema step a stage 3 is answered: the base vocabulary's event, and no type created. */
export const STAGE_SCHEMA = Object.freeze({ use: ['event'], create: [] });

/** The record a stage 3 is answered of its section: one event, on the version's first passage. */
export const STAGE_RECORD = Object.freeze({
    type: 'event', fields: { name: 'the meeting', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null }, participants: [],
    statement: 'A meeting took place.', evidence: '', passage: 1, event: { from: null, to: null, label: null }, attribution: [],
});

/** The answer of a call of a version's later stages, by its caller; undefined for any other caller, which the suite answers itself. */
export function stageAnswer(caller: string): { readonly text: string } | undefined {
    if (caller.startsWith(BRIEF_CALLER)) return { text: JSON.stringify(STAGE_BRIEF) };
    if (caller.startsWith(SCHEMA_CALLER)) return { text: JSON.stringify(STAGE_SCHEMA) };
    if (caller.startsWith(RECORDS_CALLER)) return { text: JSON.stringify({ records: [STAGE_RECORD], passages: [] }) };
    return undefined;
}
