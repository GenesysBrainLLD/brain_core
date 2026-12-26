// What a suite's provider double answers a version's later stages (packages/model-client/src/testing/transport.ts, providerDouble), so that
// a write the worker takes runs its three stages to their end: a brief, a schema step that uses the base vocabulary's event, and one record
// of it on the version's first passage -- each held to the schema its caller asks for (brief.ts, schemaStep.ts, records.ts), invented, and
// naming no one, so that the masker's double hands every text back as it was sent (services/core/src/repositories/testing/maskedJob.ts,
// derivedMaskAsSent). The suites of the worker, the routes and the queue run a write's version on them; the lessons of each stage's
// generation are its own suites', on doubles of their own (doubles.ts).

import { BRIEF_CALLER } from '../brief.ts';
import { RECORDS_CALLER } from '../records.ts';
import { SCHEMA_CALLER } from '../schemaStep.ts';
import { STAGE_BRIEF, STAGE_RECORD, STAGE_SCHEMA } from './stageRows.ts';

export { STAGE_BRIEF, STAGE_RECORD, STAGE_SCHEMA } from './stageRows.ts';

/** The answer of a call of a version's later stages, by its caller; undefined for any other caller, which the suite answers itself. */
export function stageAnswer(caller: string): { readonly text: string } | undefined {
    if (caller.startsWith(BRIEF_CALLER)) return { text: JSON.stringify(STAGE_BRIEF) };
    if (caller.startsWith(SCHEMA_CALLER)) return { text: JSON.stringify(STAGE_SCHEMA) };
    if (caller.startsWith(RECORDS_CALLER)) return { text: JSON.stringify({ records: [STAGE_RECORD], passages: [] }) };
    return undefined;
}
