// The faults of the journey, by each step's name: for each condition of each of its checks, the wrong answer of the installation that turns
// it red, or some, each of which the journey's lessons of the faults run alone. Run as a script it prints them, a line a fault: its step, its
// check, its condition, the answer made wrong, how, what falls with it and why, and the harm it stands for.

import { invokedAsScript } from '../../script.ts';
import { JOURNEY } from '../journey.ts';
import { faultsIn, type Fault, type Table } from './fault.ts';
import { AGENTS_FAULTS } from './faults/agents.ts';
import { ANSWERS_FAULTS } from './faults/answers.ts';
import { CLEAR_FAULTS } from './faults/clear.ts';
import { DELETIONS_FAULTS } from './faults/deletions.ts';
import { DOCUMENTS_FAULTS } from './faults/documents.ts';
import { ENTRANCE_FAULTS } from './faults/entrance.ts';
import { ERASURES_FAULTS } from './faults/erasures.ts';
import { IDENTITIES_FAULTS } from './faults/identities.ts';
import { PROJECT_FAULTS } from './faults/project.ts';
import { REFUSALS_FAULTS } from './faults/refusals.ts';
import { SESSIONS_FAULTS } from './faults/sessions.ts';

export const TABLE: Table = {
    ...ENTRANCE_FAULTS, ...PROJECT_FAULTS, ...DOCUMENTS_FAULTS, ...ANSWERS_FAULTS, ...CLEAR_FAULTS, ...AGENTS_FAULTS, ...IDENTITIES_FAULTS, ...REFUSALS_FAULTS, ...DELETIONS_FAULTS, ...ERASURES_FAULTS, ...SESSIONS_FAULTS,
};

/** A line of the table as it is printed, its columns apart by tabs. */
const lineOf = (step: string, check: string, condition: string, { call, also = [], because = '', harm = '', ...wrong }: Fault & { readonly because?: string }): string =>
    [step, check, condition, [call].flat().join('; '), JSON.stringify(wrong), also.join('; '), because, harm].join('\t');

if (invokedAsScript(import.meta.filename)) {
    const lines = JOURNEY.flatMap(({ name }) => Object.entries(TABLE[name] ?? {}).flatMap(([check, by]) => Object.entries(by).flatMap(([condition, broken]) => faultsIn(broken).map((fault) => lineOf(name, check, condition, fault)))));
    process.stdout.write(`${['step\tcheck\tcondition\tanswer\twrong\talso red\tbecause\tharm', ...lines].join('\n')}\n`);
}
