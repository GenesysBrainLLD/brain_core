// The faults of the journey's fifth step: a document's write, its job and its row of the feed said as another's; a page that reads otherwise
// than it was written, or whose tags stand for another; and records and people of another document, in units and histories not theirs.

import { ENGLISH, GERMAN, SPANISH, type RehearsalDocument } from '../../material.ts';
import type { Faults, Table } from '../fault.ts';
import { AS_ITS_PAGE, BY_ITS_WRITER, CLEAR, ELSEWHERE, GIVEN, NOT_THE_RUNS, OF_THE_RUN, WHOLE, inClear, job, standing } from './shared.ts';

/** A document's calls, by its place among the step's three, from 0, and what a wrong answer of them puts in another's place. */
type Of = {
    readonly document: RehearsalDocument; readonly by: string; readonly nth: number; readonly write: string; readonly ended: string;
    /** Two writings of its page behind tags of one kind, the first in its first passage alone. */
    readonly one: string; readonly other: string;
    /** The party its agreement names, which a question of the run's says too; a person of another's; and words of its page that name no one. */
    readonly party: string; readonly stranger: string; readonly plain: string;
};
const DOCUMENTS: readonly Of[] = [
    {
        document: ENGLISH, by: 'the CLI', nth: 0, write: 'cli gb memories ingest', ended: 'cli gb jobs get',
        one: 'Rotterdam', other: 'Antwerp', party: 'Meridale Foods', stranger: 'Ilse Morgenthal', plain: 'The next supply review is set for 2 February 2027.',
    },
    {
        document: GERMAN, by: 'the TypeScript SDK', nth: 1, write: 'ts_sdk ingestDocument', ended: 'ts_sdk getJob#2',
        one: 'Leipzig', other: 'Elsterbrücke', party: 'Elsterbrücke', stranger: 'Maren Holtby', plain: 'Die Arbeiten beginnen am 12. Januar 2027',
    },
    {
        document: SPANISH, by: 'the Python SDK', nth: 2, write: 'python_sdk ingest_document', ended: 'python_sdk getJob#2',
        one: 'Astilleros del Norte', other: 'Navieras Ortega', party: 'Navieras Ortega', stranger: 'Maren Holtby', plain: 'La entrega del buque',
    },
];

const [FEED, TO_ANOTHER] = ['cli gb changes#3', 'cli gb changes#4'];
const PROFILED = 'the masking profile holds in it: the email in clear, the amount behind its tag';

/** The checks of a document, by its language. */
const written = (language: string, by: string): string => `the ${language} document, written through ${by}, has its first stage`;
const reads = (language: string): string => `the ${language} page reads back as it was written, its people behind tags of their own`;
const stands = (language: string): string => `the ${language} document stands in the feed, its three stages done`;
const recorded = (language: string): string => `the ${language} document's records read back by their types, each in its unit and its unit's history`;
const found = (language: string): string => `the ${language} document's people are found by their names, each by her tag and in her passages`;
const NEAREST = 'the records nearest a question are found, of documents the run wrote and of types of the catalog';
const [IN_ITS_HISTORY, AS_ITSELF] = [`${NEAREST} › each in its unit's history, of the same document, in the same words`, `${NEAREST} › each by its unit as it says itself, its key and its values`];
/** What falls with a value of a unit made another. */
const UNLIKE_ITSELF = { also: [AS_ITSELF], because: 'the record found says it as it was drawn' };
/** What a page names beside its people, as its reading holds it. */
const [BY_ITS_KIND, ONE_TAG] = ['each organization, place and amount it names behind a tag of its kind, nowhere in clear', 'each organization and place one tag wherever it stands'];

const faultsOf = ({ document: { language, people: [her, another], masked: { ORGANIZATION: [firm], LOCATION: [place], AMOUNT: [amount] } }, by, nth, write, ended, one, other, party, stranger, plain }: Of): Faults => {
    const [page, item, type] = [`cli gb tools read#${nth + 1}`, `/items/${nth + 1}`, nth * 2 + 1];
    const [records, history, first, second] = [`cli gb tools records#${type}`, `cli gb tools unit-history#${type}`, `cli gb tools entity#${type}`, `cli gb tools entity#${type + 1}`];
    const byHerTag = `${found(language)} › each by the tag her page shows`;
    const elsewhere = one === firm ? { also: [ONE_TAG], because: 'another passage has it by its own' } : {};
    return {
        [written(language, by)]: {
            'its one page': [{ call: write, set: { '/pages/0/number': 2 } }, { call: write, set: { '/pages/-': '$/pages/0' } }], 'not a repeat': { call: write, set: { '/pages/0/repeated': true } }, ...job(ended), 'something written': { call: ended, set: { '/outcome/written': 0 } },
            'its first version': {
                call: write, set: { '/pages/0/version': 2 }, because: 'the document is held, wherever it is read, to the version its write said',
                also: [
                    'of the document it wrote, at its version', `${reads(language)} › that page, whole, at the version written`,
                    `${stands(language)} › at the version written`, `${recorded(language)} › at the version written`, BY_ITS_WRITER,
                ],
            },
        },
        [reads(language)]: {
            'that page, whole, at the version written': [
                ...[{ '/data/complete': false }, { '/data/page': 2 }, { '/data/last_page': 2 }].map((set) => ({ call: page, set })), { call: page, set: { '/data/document': '$none' }, ...NOT_THE_RUNS },
                { call: page, set: { '/data/version': 2 }, also: [BY_ITS_WRITER], because: 'it is of the document it names' },
            ],
            'each tag for one writing': { call: page, words: { '/data/passages/0/text': [`$${one}`, `$${other}`] }, ...elsewhere },
            'word for word but for what its tags stand for': {
                call: page, words: { '/data/passages/0/text': ['2026', '2025'] }, because: 'of a page that reads as another no tag is known',
                also: ["each of its people behind one tag, a person's", 'no two people behind one', BY_ITS_KIND, byHerTag, ...(language === 'English' ? [`${PROFILED} › the amount behind a tag of amounts`] : [])],
            },
            [BY_ITS_KIND]: [
                ...[place, '[ORGANIZATION_00000000000000aa]'].map((to) => ({ call: page, words: { '/data/passages/0/text': [`$${place}`, String(to)] as const } })),
                { call: page, words: { '/data/passages/0/text': [`$${firm}`, String(firm)] as const } },
                ...(language === 'English' ? [] : [{ call: page, words: { '/data/passages/1/text': [`$${amount}`, String(amount)] as const }, also: [AS_ITS_PAGE], because: 'another reply keeps it behind its tag' }]),
            ],
            [ONE_TAG]: { call: page, words: { '/data/passages/0/text': [`$${firm}`, '[ORGANIZATION_00000000000000aa]'] } },
            "each of its people behind one tag, a person's": {
                call: page, words: { '/data/passages/2/text': [`$${another}`, '[ORGANIZATION_00000000000000aa]'] }, also: [byHerTag, AS_ITS_PAGE], because: 'she is found by her own tag, in a passage that shows it',
            },
            'no two people behind one': {
                call: page, words: { '/data/passages/2/text': [`$${another}`, `$${her}`] }, also: ['each tag for one writing', byHerTag, AS_ITS_PAGE], because: 'the one tag stands for both, and she is found by her own',
            },
        },
        [stands(language)]: {
            ...standing(FEED, item), "by the writer's app": { call: FEED, set: { [`${item}/writer`]: '$app_reader' } }, 'given to another app that reads the Space': { call: TO_ANOTHER, gone: [item] },
            'its types of the catalog': { call: FEED, set: { [`${item}/typeIds`]: [] }, also: [`${recorded(language)} › units of each type, whole`, IN_ITS_HISTORY], because: 'its records are read by its types' },
        },
        [recorded(language)]: {
            'units of each type, whole': [{ call: records, set: { '/data/complete': false } }, { call: records, set: { '/data/rows': [] }, also: [IN_ITS_HISTORY], because: 'a record found is then of no unit read' }],
            "each type's of that type": { call: records, set: { '/data/type': 'event' } },
            "each unit said by records of the Space's": { call: records, set: { '/data/rows/0/front/signatory/0/said_by/0/id/0': '$kept' }, ...ELSEWHERE },
            ...(nth === 0 ? {
                "each of them in its unit's history, whole": { call: history, set: { '/data/complete': false } },
                'of this document, none of one the run did not write': { call: history, set: { '/data/rows/-': '$/data/rows/0', '/data/rows/1/document': '$none' }, ...NOT_THE_RUNS },
            } : {
                "each of them in its unit's history, whole": {
                    call: history, again: 1, also: ['of this document, none of one the run did not write', 'no tag but of their words', IN_ITS_HISTORY],
                    because: 'it is the history of a unit of the English document', harm: "a unit's history that is another unit's",
                },
                'of this document, none of one the run did not write': { call: records, again: 1, also: [IN_ITS_HISTORY], because: 'its own are in no unit read', harm: "a document's records that are another document's" },
            }),
            'at the version written': { call: history, set: { '/data/rows/0/version': 2 }, also: [BY_ITS_WRITER], because: 'a row of the document it names' },
            'nothing in clear of what its documents mask': { call: records, set: { '/data/rows/0/front/party/0/value': party }, also: [...UNLIKE_ITSELF.also, `${WHOLE} › ${CLEAR}`], because: `${UNLIKE_ITSELF.because}, and no masked reply gives the name` },
            'no tag but of their words': { call: records, set: { '/data/rows/0/front/signatory/0/value': `$${stranger}` }, ...UNLIKE_ITSELF },
        },
        [found(language)]: {
            'each by the tag her page shows': { call: second, again: type }, 'passages of hers, all read': [{ '/data/complete': false }, { '/data/total': 99 }, { '/data/passages': [], '/data/total': 0 }].map((set) => ({ call: first, set })),
            'each of her own document': { call: first, set: { '/data/passages/0/document': '$none' }, ...NOT_THE_RUNS }, 'each holding her tag': { call: first, set: { '/data/passages/0/text': plain }, also: [AS_ITS_PAGE], because: 'the passage of that number says other words' },
        },
    };
};

const READ = 'cli gb tools read';
const FOUND = 'cli gb tools record-search';
/** The English document's agreement, as the units of its type and its history give it. */
const [AGREEMENT, ITS_HISTORY] = ['cli gb tools records#1', 'cli gb tools unit-history#1'];

export const DOCUMENTS_FAULTS: Table = {
    'documents in three languages, through their three stages, read back': {
        ...Object.assign({}, ...DOCUMENTS.map(faultsOf)),
        'three documents, each of its own': { 'three ids': {
            call: 'ts_sdk ingestDocument', set: { '/pages/0/documentId': '$en' }, because: "the German document is then the English one, and its own is none of the run's",
            also: [
                `${written('German', 'the TypeScript SDK')} › of the document it wrote, at its version`, `${reads('German')} › each of its people behind one tag, a person's`, `${reads('German')} › no two people behind one`, `${reads('German')} › ${BY_ITS_KIND}`,
                `${found('German')} › each by the tag her page shows`, `${found('German')} › each of her own document`, `${NEAREST} › none of another document`, OF_THE_RUN,
            ],
        } },
        'the catalog of types reads, each type by its name': {
            'each version once': { call: 'cli gb types list', set: { '/data/-': '$/data/0' } },
            'types there': {
                call: 'cli gb types list', set: { '/data': [] }, because: 'every record is read by its type in the catalog', also: [`${NEAREST} › none of another type`, IN_ITS_HISTORY, ...DOCUMENTS.flatMap(({ document: { language } }) =>
                    [`${stands(language)} › its types of the catalog`, `${recorded(language)} › units of each type, whole`, `${recorded(language)} › each type's of that type`])],
            },
        },
        [PROFILED]: {
            'the address in clear': {
                call: READ, words: { '/data/passages/2/text': ['shipments@depotmail.example', '[EMAIL_00000000000000aa]'] }, also: [`${WHOLE} › ${CLEAR}`, AS_ITS_PAGE],
                because: 'every other reply shows it in clear, as the profile lets it',
            },
            'the amount behind a tag of amounts': ['£48,250', '[IDENTIFIER_00000000000000aa]'].map((other) => ({
                call: READ, words: { '/data/passages/1/text': ['$£48,250', other] }, also: [`${reads('English')} › ${BY_ITS_KIND}`, AS_ITS_PAGE], because: 'its page names it, and another reply keeps it behind its tag',
            })),
        },
        'the email written before the profile changed stays behind its tag: unset, the profile masks it': {
            'the note as written': { call: `${READ}#4`, words: { '/data/passages/0/text': ['pallet', 'crate'] }, also: ['its address behind a tag'], because: 'of a note that reads as another no tag is known' },
            'its address behind a tag': ['pallets@depotmail.example', '[IDENTIFIER_00000000000000aa]'].map((other) => ({ call: `${READ}#4`, words: { '/data/passages/0/text': ['$pallets@depotmail.example', other] } })),
        },
        [NEAREST]: {
            'of the document that answers it': [['$/data/records/2'], []].map((records) => ({ call: FOUND, set: { '/data/records': records } })), 'none of another document': { call: FOUND, set: { '/data/records/5/document': '$none' }, ...NOT_THE_RUNS },
            'none of another type': { call: FOUND, set: { '/data/records/5/type': 'note' } },
            "each in its unit's history, of the same document, in the same words": [
                { call: FOUND, set: { '/data/records/0/id': '$/data/records/1/id' } }, { call: FOUND, set: { '/data/records/0/id': '$none' } }, { call: ITS_HISTORY, words: { '/data/rows/0/statement': ['party', 'seller'] } },
            ],
            'each by its unit as it says itself, its key and its values': [
                { call: AGREEMENT, set: { '/data/rows/0/front/party/0/value': '$Corvane Logistics' } }, { call: AGREEMENT, gone: ['/data/rows/0/front/signatory'] }, { call: AGREEMENT, set: { '/data/rows/0/unit/agreement': 'cold contract' } },
            ],
        },
        [WHOLE]: {
            ...inClear(FOUND, '/data/note'), 'presented masked, where it was not asked': { call: FOUND, set: { '/presentation': GIVEN } },
            'each passage as its page reads': { call: 'cli gb tools entity', words: { '/data/passages/1/text': ['two delayed', 'three delayed'] } },
            "each tag in a document's part one of its own words": {
                call: FOUND, words: { '/data/records/1/statement': ['$Maren Holtby', '$Ilse Morgenthal'] }, also: [IN_ITS_HISTORY], because: 'its history says it in the words it was drawn in',
            },
            'each row by the writer its document has, at a version written': { call: FOUND, set: { '/data/records/0/app': '$app_reader' } },
        },
    },
};
