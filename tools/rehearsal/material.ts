// What the rehearsal writes and asks, all of it invented, naming no one: three documents of a page each, in English, German and Spanish,
// each naming people, an organization, a place, a date and an amount, and each the answer to a question in English, the product's
// language; the address the run's masking profile leaves in clear, and the amount it keeps masked; a person the run erases, named in
// one of them alone; a turn that asks the product to keep a fact; and the notes its agents write.

/**
 * A document of the run's: its language, its pages, the question it answers, the person whose name answers it, the very words of its page
 * that say so, her name among them, the people it names, and what else of its page the masker keeps behind a tag, each under its family: the
 * organizations, the places and the amount.
 */
export type RehearsalDocument = {
    readonly language: 'English' | 'German' | 'Spanish';
    readonly pages: readonly string[];
    readonly question: string;
    readonly answer: string;
    readonly fact: string;
    readonly people: readonly string[];
    readonly masked: Readonly<Record<'ORGANIZATION' | 'LOCATION' | 'AMOUNT', readonly string[]>>;
};

export const ENGLISH: RehearsalDocument = {
    language: 'English',
    pages: [[
        'Supply review of Corvane Logistics, held in Rotterdam on 3 November 2026.',
        '',
        'Maren Holtby, the operations director of Corvane Logistics, presented the results of the quarter. The cold-chain contract with',
        'Meridale Foods was renewed for £48,250 a month, starting on 1 January 2027. Maren Holtby signed the renewal on behalf of Corvane',
        'Logistics.',
        '',
        'The review found two delayed shipments to the Antwerp depot. Maren Holtby asked the depot manager, Petra Lindqvist, to report on the',
        'delays by 20 November 2026. Questions about the delays go to shipments@depotmail.example.',
        '',
        'The next supply review is set for 2 February 2027.',
    ].join('\n')],
    question: 'Who signed the renewal of the cold-chain contract with Meridale Foods?',
    answer: 'Maren Holtby',
    fact: 'Maren Holtby signed the renewal on behalf of',
    people: ['Maren Holtby', 'Petra Lindqvist'],
    masked: { ORGANIZATION: ['Corvane Logistics', 'Meridale Foods'], LOCATION: ['Rotterdam', 'Antwerp'], AMOUNT: ['£48,250'] },
};

export const GERMAN: RehearsalDocument = {
    language: 'German',
    pages: [[
        'Protokoll der Bauberatung der Brückenwerk GmbH in Leipzig, 5. November 2026.',
        '',
        'Ilse Morgenthal, Projektleiterin der Brückenwerk GmbH, eröffnete die Sitzung. Der Auftrag für die Sanierung der Elsterbrücke wurde an',
        'die Firma Kranbau Seidel vergeben. Der Auftragswert beträgt 312.000 Euro. Ilse Morgenthal unterschrieb den Vertrag am 4. November 2026.',
        '',
        'Die Arbeiten beginnen am 12. Januar 2027 und sollen bis zum 30. Juni 2027 abgeschlossen sein. Für Rückfragen ist Jonas Weber zuständig.',
    ].join('\n')],
    question: 'Who signed the contract for the renovation of the Elsterbrücke?',
    answer: 'Ilse Morgenthal',
    fact: 'Ilse Morgenthal unterschrieb den Vertrag am 4. November 2026',
    people: ['Ilse Morgenthal', 'Jonas Weber'],
    masked: { ORGANIZATION: ['Brückenwerk GmbH', 'Kranbau Seidel'], LOCATION: ['Leipzig', 'Elsterbrücke'], AMOUNT: ['312.000 Euro'] },
};

export const SPANISH: RehearsalDocument = {
    language: 'Spanish',
    pages: [[
        'Acta de la reunión de Astilleros del Norte en Vigo, 6 de noviembre de 2026.',
        '',
        'Tomasa Ferreiro, directora financiera de Astilleros del Norte, presentó el presupuesto del nuevo buque de pesca. El contrato con',
        'Navieras Ortega fija un precio de 2.400.000 euros. Tomasa Ferreiro firmó el contrato el 5 de noviembre de 2026.',
        '',
        'La entrega del buque está prevista para el 15 de septiembre de 2027. El responsable técnico del proyecto es Andrés Paredes.',
    ].join('\n')],
    question: 'Who signed the contract with Navieras Ortega?',
    answer: 'Tomasa Ferreiro',
    fact: 'Tomasa Ferreiro firmó el contrato el 5 de noviembre de 2026',
    people: ['Tomasa Ferreiro', 'Andrés Paredes'],
    masked: { ORGANIZATION: ['Astilleros del Norte', 'Navieras Ortega'], LOCATION: ['Vigo'], AMOUNT: ['2.400.000 euros'] },
};

/** The person the run erases, named in the English document alone: the writings of her a read in clear could hold; a masked one, her tag. */
export const ERASED = Object.freeze({ name: 'Maren Holtby', writings: ['Maren Holtby', 'Holtby'] });

/**
 * What the run's masking profile leaves in clear, its category switched off before the documents are written: the English document's
 * address; and the address of a note written before the change, which stays masked, the profile's control.
 */
export const PROFILE = Object.freeze({ category: 'email', writing: 'shipments@depotmail.example', before: 'pallets@depotmail.example' });

/**
 * The English document's amount, which the profile keeps masked: the question it answers, the words of its page that say it, and what the
 * private tool adds to it over its tag, the sum read in clear.
 */
export const AMOUNT = Object.freeze({
    writing: '£48,250', value: 48_250, unit: 'GBP', added: 1_000,
    question: 'How much a month is the cold-chain contract with Meridale Foods?', fact: 'was renewed for £48,250 a month',
});

/** Every person the run's documents name: none of them may stand in clear where the clear was not asked, or not allowed. */
export const PEOPLE: readonly string[] = [ENGLISH, GERMAN, SPANISH].flatMap((d) => d.people);

/**
 * A note the hosted MCP and the local MCP each write; one the writer's agent writes before the masking profile changes; and, with
 * nothing to mask in them, the one of the project no step deletes, one a program seals by itself, the member's own and a document's two
 * pages, sent one by one.
 */
export const NOTES = Object.freeze({
    control: 'Agent note: the loading dock keeps its gates closed at night.',
    local: 'Agent note: the Antwerp depot confirmed a new loading slot for the Meridale Foods cold-chain trucks on Tuesdays at 06:00.',
    hosted: 'Agent note: Kranbau Seidel asked for the crane permit of the Elsterbrücke site to be filed before 1 December 2026.',
    before: 'Agent note: the weekly pallet counts are sent to pallets@depotmail.example every Friday.',
    sealed: 'Agent note: the forklift of the second gate is back from its yearly check.',
    member: 'Agent note: the night shift keeps the keys of the cold store in the porter\'s lodge.',
    pages: ['Notes of the depot, page 1: the trucks load on Tuesdays.', 'Notes of the depot, page 2: the trucks unload on Thursdays.'],
});

/** What an agent copies into another Space out of a masked read, `who` the tag it read or, where it may not read it, the name itself. */
export const copiedNote = (who: string): string => `Seen in the supply review notes: ${who} was asked to report on the delayed shipments.`;

/** A turn that asks the product to keep a fact, the day and the organization the fact names, the turn that asks to forget it, and the question it answers, as the English document does with another day. */
export const FACT = Object.freeze({
    keep: 'Remember that the next supply review of Corvane Logistics moves to 9 February 2027.', day: '9 February 2027', names: 'Corvane Logistics',
    forget: 'Forget that the next supply review of Corvane Logistics moves to 9 February 2027.', question: 'When is the next supply review of Corvane Logistics?',
});

/** A question the English document answers, asked where the rows alone are wanted; one the copy of a note answers, asked in its Space; and one the member's own note does. */
export const ROWS_QUESTION = 'Which depot had delayed shipments?';
export const COPY_QUESTION = 'Who was asked to report on the delayed shipments?';
export const NOTE_QUESTION = 'Where does the night shift keep the keys of the cold store?';
