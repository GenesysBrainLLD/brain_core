// Invented sequences of documents, each a small project that holds one kind of identity the bench must see: homonyms, a chain across
// documents, partial names, titles, a name's order on its page, a surname whose passage names a third person of it, and one name in two
// writings; and one a person's erasure runs across while a step is in flight.
// Each page is written as parts -- plain text, and a name with the entity it is -- so the truth's offsets are the text's own. The
// masker's model double reads every name of the sequence and nothing else, so what the product does with identity is all that varies.
// Every name here is invented.

import type { DoubleName } from '../../services/masker/src/ner/testing/nerDouble.ts';
import type { Project } from './corpus.ts';
import type { Kind, Mention } from './score.ts';

type Part = string | { readonly name: string; readonly entity: string; readonly kind: Kind };
type Written = { readonly id: string; readonly pages: ReadonlyArray<readonly Part[]> };

export type Sequence = {
    readonly kind: string;
    readonly documents: readonly Written[];
    readonly questions: ReadonlyArray<{ readonly id: string; readonly parts: readonly Part[] }>;
    readonly names: readonly DoubleName[];
};

const person = (name: string, entity: string): Part => ({ name, entity, kind: 'PERSON' });
const org = (name: string, entity: string): Part => ({ name, entity, kind: 'ORGANIZATION' });
const place = (name: string, entity: string): Part => ({ name, entity, kind: 'LOCATION' });
const reads = (category: DoubleName['category'], ...surfaces: string[]): DoubleName[] => surfaces.map((surface) => ({ surface, category }));

export const SEQUENCES: readonly Sequence[] = [
    {
        kind: 'homonyms',
        documents: [
            { id: 'homonyms-d1', pages: [[person('Dana Whitfield', 'dana'), ' and ', person('Arlo Whitfield', 'arlo'), ' signed the lease. ', person('Dana', 'dana'),
                ' paid the deposit and ', person('Arlo', 'arlo'), ' kept the keys. ', person('Maren Holt', 'auditor'), ' audited the accounts, and ',
                person('Holt', 'auditor'), ' found no error.']] },
            { id: 'homonyms-d2', pages: [[person('Maren Holt', 'tenant'), ', the tenant of flat four, wrote to the landlord. ', person('Holt', 'tenant'),
                ' asked for the boiler to be repaired.']] },
        ],
        questions: [{ id: 'homonyms-q1', parts: ['Who audited the accounts with ', person('Maren Holt', 'auditor'), '?'] }],
        names: reads('person', 'Dana Whitfield', 'Arlo Whitfield', 'Dana', 'Arlo', 'Maren Holt', 'Holt'),
    },
    {
        kind: 'chains',
        documents: [
            { id: 'chains-d1', pages: [[person('Dana Whitfield', 'dana'), ' joined ', org('Brightmoor Tiles Ltd', 'tiles'), ' in ', place('Ostervale', 'town'), '.']] },
            { id: 'chains-d2', pages: [
                ['At ', org('Brightmoor Tiles Ltd', 'tiles'), ', ', person('Dana Whitfield', 'dana'), ' ran the depot.'],
                ['In ', place('Ostervale', 'town'), ', ', person('Dana Whitfield', 'dana'), ' closed the depot in the spring.'],
            ] },
            { id: 'chains-d3', pages: [['The register lists ', person('Whitfield, Dana', 'dana'), ' as the manager of the depot.']] },
        ],
        questions: [
            { id: 'chains-q1', parts: ['What did ', person('Dana Whitfield', 'dana'), ' decide about the depot?'] },
            { id: 'chains-q2', parts: ['Where did ', org('Brightmoor Tiles Ltd', 'tiles'), ' keep its depot?'] },
        ],
        names: [...reads('person', 'Dana Whitfield'), ...reads('organization', 'Whitfield, Dana', 'Brightmoor Tiles Ltd'), ...reads('city', 'Ostervale')],
    },
    {
        kind: 'partial names',
        documents: [
            { id: 'partial-d1', pages: [[person('Dana Whitfield', 'dana'), ' opened the review of the harbour budget. ', person('Whitfield', 'dana'),
                ' said the figures were final. Later ', person('Dana', 'dana'), ' asked for the minutes.']] },
            { id: 'partial-d2', pages: [['The minutes record that ', person('Dana Whitfield', 'dana'), ' approved the budget, and ', person('Whitfield', 'dana'),
                ' signed them.']] },
        ],
        questions: [
            { id: 'partial-q1', parts: ['When did ', person('Dana Whitfield', 'dana'), ' open the review?'] },
            { id: 'partial-q2', parts: ['What did ', person('Whitfield', 'dana'), ' say about the figures?'] },
        ],
        names: reads('person', 'Dana Whitfield', 'Whitfield', 'Dana'),
    },
    {
        kind: 'titles',
        documents: [
            { id: 'titles-d1', pages: [['Dr ', person('Dana Whitfield', 'dana'), ' chaired the board of the clinic in ', place('Ostervale', 'town'), '. ',
                'Dr ', person('Whitfield', 'dana'), ' thanked the members for their time.']] },
            { id: 'titles-d2', pages: [[person('Dana Whitfield', 'dana'), ' wrote to the board in the autumn.']] },
        ],
        questions: [{ id: 'titles-q1', parts: ['What did ', person('Dana Whitfield', 'dana'), ' write to the board?'] }],
        names: [...reads('person', 'Dana Whitfield', 'Whitfield'), ...reads('city', 'Ostervale')],
    },
    {
        kind: 'order',
        documents: [
            { id: 'order-d1', pages: [[person('Whitfield', 'dana'), ' opened the hearing at noon. The panel then heard ', person('Dana Whitfield', 'dana'),
                ' at length.']] },
        ],
        questions: [{ id: 'order-q1', parts: ['What did the panel hear from ', person('Dana Whitfield', 'dana'), '?'] }],
        names: reads('person', 'Dana Whitfield', 'Whitfield'),
    },
    {
        // The surname alone on a page of two full names of it stays its own there, and the passage the judge reads it in names both.
        kind: 'a third person of one surname',
        documents: [
            { id: 'third-d1', pages: [[person('Dana Whitfield', 'dana'), ' chaired the harbour trust. ', person('Whitfield', 'dana'), ' signed its accounts.']] },
            { id: 'third-d2', pages: [[person('Arlo Whitfield', 'arlo'), ' inspected the harbour wall with ', person('Dana Whitfield', 'dana'), '. ',
                person('Whitfield', 'arlo'), ', the engineer, wrote the report on the wall.']] },
        ],
        questions: [{ id: 'third-q1', parts: ['Who wrote the report that ', person('Arlo Whitfield', 'arlo'), ' was asked for?'] }],
        names: reads('person', 'Dana Whitfield', 'Arlo Whitfield', 'Whitfield'),
    },
    {
        // One company with its legal form in full stops, in capitals and left out, in texts that tie nothing; and two persons whose names have the same
        // letters, and a harbour and its trust.
        kind: 'one name in two writings',
        documents: [
            { id: 'writings-d1', pages: [['The lease of the depot in ', place('Ostervale', 'town'), ' was signed in March by ', org('Brightmoor Tiles S.r.l.', 'tiles'), '.']] },
            { id: 'writings-d2', pages: [['To be paid by the end of May: ', org('BRIGHTMOOR TILES SRL', 'tiles'), ', two invoices.']] },
            { id: 'writings-d3', pages: [['The new catalogue of ', org('Brightmoor Tiles', 'tiles'), ' came out in the autumn.']] },
            { id: 'writings-d4', pages: [[person('O. Drane', 'surveyor'), ', the surveyor of the harbour, retired after forty years.']] },
            { id: 'writings-d5', pages: [[person('Odrane', 'pupil'), ', nine years old, won the school race on Sunday.']] },
            { id: 'writings-d6', pages: [[org('Tarrow Harbour', 'harbour'), ' was closed to ships by the storm.']] },
            { id: 'writings-d7', pages: [['The ', org('Tarrow Harbour Trust', 'trust'), ' gave out nine grants.']] },
        ],
        questions: [{ id: 'writings-q1', parts: ['What do we owe to ', org('Brightmoor Tiles S.r.l.', 'tiles'), '?'] }],
        names: [...reads('organization', 'Brightmoor Tiles S.r.l.', 'BRIGHTMOOR TILES SRL', 'Brightmoor Tiles', 'Tarrow Harbour Trust', 'Tarrow Harbour'), ...reads('person', 'O. Drane', 'Odrane'),
            ...reads('city', 'Ostervale')],
    },
];

/** The sequence a person's erasure runs across: hers confirmed while the step of its second document is in flight (sequences.test.ts). */
export const ERASURE: Sequence = {
    kind: 'erasure during a step',
    documents: [
        { id: 'erasure-d1', pages: [[person('Maren Holt', 'maren'), ' audited the accounts of the harbour trust, and ', person('Holt', 'maren'),
            ' found no error. ', person('Dana Whitfield', 'dana'), ' thanked the auditor.']] },
        { id: 'erasure-d2', pages: [['The ', org('Tarrow Harbour Trust', 'trust'), ' wrote to ', person('Maren Holt', 'maren'), ' in the spring, and ',
            person('Dana Whitfield', 'dana'), ' signed the letter.']] },
    ],
    questions: [],
    names: [...reads('person', 'Maren Holt', 'Holt', 'Dana Whitfield'), ...reads('organization', 'Tarrow Harbour Trust')],
};

function written(project: string, doc: string, page: string, parts: readonly Part[], out: Mention[]): string {
    let text = '';
    for (const part of parts) {
        if (typeof part === 'string') { text += part; continue; }
        out.push({ project, doc, page, start: text.length, end: text.length + part.name.length, entity: part.entity, kind: part.kind });
        text += part.name;
    }
    return text;
}

/** A sequence as the bench reads a corpus's project, with its truth on its pages and on its questions. */
export function sequenceProject(s: Sequence): { readonly project: Project; readonly truth: Mention[]; readonly questionTruth: Mention[] } {
    const truth: Mention[] = [];
    const questionTruth: Mention[] = [];
    const documents = s.documents.map((d) => ({ id: d.id, pages: d.pages.map((parts, i) => ({ label: String(i + 1), text: written(s.kind, d.id, String(i + 1), parts, truth) })) }));
    const questions = s.questions.map((q) => ({ id: q.id, text: written(s.kind, q.id, '0', q.parts, questionTruth) }));
    return { project: { id: s.kind, group: 'N', documents, questions }, truth, questionTruth };
}
