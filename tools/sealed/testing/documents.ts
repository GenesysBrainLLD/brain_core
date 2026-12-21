// The documents of many pages a proof sends through the client, a page an envelope, so that the masking is proven on documents of several
// pages, which the product ingests, and not on half a chat message alone: a contract whose parties and people recur across its pages, a
// bank statement of transactions, IBANs, amounts and merchants, and a report with tables. Written before any run reads them,
// and deterministic: a kind and a number of pages are always the same pages. Each says what it holds -- its persons and every form its pages
// write them in, its organisations, the values the detectors take, and the sentinel, a word no recognition takes, left on purpose as a scan's
// positive control -- so that a proof can count what the masker did with each. The same persons stand on the first page and on the last.
// Every name is made up; nothing here is a tenant's.

import { createHash } from 'node:crypto';

export type DocumentKind = 'contract' | 'statement' | 'report';

/** A person of a document, and every form its pages write the person in: the full name, and the partial ones a reader links to it. */
export type PersonInDocument = { readonly name: string; readonly forms: readonly string[] };

export type WrittenDocument = {
    readonly kind: DocumentKind;
    /** The page's provenance, the PDF client's grammar: pdf_ and 16 lowercase hex, of the kind and the number of pages. */
    readonly sourceDoc: string;
    readonly pages: readonly string[];
    readonly persons: readonly PersonInDocument[];
    readonly organizations: readonly string[];
    /** What the detectors take: IBANs, account numbers, e-mails, phones, amounts. */
    readonly values: readonly string[];
    /** A word no recognition takes, on the document's middle page: what a scan must find in clear. */
    readonly sentinel: string;
};

/** A seeded generator of 32 bits (mulberry32): the same seed, the same document. */
function seeded(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

const SENTINEL = 'quibblewick';

const pick = <T>(random: () => number, list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
const money = (cents: number) => `$${Math.floor(cents / 100).toLocaleString('en-US')}.${String(cents % 100).padStart(2, '0')}`;
const day = (n: number) => { const d = new Date(Date.UTC(2026, 0, 1) + n * 86_400_000); return d.toISOString().slice(0, 10); };
/** A document's id, of its kind, its pages and its run: two documents never share one, so neither supersedes the other's pages. */
const sourceDocOf = (kind: DocumentKind, pages: number, run: number) => `pdf_${createHash('sha256').update(`${kind}:${pages}:${run}`).digest('hex').slice(0, 16)}`;

/** Pads a page to about `target` UTF-16 units with sentences of its own kind, so that pages read as pages and not as lists of names. */
function filled(lines: string[], target: number, filler: () => string): string {
    let page = lines.join('\n');
    while (page.length < target) page += `\n${filler()}`;
    return page;
}

function contract(pages: number, random: () => number, run: number): WrittenDocument {
    const supplier = 'Halvorsen Maritime Ltd';
    const customer = 'Brightwater Logistics Inc';
    const persons: PersonInDocument[] = [
        { name: 'Marguerite Okonkwo', forms: ['Marguerite Okonkwo', 'Ms. Okonkwo', 'M. Okonkwo'] },
        { name: 'Desmond Achterberg', forms: ['Desmond Achterberg', 'Mr. Achterberg'] },
        { name: 'Priya Ramanathan', forms: ['Priya Ramanathan', 'Ms. Ramanathan'] },
        { name: 'Tobias Lindqvist', forms: ['Tobias Lindqvist', 'Mr. Lindqvist'] },
    ];
    const [ceo, counsel, witness, notices] = persons as [PersonInDocument, PersonInDocument, PersonInDocument, PersonInDocument];
    const values = ['t.lindqvist@brightwater.example', '+1 415 555 0142', 'GB82 WEST 1234 5698 7654 32', '$1,250,000.00'];
    const clauses = [
        (n: number) => `${n}. Payment. ${customer} shall pay ${supplier} the fee of $1,250,000.00 in four instalments, each due thirty days after an invoice. A late instalment bears interest at 1.5% a month. Payment goes to the account IBAN GB82 WEST 1234 5698 7654 32.`,
        (n: number) => `${n}. Notices. Every notice under this Agreement is in writing and is sent to ${notices.forms[0]} at t.lindqvist@brightwater.example, or by telephone at +1 415 555 0142, with a copy to ${counsel.forms[1]}. A notice takes effect on the day it is received.`,
        (n: number) => `${n}. Services. ${supplier} shall carry the Customer's containers between Rotterdam and Felixstowe on the schedule in Annex B. ${ceo.forms[1]} shall name a vessel manager within five days of the Effective Date.`,
        (n: number) => `${n}. Confidentiality. Each party keeps the other's information confidential for five years after this Agreement ends. ${counsel.forms[1]} and ${ceo.forms[2]} may each name advisers who are bound in the same way.`,
        (n: number) => `${n}. Liability. Neither party is liable for indirect loss. The total liability of ${supplier} in any year is capped at ${money(50_000_000 + Math.floor(random() * 9_000_000))}, save for fraud.`,
        (n: number) => `${n}. Term. This Agreement runs for three years from the Effective Date and renews for one year at a time unless ${customer} gives ninety days' notice to ${ceo.forms[1]}.`,
        (n: number) => `${n}. Governing law. This Agreement is governed by the law of England and Wales, and the courts of London have exclusive jurisdiction.`,
    ];
    const filler = () => `The parties record that the obligations above apply to every shipment handled under Annex ${pick(random, ['A', 'B', 'C', 'D'])}, as amended from time to time by written agreement.`;
    const out: string[] = [];
    let clause = 1;
    for (let p = 1; p <= pages; p++) {
        const lines: string[] = [`SERVICES AGREEMENT between ${supplier} and ${customer} -- page ${p} of ${pages}`];
        if (p === 1) {
            lines.push(
                `This Services Agreement is made on ${day(10)} between ${supplier}, of 14 Quayside Road, Aberdeen AB11 5PW, represented by its Chief Executive ${ceo.forms[0]}, and ${customer}, of 900 Harbor Boulevard, Oakland, CA 94607, represented by its General Counsel ${counsel.forms[0]}.`,
                `${witness.forms[0]} witnesses this Agreement. Notices go to ${notices.forms[0]}.`,
            );
        } else if (p === pages) {
            lines.push(
                `IN WITNESS WHEREOF the parties have signed this Agreement on the date first written above.`,
                `Signed for ${supplier} by ${ceo.forms[0]}, Chief Executive.`,
                `Signed for ${customer} by ${counsel.forms[0]}, General Counsel.`,
                `Witnessed by ${witness.forms[0]}. Copy to ${notices.forms[0]}.`,
            );
        } else {
            for (let k = 0; k < 4; k++) lines.push(clauses[(clause - 1) % clauses.length]!(clause++));
            if (p === Math.ceil(pages / 2)) lines.push(`Schedule Q, the ${SENTINEL} schedule, lists the spare parts held at each port.`);
            if (p % 3 === 0) lines.push(`${witness.forms[1]} confirmed the figures in this section with ${ceo.forms[1]}.`);
        }
        out.push(filled(lines, 2_400, filler));
    }
    return { kind: 'contract', sourceDoc: sourceDocOf('contract', pages, run), pages: out, persons, organizations: [supplier, customer], values, sentinel: SENTINEL };
}

function statement(pages: number, random: () => number, run: number): WrittenDocument {
    const holder: PersonInDocument = { name: 'Eleanor Vance', forms: ['Eleanor Vance', 'Ms. Vance', 'E. Vance'] };
    const payee: PersonInDocument = { name: 'Julian Okafor', forms: ['Julian Okafor'] };
    const manager: PersonInDocument = { name: 'Rafael Dominguez', forms: ['Rafael Dominguez'] };
    const iban = 'GB29 NWBK 6016 1331 9268 19';
    const account = '31926819';
    const merchants = ['INKWELL STATIONERS', 'NOVATERRA FOODS', 'Harbourside Pharmacy', 'KESTREL AIRWAYS', 'Maple & Thistle Bakery', 'Corvane Utilities'];
    const values = [iban, account, 'e.vance@example.test', '+44 20 7946 0958'];
    let balance = 1_250_000;
    let date = 0;
    const out: string[] = [];
    for (let p = 1; p <= pages; p++) {
        const lines: string[] = [
            `NORTHWOLD BANK -- Statement of account -- page ${p} of ${pages}`,
            `Account holder: ${p === 1 || p === pages ? holder.forms[0] : pick(random, holder.forms)}    IBAN: ${iban}    Account: ${account}    Sort code: 60-16-13`,
        ];
        if (p === 1) lines.push(`Dear ${holder.forms[1]}, this statement covers your current account. Your branch is 27 Market Street, Leeds LS1 6DT; call +44 20 7946 0958 or write to e.vance@example.test.`);
        lines.push('Date | Description | Amount | Balance');
        for (let k = 0; k < 24; k++) {
            date += 1 + Math.floor(random() * 2);
            const transfer = random() < 0.12;
            const cents = 500 + Math.floor(random() * 7_500);
            const description = transfer ? `Transfer to ${payee.forms[0]}` : `Card payment ${pick(random, merchants)}`;
            balance -= cents;
            lines.push(`${day(date)} | ${description} | -${money(cents)} | ${money(balance)}`);
        }
        if (p % 3 === 0) { balance += 320_000; lines.push(`${day(date)} | Salary from Corvane Analytics plc | +${money(320_000)} | ${money(balance)}`); }
        if (p === Math.ceil(pages / 2)) lines.push(`Note: the ${SENTINEL} reference on a card payment is the merchant's own terminal label.`);
        if (p === pages) lines.push(`Closing balance for ${holder.forms[0]}: ${money(balance)}. Your relationship manager is ${manager.forms[0]}; ${payee.forms[0]} is a saved payee.`);
        out.push(lines.join('\n'));
    }
    return {
        kind: 'statement', sourceDoc: sourceDocOf('statement', pages, run), pages: out, persons: [holder, payee, manager],
        organizations: ['NORTHWOLD BANK', 'Corvane Analytics plc', ...merchants], values, sentinel: SENTINEL,
    };
}

function report(pages: number, random: () => number, run: number): WrittenDocument {
    const company = 'Corvane Analytics plc';
    const rival = 'Lumen Ridge Ltd';
    const persons: PersonInDocument[] = [
        { name: 'Isabella Fairweather', forms: ['Isabella Fairweather', 'Ms. Fairweather'] },
        { name: 'Kenji Watanabe', forms: ['Kenji Watanabe', 'Mr. Watanabe'] },
        { name: 'Amara Nwosu', forms: ['Amara Nwosu', 'Dr. Nwosu'] },
    ];
    const [ceo, cfo, analyst] = persons as [PersonInDocument, PersonInDocument, PersonInDocument];
    const cities = ['Leeds', 'Rotterdam', 'Osaka', 'Toronto', 'Lyon', 'Melbourne'];
    const values = ['investors@corvane.example', '+44 113 496 0716'];
    const out: string[] = [];
    for (let p = 1; p <= pages; p++) {
        const lines: string[] = [`${company} -- Quarterly report, third quarter 2026 -- page ${p} of ${pages}`];
        if (p === 1) {
            lines.push(`Prepared by ${analyst.forms[0]} for the board, with ${ceo.forms[0]} (Chief Executive) and ${cfo.forms[0]} (Chief Financial Officer). Questions to investors@corvane.example or +44 113 496 0716.`);
        } else if (p === pages) {
            lines.push(`Approved by ${ceo.forms[0]} and ${cfo.forms[0]}. Prepared by ${analyst.forms[0]}.`, `${company} files this report with the regulator in London.`);
        } else {
            lines.push(`Revenue by region, in thousands of dollars (section ${p}):`, 'Region | Q1 | Q2 | Q3 | Headcount');
            for (const city of cities) {
                const base = 1_000 + Math.floor(random() * 9_000);
                lines.push(`${city} | ${base} | ${base + Math.floor(random() * 400)} | ${base + Math.floor(random() * 800)} | ${20 + Math.floor(random() * 300)}`);
            }
            lines.push(`${cfo.forms[1]} notes that ${rival} cut its prices in ${pick(random, cities)} this quarter; ${ceo.forms[1]} expects margins to hold at ${(20 + random() * 5).toFixed(1)}%.`);
            if (p % 4 === 0) lines.push(`${analyst.forms[1]} revised the forecast for ${pick(random, cities)} after the regional review.`);
            if (p === Math.ceil(pages / 2)) lines.push(`The ${SENTINEL} index in the table above is an internal weighting, not a market figure.`);
        }
        out.push(filled(lines, 1_800, () => `Figures are unaudited and rounded; the totals of section ${p} may differ by one from the sum of their rows.`));
    }
    return { kind: 'report', sourceDoc: sourceDocOf('report', pages, run), pages: out, persons, organizations: [company, rival], values, sentinel: SENTINEL };
}

/** A document of `kind` and `pages` pages, the same pages at every call; `run` changes its id alone, so that its runs in one project are as many documents. */
export function writeDocument(kind: DocumentKind, pages: number, run = 0): WrittenDocument {
    if (!Number.isSafeInteger(pages) || pages < 2) throw new RangeError('a document of two pages at least: its first and its last');
    const random = seeded(({ contract: 101, statement: 202, report: 303 })[kind] * 1_000 + pages);
    return kind === 'contract' ? contract(pages, random, run) : kind === 'statement' ? statement(pages, random, run) : report(pages, random, run);
}
