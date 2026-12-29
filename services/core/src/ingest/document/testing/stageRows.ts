// What the doubles' model writes of a document whose stages run, each with every member its strict schema asks for: its brief, the types it
// uses and a record, invented, and naming no one, so that the masker's double hands every text back as it was sent
// (services/core/src/repositories/testing/maskedJob.ts, derivedMaskAsSent).
// Alone in their module, beside the answers that hold them by their caller (stageAnswers.ts): a double that runs where the repository is not
// takes them with nothing of the product's beside them.

/** The brief a stage 2 is answered: a card of the document, no party, no period, no day of its own. */
export const STAGE_BRIEF = Object.freeze({
    title: 'A meeting', kind: 'notes', summary: 'The notes of a meeting.', parties: [], defined_terms: [], sections: [], period: null, issued: null, attribution: [],
});

/** The schema step a stage 3 is answered: the base vocabulary's event, and no type created. */
export const STAGE_SCHEMA = Object.freeze({ use: ['event'], create: [] });

/** The record a stage 3 is answered of its section: one event as it stands, on the version's first passage. */
export const STAGE_RECORD = Object.freeze({
    type: 'event', fields: { name: 'the meeting', date: '2024-03-01', end_date: null, location: null, participants: null, outcome: null }, participants: [],
    statement: 'A meeting took place.', evidence: '', passage: 1, event: { from: null, to: null, label: null }, mark: { asserts: 'states', fields: null }, attribution: [],
});
