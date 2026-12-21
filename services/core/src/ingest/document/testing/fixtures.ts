// An invented document for the lessons of the ingest by document's generation, as stage 1 would have stored it: its passages, masked,
// with their handles, their namespaces and their tables' lines. Every name, place and value is invented; each tag is built by the
// package's grammar, and the forms a lesson gives the masker double for one are the names that tag would stand for.

import { tier12Tag, tier3Tag } from '../../../../../../packages/gbtag/src/index.ts';
import { handlesOf } from '../derived.ts';
import type { CutLine, SourcePassage } from '../types.ts';

export const DOCUMENT_ID = `doc_${'0f1e2d3c4b5a6978'.repeat(2)}`;
export const PROJECT = { id: 'prj_lessons', incarnation: 'inc_lessons' } as const;

/** The two page writes the passages come from: each its Tier 3 namespace. */
export const PAGE_ONE = 'a1a1a1a1a1a1a1a1';
export const PAGE_TWO = 'b2b2b2b2b2b2b2b2';

/** The identities: a tenant, a guarantor, a landlord, a place; and what each tag would stand for. */
export const TENANT = tier12Tag('PERSON', '1111aaaa2222bbbb');
export const GUARANTOR = tier12Tag('PERSON', '5555eeee6666ffff');
export const LANDLORD = tier12Tag('ORGANIZATION', '3333cccc4444dddd');
export const DEPOT = tier12Tag('LOCATION', '7777888899990000');
export const FORMS: Readonly<Record<string, readonly string[]>> = Object.freeze({
    [TENANT]: ['Ysolde Marrick', 'Ms Marrick'],
    [GUARANTOR]: ['Corvane Ashby'],
    [LANDLORD]: ['Quillmoor Haulage Ltd'],
    [DEPOT]: ['Dunmarrow'],
});

/** The values: the rent, the deposit, the guarantor's salary, the tenant's date of birth. */
export const RENT = tier3Tag('AMOUNT', PAGE_ONE, 1);
export const DEPOSIT = tier3Tag('AMOUNT', PAGE_ONE, 2);
export const SALARY = tier3Tag('AMOUNT', PAGE_TWO, 1);
export const BIRTH = tier3Tag('DOB', PAGE_TWO, 2);

/** A key of a name a profile left in clear, and of one of its words: the masker's, opaque here. */
export const CLEAR_NAME_KEY = `ek1_${'e'.repeat(64)}`;
export const CLEAR_PIECE_KEY = `ec1_${'f'.repeat(64)}`;

/** A passage as stage 1 stores one: its handles read off its text, its lines given. */
export function passage(ordinal: number, page: number, text: string, more: Partial<Omit<SourcePassage, 'ordinal' | 'page' | 'text'>> = {}): SourcePassage {
    return {
        ordinal, page, text, isTable: (more.lines ?? []).length > 0, tier3Ns: page === 1 ? PAGE_ONE : PAGE_TWO,
        tags: handlesOf([text]).tags, erasureKeys: [], pieceKeys: [], lines: [], ...more,
    };
}

/** A table's passage: its lines joined, each with its cells apart by " | ", and each line's place in the text in code points. */
export function tablePassage(ordinal: number, page: number, tableNo: number, rows: readonly (readonly string[])[], prefix = ''): SourcePassage {
    let text = prefix;
    const lines: CutLine[] = [];
    rows.forEach((cells, i) => {
        if (i > 0 || prefix !== '') text += '\n';
        const start = [...text].length;
        text += cells.join(' | ');
        lines.push({ tableNo, lineNo: i + 1, cells, start, end: [...text].length });
    });
    return passage(ordinal, page, text, { lines, isTable: true });
}

/** The lease, two pages: its heading, its rent and deposit, its guarantee, and a schedule of payments. */
export const LEASE: readonly SourcePassage[] = Object.freeze([
    passage(1, 1, `Lease of the depot at ${DEPOT}, dated 1 March 2021, between ${LANDLORD} and ${TENANT}.`),
    passage(2, 1, `The tenant ${TENANT} pays a yearly rent of ${RENT} and a deposit of ${DEPOSIT}.`, { erasureKeys: [CLEAR_NAME_KEY], pieceKeys: [CLEAR_PIECE_KEY] }),
    passage(3, 2, `${GUARANTOR}, born on ${BIRTH}, guarantees the rent; the guarantor's salary is ${SALARY}.`),
]);
