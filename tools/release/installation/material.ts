// What the program writes, all of it invented and naming no one: documents in three languages, of several pages, one with a table and with
// an address that holds a name; what is written again, what is deleted and what is erased; memories said, a type and its records, the
// turns of a chat. The names are listed for the lessons' detector, which finds the names it is given; an installation's finds them itself.

/** The people, the organizations and the places the texts name. */
export const NAMES = Object.freeze({
    people: ['Ida Rowntree', 'Owen Strand', 'Clara Feldmann', 'Matthias Oberlin', 'Lucía Bermejo', 'Tomás Arrieta', 'Nadia Verhulst', 'Hugo Lindgren', 'Greta Soames', 'Elias Kern'],
    organizations: ['Tarnwick Marine', 'Tarnwick Harbour Company', 'Penhallow Shipping', 'Feldmann Werft GmbH', 'Astilleros Bermejo', 'Corvane Dredging'],
    places: ['Calder Bay', 'Warnemünde', 'Vigo'],
});

/** The English document, sent whole: its second page a table, its first an address in which a name it also writes stands. */
export const ENGLISH = Object.freeze([
    [
        'Harbour report of Tarnwick Marine (Tarnwick Harbour Company), written in Calder Bay on 4 March 2026.',
        '',
        'Ida Rowntree, the harbour master of Tarnwick Marine, renewed the mooring contract with Penhallow Shipping for £12,400 a month. Ida Rowntree',
        'signed it on 2 March 2026. Her deputy, Owen Strand, keeps the register. See https://example.org/staff/owen-strand',
        '',
        'Questions about the moorings go to moorings@tarnwick.example or to +44 20 7946 0958.',
    ].join('\n'),
    [
        'The berths of the north quay, as Owen Strand counted them.',
        '',
        '| Berth | Vessel | Fee |',
        '|---|---|---|',
        '| 1 | Marigold | £310 |',
        '| 2 | Kestrel | £275 |',
        '| 3 | Halcyon | £460 |',
    ].join('\n'),
]);

/** The German document, sent a page at a time. */
export const GERMAN = Object.freeze([
    [
        'Protokoll der Bauberatung der Feldmann Werft GmbH in Warnemünde, 9. März 2026.',
        '',
        'Clara Feldmann, Geschäftsführerin der Feldmann Werft GmbH, vergab den Auftrag für das neue Trockendock. Der Auftragswert beträgt 1.850.000 Euro.',
        'Clara Feldmann unterschrieb den Vertrag am 6. März 2026.',
    ].join('\n'),
    'Die Arbeiten beginnen am 4. Mai 2026. Für Rückfragen ist Matthias Oberlin zuständig, erreichbar unter dock@feldmann-werft.example.',
]);

/** The Spanish document, of one page. */
export const SPANISH = [
    'Acta de la reunión de Astilleros Bermejo en Vigo, 11 de marzo de 2026.',
    '',
    'Lucía Bermejo, directora de Astilleros Bermejo, presentó el presupuesto del nuevo remolcador. Lucía Bermejo fijó un precio de 2.150.000 euros.',
    'El responsable técnico es Tomás Arrieta.',
].join('\n');

/** A document written, then written again under its id. */
export const REPLACED = Object.freeze({
    before: 'Tide table of the south gate: high water at 06:40 on 5 March 2026.',
    after: 'Tide table of the south gate, corrected by Owen Strand: high water at 06:55 on 5 March 2026.',
});

/** The values a customer's texts hold beside names, one of each kind, invented: written while every kind is masked. */
export const VALUES = 'Contact sheet of the quay: telephone +44 20 7946 0111, mail quay@tarnwick.example, account GB82 WEST 1234 5698 7654 32, card 4111 1111 1111 1111, '
    + 'the address 14 Quay Street, Calder Bay CB1 2QT; its keeper was born on 7 June 1984.';
/** Those of them that a model finds, by what it reads each as: told to the lessons' detector, as the names are. */
export const VALUES_READ = Object.freeze({ phone: '+44 20 7946 0111', street: '14 Quay Street', dob: '7 June 1984' });

/** A document deleted, and one of the Space that is deleted, which alone names its person beside a note of another Space that writes her name. */
export const DELETED = 'Draft notice of the crane inspection of 12 March 2026, drawn up by Hugo Lindgren of Corvane Dredging.';
export const IN_THE_SPACE_DELETED = 'Minutes of the closed committee: Nadia Verhulst proposed to sell the old tug for £88,000.';
/** Written before it, while the masking profile leaves people's names in clear: once that Space is gone, the one text that still knows hers. */
export const IN_CLEAR = 'Open note: Nadia Verhulst sends the papers of the old tug on 14 March 2026.';

/** What is taken away later on: a person, of the German document; and a word that the Spanish document alone holds. */
export const TAKEN = Object.freeze({ person: 'Clara Feldmann', word: 'remolcador' });

/** The person erased by her names, alone in a note of its own; and what the person whose account is erased wrote. */
export const ERASED = Object.freeze({ name: 'Greta Soames', note: 'Visitors of 13 March 2026: Greta Soames of Penhallow Shipping saw the north quay with Owen Strand.' });
export const BY_THE_LEAVER = 'My own note: the spare key of the pilot house hangs behind the chart cabinet.';

/** What an agent says; what an end user's agent keeps for her; what the MCP host writes; and the two notes written after an upgrade. */
export const SAID = 'Agent note: the pilot boat goes back in the water on 20 March 2026, after Owen Strand checks its engine.';
export const FOR_THE_END_USER = 'She prefers the early ferry, and asked for a seat by the window.';
export const BY_THE_HOST = 'Host note: the fuel barge calls at the north quay on Mondays.';

/** The declared type, one record a unit, and its records: the second taken over by a handoff. */
export const INSPECTION = Object.freeze({
    name: 'berth_inspection', description: 'An inspection of a berth: its result, the day it was made and who made it.',
    fields: [
        { name: 'berth', type: 'string', description: 'The berth inspected.', required: true },
        { name: 'result', type: 'string', description: 'sound or to_repair.', required: true },
        { name: 'day', type: 'date', description: 'The day of the inspection.', required: false },
        { name: 'inspector', type: 'entity', description: 'Who made it.', required: false },
    ],
    unitKey: ['berth'], subject: [['berth']], succession: 'state', commonOrder: false,
});
export const INSPECTED = Object.freeze({
    first: { berth: 'berth one', result: 'sound', day: '2026-03-03', inspector: 'Owen Strand' },
    second: { berth: 'berth two', result: 'to_repair', day: '2026-03-03', inspector: 'Owen Strand' },
    handedOver: { berth: 'berth two', result: 'sound', day: '2026-03-17', inspector: 'Ida Rowntree' },
    /** Under the type's second version, which adds the field `note`. */
    noted: { berth: 'berth three', result: 'sound', day: '2026-03-18', inspector: 'Owen Strand', note: 'repainted' },
});
export const NOTE = Object.freeze({ name: 'note', type: 'string', description: 'What else was seen.', required: false, default: 'none' });

/** The chat: a question the English document answers, a fact it is asked to keep, and one it is asked to keep and then to forget; a name shown to a model, a turn deleted, and a fact of a private conversation. */
export const CHAT = Object.freeze({
    asks: 'Who signed the mooring contract with Penhallow Shipping?',
    keeps: 'Remember that the harbour office closes at noon on 24 March 2026.',
    forgets: 'Remember that the lighthouse tour starts at 15:30 on 25 March 2026.',
    forget: 'Forget that the lighthouse tour starts at 15:30 on 25 March 2026.',
    /** The words that tell the fact to forget from the other, of which no name is made. */
    forgotten: 'tour starts at',
    shows: 'What does Owen Strand keep for the harbour?',
    deleted: 'Which berth is the cheapest of the north quay?',
    keepsPrivate: 'Remember that my own list of spare parts is kept in the second drawer.',
});

/** What is searched, each a question one of the texts answers: with no amount and no day in it, whose tag a question's masking draws anew each time. */
export const QUESTIONS = Object.freeze({
    english: 'Who renewed the mooring contract with Penhallow Shipping?', german: 'Who is responsible for questions about the dry dock?', spanish: 'Who presented the plan of the new tugboat?',
    table: 'Which vessel lies at the second berth?', said: 'When does the pilot boat go back in the water?', replaced: 'When is high water at the south gate?', endUser: 'Which ferry does she prefer?',
    partial: 'What did Strand count on the north quay?', deleted: 'When was the crane inspected?', added: 'Who paints the breakwater light?',
    mail: 'Where does quay@tarnwick.example stand?', account: 'Whose account is GB82 WEST 1234 5698 7654 32?',
});

/** What is written beside the rest later on, once by each release's clients, a person and a value of the texts before it named again; and what is asked just before a stop, which names no one. */
export const ADDED = Object.freeze({
    document: (n: number) => `Work order ${n} of the breakwater light: Elias Kern paints it on ${n + 1} April 2026 for £${n}40. Ida Rowntree has the bill sent to quay@tarnwick.example.`,
    turn: (n: number) => `Which work order did Elias Kern get for the breakwater light, the one numbered ${n}?`,
});
export const UNDER_WAY = Object.freeze({
    text: 'The last thing asked for: all was found in order, and £75 is left to pay.',
    /** As it is read masked: a value of it crosses the stop sealed, and names no identity that another reading lists. */
    read: /^The last thing asked for: all was found in order, and \[AMOUNT_[0-9a-f]{16}(?:_\d+)?\] is left to pay\.$/,
});
