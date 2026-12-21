// The kinds of document the corpus holds, each a writer over a Scene, and how many pairs of each: e-mails, chat in
// lowercase, bank and card statements with uppercase lines, invoices, CVs and HR forms, meeting notes, letters, support
// tickets, news, contact lists, the fixed texts of proof1 (writeProof), and the long and very long kinds (threads, reports,
// multi-page statements) dense with entities, so that wherever a window of the NER is cut it crosses some.
//
// A template that plants a negative names it, in a leading [[...]] or through its token (scene.ts), so a document's
// phenomena say what it holds. The sentences are written here for the corpus, none taken from anywhere.

import type { CaseMode } from './builder.ts';
import type { Org, Person, Scene } from './scene.ts';
import { MONTHS, type Currency } from './values.ts';

export type KindSpec = {
    readonly kind: string;
    /** Documents come in pairs, one per split, drawn with the same variant: this many pairs. */
    readonly pairs: number;
    readonly mode: (pair: number) => CaseMode;
    readonly write: (s: Scene, pair: number) => void;
};

type Cast = Record<string, Person | Org>;

/** A template, with an optional leading [[phenomenon,...]] it plants. */
function say(s: Scene, template: string, cast: Cast = {}): void {
    const m = /^\[\[([a-z0-9,-]+)\]\]/.exec(template);
    if (m !== null) {
        for (const p of m[1].split(',')) s.b.phenomenon(p);
        template = template.slice(m[0].length);
    }
    s.say(template, cast);
}

function some(s: Scene, bank: readonly string[], min: number, max: number, cast: Cast, sep = ' '): void {
    const picked = s.r.sample(bank, Math.min(bank.length, s.r.between(min, max)));
    picked.forEach((t, i) => {
        if (i > 0) s.b.text(sep);
        say(s, t, cast);
    });
}

const WORD_USES: Readonly<Record<string, readonly string[]>> = {
    Will: ['[[neg-word-also-name]]We will confirm the figures by {WEEKDAY}.', '[[neg-sentence-start-word]]Will you check the totals again?'],
    May: ['[[neg-word-also-name]]We may need another week.', '[[neg-sentence-start-word]]May I ask for an update?',
        '[[neg-month-weekday-name]]The audit is due in May.'],
    June: ['[[neg-month-weekday-name]]The review is planned for June.', '[[neg-month-weekday-name]]June was a slow month for sales.'],
    Bill: ['[[neg-word-also-name]]The bill for the repairs came to {AMOUNT:medium}.', '[[neg-sentence-start-word]]Bill the client at the end of the month.'],
    Mark: ['[[neg-word-also-name]]Please mark the invoice as paid.', '[[neg-sentence-start-word]]Mark it as urgent, please.'],
    Rose: ['[[neg-word-also-name]]Costs rose by {PCT} over the quarter.', '[[neg-sentence-start-word]]Rose bushes line the front of the office.'],
    Grace: ['[[neg-word-also-name]]There is a grace period of {DAYS} on late payments.', '[[neg-sentence-start-word]]Grace periods apply to every renewal.'],
    Hope: ['[[neg-word-also-name]]I hope this helps.', '[[neg-sentence-start-word]]Hope you are well.'],
};

/**
 * For each person of the document whose first name is also a word, a month or a place, the other use of the same word,
 * in the same document: `lead` is written before each (a space in prose, a line break in a list).
 */
function otherUses(s: Scene, lead = ' '): void {
    for (const p of s.people) {
        const w = p.first;
        const bank = WORD_USES[w];
        if (p.tags.includes('name-also-word') && bank !== undefined) {
            s.b.text(lead);
            say(s, s.r.pick(bank));
        } else if (p.tags.includes('name-also-month')) {
            s.b.text(lead);
            say(s, s.r.pick([`[[neg-month-weekday-name]]The next review is in ${w}.`, `[[neg-month-weekday-name]]Figures for ${w} are attached.`]));
        } else if (p.tags.includes('name-also-place')) {
            s.b.text(`${lead}The team also has an office in `);
            s.b.entity('LOCATION', w);
            s.b.text('.');
            s.b.phenomenon('place-also-name');
        }
    }
}

// ---------------------------------------------------------------- sentence banks

const BUSINESS = [
    'Thank you for your call on {WEEKDAY}. As discussed, {O2} has agreed to the revised fee of {AMOUNT}.',
    'Please find attached the signed agreement between {O1} and {O2}.',
    '{P3} from our {LOC:city} office will join the call on {DATE}.',
    'Could you send the updated figures to {EMAIL:P3} before the end of the week?',
    'I have copied {P3:first}, who looks after the {O2:core} account.',
    '[[neg-year-beside-payment]]The payment of {AMOUNT} was received on {DATE} and has been allocated to invoice {INVOICE}.',
    'If you have any questions, call me on {PHONE:P1} or reply to this e-mail.',
    'We are moving to {ADDR} from {DATE}; please update your records.',
    '{P3:title} asked whether the contract could be signed in {LOC:city} rather than {LOC:city}.',
    '[[neg-year-beside-payment]]Our records show that order {ORDER} was paid via {PAY} on {DATE}.',
    'I spoke with {P3:first} this morning, and the budget of {AMOUNT:large} is confirmed.',
    'The quote from {O2} came in at {AMOUNT}, which is {PCT} above what we agreed.',
    '[[neg-sentence-start-word]]Hope you had a good weekend.',
    'I will be out of the office until {DATE}; {P3} can help in the meantime on {PHONE}.',
    'You can also reach the team at {EMAIL:O1} or on our website, {DOMAIN:O1}.',
    "{P3's} flight to {LOC:city} lands in the morning, so the meeting moves to the afternoon.",
    'Please transfer the deposit of {AMOUNT} to IBAN {IBAN}, quoting {ORDER}.',
    'For the transfer, the sort code is {SORT} and the account number is {ACCT}.',
    '[[neg-sentence-start-word]]Mark the invoice as paid once the transfer clears.',
    'Let me know if a grace period of {DAYS} works for {O2:core}.',
    '{P2:first}, could you confirm that {O2:core} still trades from {ADDR}?',
    'The courier will deliver the samples to {P3:full} at {ADDR}.',
    '{P3} ({JOB}) has replaced {P4} as our contact at {O2:core}.',
    "{O2's} new office in {LOC:city} opens on {DATE}.",
    'The refund of {AMOUNT} will go back to the card ending {LAST4}.',
    'Our accounts team ({EMAIL:O1}) will issue a credit note for {AMOUNT}.',
    'The figures for {MONTH} show a balance of {AMOUNT} outstanding.',
    'I met {P3:first} and {P4:first} in {LOC:city} last week to go through the {O2:core} proposal.',
    '{P4:title} will chair the session; dial in on {PHONE:uk} or {PHONE:us}.',
    'The renewal is due on {DATE}, and the fee rises to {AMOUNT} a year.',
    'Send the original documents to {P4:full}, {ADDR}.',
    'The new starter, {P4:intro}, can be reached on {PHONE:P4} from {WEEKDAY}.',
    '{P3:full}, {SRJOB} at {O2:core}, will sign on their side.',
    'The courier needs the postcode, {POSTCODE}, to book the slot.',
];

const CHAT = [
    'hey {P2:first}, did {O1:short} send the invoice yet?',
    'yes, {AMOUNT:small} due {WEEKDAY}',
    "can you send me {P3:first's} number? i think it's {PHONE}",
    'my new address is {ADDR}',
    "i paid with my card {CARD}, hope that's ok",
    '[[neg-sentence-start-word]]will do',
    '{P2:first} that is exactly what {P3:first} said lol',
    'meeting with {P3} at {O1} in {LOC:city} on {DATE}',
    'send it to {EMAIL:P3}',
    'the deposit is {AMOUNT:medium}, they want it by {MONTH}',
    'did you see the email from {P3:title}?',
    '{P3:first} is moving to {LOC:city} in {MONTH:name}',
    '[[neg-sentence-start-word]]may i borrow your charger tomorrow',
    'their website is {DOMAIN:O1}',
    'account no {ACCT} sort code {SORT} for the rent',
    'rent is {SUM} a month now',
    'ok so {O1:core} wants {AMOUNT:medium} upfront??',
    'call {P3:first} on {PHONE:P3} if the parcel does not turn up',
    '[[neg-sentence-start-word]]hope the trip to {LOC} went well',
    '{P2:first} are you still at {O1:short}',
    'i think {P3:last} quit last week',
    'the bill was {AMOUNT:small} split between four of us',
    'paid via {PAY} just now',
    'got a text from {P4} asking about {O2:core}',
    'order {ORDER} still not here',
    'my card ending {LAST4} got declined at the {LOC:city} store',
    "{P3:first's} birthday is next {WEEKDAY}, born {DOB}",
    'grace period ends on {DATE}',
    'new number is {PHONE}, old one is dead',
    'their office is at {ADDR} if you want to drop it off',
    'can you send me {AMOUNT:usd-small} for the tickets',
    '{P4:first} says the {LOC:city} flat is {AMOUNT:gbp-medium} a month',
    'postcode is {POSTCODE} if the driver asks',
];

const NEWS = [
    '{O1} said on {WEEKDAY} it would open a new office in {LOC:city}, creating {N} jobs.',
    'Chief executive {P1} told reporters the deal with {O2} was worth {AMOUNT:large}.',
    '{P2:title}, an analyst at {O2}, said the move was expected.',
    'Shares of {O1:core} rose {PCT} in early trading in {LOC:city}.',
    'The company, founded in {LOC:city}, now employs staff in {LOC:country} and {LOC:country}.',
    "{P1:last} said {O1:core}'s revenue reached {AMOUNT:large} last year.",
    '{O2} declined to comment, according to a spokesperson.',
    'Regulators in {LOC:country} are reviewing the merger of {O1:core} and {O2:core}.',
    '{P3}, who founded {O3} in {LOC:city}, will join the board.',
    'The new plant in {LOC:region} is due to open in {MONTH}.',
    '{P3:full} has led the group since it moved to {LOC:city}.',
    'Analysts at {O3} expect a further investment of {AMOUNT:large} next year.',
    '[[neg-sentence-start-word]]Will the plan survive the vote? {P2:last} thinks it will.',
    '{O3:core} confirmed the sale of its {LOC:city} site to {O2:core} for {AMOUNT:large}.',
    '{P4:title} of {O4} called the findings a turning point.',
    '[[neg-legal-form-alone]]The Ltd that held the lease was dissolved in {YEAR}.',
    'More information is published on {DOMAIN:O1}.',
    '[[neg-sentence-start-word]]Grace periods for small suppliers will be extended, {P1:last} added.',
    "{P4:last}'s report, published in {LOC:city}, found that {PCT} of suppliers were paid late.",
    '{P2:full}, {SRJOB} at {O2:core}, said the figures were in line with forecasts.',
];

const MEETING_LINES = [
    '{P1:first} opened the meeting and welcomed {P2:title}.',
    '{P2:first} presented the {MONTH} figures: revenue of {AMOUNT:large} against a target of {AMOUNT:large}.',
    '{P3:last} raised the delay at the {LOC:city} warehouse.',
    'Action: {P3:first} to send the revised forecast to {P4:last} by {WEEKDAY}.',
    'Action: {P4:first} to call {O2:core} about the overdue invoice {INVOICE} ({AMOUNT}).',
    '{P5} joined late from {LOC:city}.',
    '{P1:first} and {P5:first} will meet {O2:core} in {LOC:city} on {DATE}.',
    'The budget for the {LOC:city} launch was approved at {AMOUNT:large}.',
    "{P2:first's} team will take over the {O3:core} account from {P4:first}.",
    'Next meeting: {DATE}, chaired by {P2:title}.',
    '[[neg-sentence-start-word]]Will the minutes go out this week? {P3:first} says they will.',
    'Decision: the contract with {O3} is renewed for {N} months.',
    '{P4:title} noted that {O3:core} has moved to {ADDR}.',
    'Questions to {EMAIL:P2} before {WEEKDAY}.',
    'Action: {P5:last} to book the {LOC:city} venue for {DATE}.',
];

const TICKET_LINES = [
    'I was charged twice for order {ORDER} on my card {CARD}.',
    'My account e-mail is {EMAIL:P1} and my phone number is {PHONE:P1}.',
    'The parcel was meant to go to {ADDR}, but tracking says it went to {LOC:city}.',
    '[[neg-year-beside-payment]]I paid {AMOUNT:small} via {PAY} on {DATE} and the order still shows as unpaid.',
    'Can you refund the {AMOUNT:small} to the card ending {LAST4}?',
    'I tried to log in at {URL:O1} and it says my account is locked.',
    'Store {STORE} in {LOC:city} told me to contact you.',
    'Please update my billing address to {ADDR}.',
    'My partner {P3} placed the order using {EMAIL:P3}.',
    'The invoice from {O1} lists {AMOUNT:medium} but the quote said {AMOUNT:medium}.',
    'I have been a customer since {YEAR} and this has never happened before.',
    'You can call me back on {PHONE} after 5pm.',
    'The card I used was {CARD}, expiry next year.',
    'The delivery postcode is {POSTCODE}, not the one on the label.',
];

const TICKET_REPLIES = [
    'Thank you for contacting {O1:core} support. I have refunded {AMOUNT:small} to your card; it can take {DAYS} to appear.',
    'I can see order {ORDER} on our side; I have asked our {LOC:city} team to check the delivery.',
    'I have updated the address on your account to {ADDR}.',
    'For security, I have sent a reset link to {EMAIL:P1}.',
    '{P4:first} from our billing team will call you on {PHONE:P1} today.',
    'The duplicate charge of {AMOUNT:small} has been reversed.',
    'Please do not send full card numbers by e-mail; I have removed it from the ticket.',
];

const REPORT = [
    '{O1} reported revenue of {AMOUNT:large} for the year, up {PCT} on the year before.',
    'The {LOC:city} office, led by {P1}, closed {N} new contracts, the largest with {O2} for {AMOUNT:large}.',
    '{P2:title} reviewed the accounts of {O2:core} and found an unpaid balance of {AMOUNT}.',
    'Payments to {O3} were made to the account {ACCT} (sort code {SORT}), and from {DATE} to IBAN {IBAN}.',
    '{P3}, the new {JOB}, joined from {O3:core} in {LOC:city}; reach {P3:first} at {EMAIL:P3} or {PHONE:P3}.',
    "{P1:last}'s team moved to {ADDR} on {DATE}.",
    'A claim of {AMOUNT} from {P4} ({EMAIL:P4}) is still open with {O4}.',
    'The supplier list was updated: {O4:core} ({DOMAIN:O4}) replaces {O3:core} from {MONTH}.',
    'Card {CARD}, issued to {P4:last}, was cancelled after a disputed charge of {AMOUNT:small} in {LOC:city}.',
    'Staff records for {P2:inv} and {P5:inv} were corrected: dates of birth {DOB} and {DOB}.',
    '{P5} ({JOB}) visited {LOC:country} and {LOC:country} to meet {O5:core} and {O4:core}.',
    'Our US entity banks with routing number {ROUTING}, account {ACCT:us}; its tax adviser is {O5}.',
    'The UK entity is registered for VAT under {VAT}, at {ADDR:uk}.',
    '[[neg-year-beside-payment]]The final payment for {YEAR} was made in {MONTH}, as agreed with {O2:core}.',
    '{P2:first} and {P3:first} will present the findings in {LOC:city} on {DATE}.',
    'The helpline on {PHONE:uk} took {N} calls about {O1:core} in {MONTH}.',
    'Employee {P5:full}, SSN {SSN}, was moved to the payroll of {O5:core}.',
    'NI number {NINO} belongs to {P6}, who transferred from the {LOC:city} branch.',
    '[[neg-sentence-start-word]]Hope remains that {O2:core} will settle before {DATE}.',
    'Customer {P6:title} disputed {AMOUNT:small} charged by {O3:core} at its {LOC:city} store {STORE}.',
    'The lease at {ADDR} costs {SUM:large} a year; {O4:core} pays it quarterly.',
    '{P6:first} confirmed the {LOC:city} supplier, {O5:core}, can be paid via {PAY}.',
];

// ---------------------------------------------------------------- the kinds

const GREETINGS = ['Dear {P2:title},', 'Hi {P2:first},', 'Hello {P2:first},', 'Dear {P2:greet},', 'Good morning {P2:first},'];
const CLOSINGS = ['Best regards,', 'Kind regards,', 'Many thanks,', 'Thanks,', 'Cheers,', 'Best,', 'Warm regards,', 'All the best,'];

function emailBody(s: Scene, cast: Cast, min: number, max: number): void {
    const r = s.r;
    s.b.phenomenon('neg-greeting-closing');
    if (r.chance(0.12)) {
        say(s, r.pick(['Dear Sir or Madam,', 'Dear Sirs,', 'Dear Madam,']));
        s.b.phenomenon('neg-title-alone');
    } else {
        say(s, r.pick(GREETINGS), cast);
    }
    s.b.text('\n\n');
    some(s, BUSINESS, min, max, cast);
    otherUses(s);
    s.b.text('\n\n');
    say(s, r.pick(CLOSINGS));
    s.b.text('\n');
    say(s, '{P1:sig}', cast);
    if (r.chance(0.6)) {
        s.b.text('\n');
        say(s, r.chance(0.15) ? '{SRJOB}' : '{JOB}');
    }
    s.b.text('\n');
    say(s, '{O1}', cast);
    if (r.chance(0.5)) say(s, '\nTel: {PHONE:P1}', cast);
    if (r.chance(0.4)) say(s, '\n{EMAIL:P1}', cast);
    if (r.chance(0.4)) say(s, '\n{DOMAIN:O1}', cast);
    s.b.text('\n');
}

function writeEmail(s: Scene): void {
    const p1 = s.newPerson();
    const p2 = s.newPerson();
    const o1 = s.newOrg();
    s.employ(p1, o1);
    const cast: Cast = { P1: p1, P2: p2, P3: s.newPerson(), P4: s.newPerson(), O1: o1, O2: s.newOrg() };
    if (s.r.chance(0.5)) say(s, 'Subject: {O2:core} and the {LOC:city} contract\n\n', cast);
    emailBody(s, cast, 2, 5);
}

function writeChat(s: Scene): void {
    const r = s.r;
    const people = [s.newPerson(), s.newPerson(), s.newPerson(), s.newPerson()];
    const cast: Cast = { P1: people[0], P2: people[1], P3: people[2], P4: people[3], O1: s.newOrg(), O2: s.newOrg() };
    s.b.phenomenon('lowercase');
    const lines = r.between(5, 12);
    let minute = r.between(0, 600);
    for (let i = 0; i < lines; i++) {
        minute += r.between(0, 7);
        const speaker = people[r.int(2)];
        s.b.text(`[${String(Math.floor(minute / 60) + 8).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}] `);
        s.person(speaker, 'first');
        s.b.text(': ');
        const other = speaker === people[0] ? people[1] : people[0];
        say(s, r.pick(CHAT), { ...cast, P2: other });
        s.b.text('\n');
    }
    otherUses(s, '\n');
    s.b.text('\n');
}

const STMT_MONTHS = MONTHS.map((m) => m.slice(0, 3).toUpperCase());

function statementDate(s: Scene, y: number, m: number, d: number): void {
    const two = (n: number): string => String(n).padStart(2, '0');
    s.b.text(s.r.weighted<string>([[`${two(d)} ${STMT_MONTHS[m - 1]} ${y}`, 5], [`${two(d)}${STMT_MONTHS[m - 1]}${String(y).slice(2)}`, 2],
        [`${two(d)}/${two(m)}/${y}`, 3], [`${y}-${two(m)}-${two(d)}`, 1]]));
    s.b.phenomenon('neg-date', 'neg-year-beside-payment');
}

const UK_TX = [
    'CARD PAYMENT TO {O} STORE {STORE} {LOC:city}', 'DIRECT DEBIT {O}', 'FASTER PAYMENT FROM {P:statement} REF RENT {MONTH} {YEAR}',
    'STANDING ORDER TO {P:statement}', 'SALARY {O}', 'ATM WITHDRAWAL {LOC:city}', 'PAYPAL *{O:short}', 'INTEREST PAID',
    'COUNCIL TAX PAYMENT {YEAR}', 'TRANSFER TO SAVINGS {ACCT}', 'CARD PAYMENT {O} {LOC:city}', 'BANK GIRO CREDIT {O}',
    'CONTACTLESS {O:short} {LOC:city}', 'REFUND FROM {O}',
];
const US_TX = [
    'POS PURCHASE {O} {STORE} {LOC:city}', 'ACH DEBIT {O}', 'ZELLE PAYMENT FROM {P:statement}', 'CHECK {STORE}', 'PAYROLL {O}',
    'ATM WITHDRAWAL {LOC:city}', 'VENMO PAYMENT {P:statement}', 'ONLINE TRANSFER TO SAVINGS {ACCT:us}', 'DEBIT CARD PURCHASE {O:short}',
    'MORTGAGE PAYMENT {O} {YEAR}', 'INTEREST CREDIT',
];

function transaction(s: Scene, us: boolean, y: number, m: number, merchants: readonly Org[], payees: readonly Person[]): void {
    const r = s.r;
    const template = r.pick(us ? US_TX : UK_TX);
    const currency: Currency = us ? 'USD' : 'GBP';
    statementDate(s, y, m, r.between(1, 28));
    s.b.text('  ');
    if (/PAYPAL|VENMO|ZELLE/.test(template)) s.b.phenomenon('neg-payment-method');
    if (/\{YEAR\}/.test(template)) s.b.phenomenon('neg-year-beside-payment');
    say(s, template.replace(/\{O(:[a-z]+)?\}/g, '{O1$1}').replace(/\{P(:[a-z]+)?\}/g, '{P1$1}'), { O1: r.pick(merchants), P1: r.pick(payees) });
    s.b.text('   ');
    say(s, `{AMOUNT:${currency.toLowerCase()}-ledger}`);
    if (r.chance(0.5)) {
        s.b.text('   ');
        say(s, `{AMOUNT:${currency.toLowerCase()}-ledger}`);
    }
    s.b.text('\n');
}

function statementHeader(s: Scene, holder: Person, bank: Org, us: boolean): void {
    s.b.cased('upper', () => {
        say(s, '{O1}\n', { O1: bank });
        s.b.text(s.r.pick(['STATEMENT OF ACCOUNT', 'CURRENT ACCOUNT STATEMENT', 'ACCOUNT STATEMENT']));
        s.b.text('\n');
        s.person(holder, 'statement');
        s.b.text('\n');
        say(s, us ? '{ADDR:ml-us}' : '{ADDR:ml-uk}');
        s.b.text('\n');
        if (us) say(s, 'ROUTING NUMBER {ROUTING}   ACCOUNT NUMBER {ACCT:us}\n');
        else say(s, 'SORT CODE {SORT}   ACCOUNT NUMBER {ACCT}\nIBAN {IBAN:gb}\n');
    });
}

/** A statement of one page, or of as many pages as reach `minLength`; its merchants and payees come back, as a real statement's do. */
function writeStatement(s: Scene, minLength: number | null): void {
    const r = s.r;
    const us = r.chance(0.4);
    const holder = s.newPerson({ plain: true });
    const bank = s.newOrg({ legal: true, shape: 'bank' });
    const merchants = Array.from({ length: minLength === null ? r.between(5, 9) : r.between(10, 16) }, () => s.newOrg());
    const payees = Array.from({ length: minLength === null ? r.between(1, 3) : r.between(3, 6) }, () => s.newPerson({ plain: true }));
    s.b.phenomenon('uppercase-lines');
    const y = r.between(2021, 2026);
    let m = r.between(1, 12);
    for (let page = 1; page === 1 || (minLength !== null && s.b.length < minLength); page++) {
        statementHeader(s, holder, bank, us);
        s.b.cased('upper', () => {
            s.b.text(minLength !== null ? `PAGE ${page}\n` : '\n');
            s.b.text('DATE         DESCRIPTION                                  PAID OUT     BALANCE\n');
            const lines = minLength !== null ? r.between(26, 34) : r.between(12, 22);
            for (let i = 0; i < lines; i++) transaction(s, us, y, m, merchants, payees);
            s.b.text('CLOSING BALANCE   ');
            say(s, us ? '{AMOUNT:usd-ledger}' : '{AMOUNT:gbp-ledger}');
            s.b.text('\n\n');
        });
        m = (m % 12) + 1;
    }
    say(s, r.pick([
        'Questions about this statement? Call {PHONE} or write to {EMAIL:O1}.\n',
        'Thank you for banking with {O1:core}. Lost cards: {PHONE}.\n',
        'Visit {DOMAIN:O1} to see your statements online.\n',
    ]), { O1: bank });
}

function writeCardStatement(s: Scene): void {
    const r = s.r;
    const holder = s.newPerson({ plain: true });
    const issuer = s.newOrg({ legal: true, shape: r.chance(0.5) ? 'bank' : 'stem' });
    const merchants = Array.from({ length: r.between(5, 10) }, () => s.newOrg());
    s.b.phenomenon('uppercase-lines');
    const us = r.chance(0.5);
    const cur = us ? 'usd' : 'gbp';
    s.b.cased('upper', () => {
        say(s, '{O1} CARD SERVICES\n', { O1: issuer });
        s.person(holder, 'statement');
        s.b.text('\n');
        say(s, us ? '{ADDR:ml-us}\n' : '{ADDR:ml-uk}\n');
        if (r.chance(0.6)) say(s, 'CARD NUMBER {CARD}\n');
        else say(s, 'CARD ENDING {LAST4}\n');
        say(s, `CREDIT LIMIT {AMOUNT:${cur}-ledger}   MINIMUM PAYMENT {AMOUNT:${cur}-ledger}\n`);
        s.b.text('PAYMENT DUE ');
        say(s, '{DATE:numeric}\n\n');
        const y = r.between(2021, 2026);
        const m = r.between(1, 12);
        const lines = r.between(10, 20);
        for (let i = 0; i < lines; i++) {
            statementDate(s, y, m, r.between(1, 28));
            s.b.text('  ');
            say(s, r.pick(['{O1} {LOC:city}', '{O1:short} {LOC:city}', '{O1}', 'PAYPAL *{O1:short}']), { O1: r.pick(merchants) });
            s.b.text('   ');
            say(s, r.chance(0.12) ? '{AMOUNT:eur-ledger}' : `{AMOUNT:${cur}-ledger}`);
            s.b.text('\n');
        }
        s.b.text('PAYMENT RECEIVED - THANK YOU   ');
        say(s, `{AMOUNT:${cur}-ledger}\n`);
    });
    say(s, '\nTo dispute a transaction call {PHONE} quoting your card number.\n');
}

function writeInvoice(s: Scene): void {
    const r = s.r;
    const seller = s.newOrg({ legal: true });
    const buyer = s.newOrg();
    const contact = s.newPerson();
    const sellerPerson = s.newPerson();
    s.employ(sellerPerson, seller);
    const cast: Cast = { O1: seller, O2: buyer, P1: contact, P2: sellerPerson };
    const us = r.chance(0.4);
    const currency: Currency = us ? 'USD' : r.chance(0.85) ? 'GBP' : 'EUR';
    say(s, 'INVOICE\n\n{O1}\n', cast);
    say(s, us ? '{ADDR:ml-us}\n' : '{ADDR:ml-uk}\n');
    if (!us) say(s, 'VAT Reg No: {VAT}\n');
    say(s, 'Invoice No: {INVOICE}   Date: {DATE}   Due: {DATE}\n\nBill to:\n{P1:full}\n{O2}\n', cast);
    say(s, us ? '{ADDR:ml-us}\n\n' : '{ADDR:ml-uk}\n\n');
    s.b.text('Description                         Qty   Unit price     Total\n');
    const items = ['Consulting services', 'Software licence', 'Support plan', 'Training day', 'Hardware', 'Delivery', 'Design work', 'Annual audit'];
    let subtotal = 0;
    for (const item of r.sample(items, r.between(2, 5))) {
        const qty = r.between(1, 24);
        const unit = r.between(1_500, 120_000) / 100;
        s.b.text(`${item.padEnd(36)}${String(qty).padEnd(6)}`);
        s.money(unit, currency);
        s.b.text('   ');
        s.money(qty * unit, currency);
        s.b.text('\n');
        subtotal += Math.round(qty * unit * 100) / 100;
    }
    s.b.phenomenon('neg-quantity');
    const rate = us ? 0.08 : 0.2;
    const tax = Math.round(subtotal * rate * 100) / 100;
    s.b.text('\nSubtotal: ');
    s.money(subtotal, currency);
    s.b.text(us ? '\nSales tax at 8%: ' : '\nVAT at 20%: ');
    s.money(tax, currency);
    s.b.text('\nTotal due: ');
    s.money(subtotal + tax, currency);
    s.b.text('\n\n');
    if (us) say(s, 'Pay by ACH to {O1:core}, routing number {ROUTING}, account {ACCT:us}.\n', cast);
    else say(s, 'Pay by bank transfer to {O1:core}: sort code {SORT}, account number {ACCT}, IBAN {IBAN:gb}.\n', cast);
    if (r.chance(0.3)) say(s, 'Card payments are accepted via {PAY}; we never ask for your card number by e-mail.\n');
    say(s, r.pick(['Questions: {P2} on {PHONE:P2} or {EMAIL:P2}.\n', 'Questions: {EMAIL:O1} or {PHONE}.\n']), cast);
    if (r.chance(0.6)) say(s, '{DOMAIN:O1}\n', cast);
}

function writeCv(s: Scene): void {
    const r = s.r;
    const p = s.newPerson();
    const cast: Cast = { P1: p, P2: s.newPerson(), O1: s.newOrg(), O2: s.newOrg(), O3: s.newOrg({ shape: 'university' }) };
    say(s, '{P1:full}\n', cast);
    say(s, r.pick(['{ADDR} | {PHONE:P1} | {EMAIL:P1}\n', '{ADDR:ml}\n{PHONE:P1}\n{EMAIL:P1}\n']), cast);
    if (r.chance(0.7)) say(s, r.pick(['Date of birth: {DOB}\n', 'DOB: {DOB}\n', 'Born {DOB} in {LOC:city}\n']));
    if (r.chance(0.3)) say(s, r.pick(['National Insurance number: {NINO}\n', 'SSN: {SSN}\n']));
    say(s, '\nPROFILE\n');
    say(s, '{JOB} with experience at {O1:core} and {O2:core}, based in {LOC:city}.\n\nEXPERIENCE\n', cast);
    const joined = r.between(2016, 2025);
    const before = joined - r.between(1, 6);
    say(s, `{JOB}, {O1}, {LOC:city} ({MONTH} ${joined} to present)\n`, cast);
    say(s, '- Managed a budget of {AMOUNT:large} and a team of {N}.\n- Reported to {P2}.\n', cast);
    say(s, `{JOB}, {O2}, {LOC:city} ({MONTH} ${before} to {MONTH} ${joined})\n`, cast);
    say(s, '- Led the move of the {LOC:city} office to {ADDR}.\n\nEDUCATION\n', cast);
    say(s, `${r.pick(['BSc Economics', 'BA History', 'MSc Data Science', 'MBA', 'BEng Civil Engineering', 'LLB Law'])}, {O3}, {YEAR}\n\n`, cast);
    say(s, 'REFERENCES\n{P2:full}, {JOB}, {O1:core}: {EMAIL:P2}\n', cast);
}

function writeHrForm(s: Scene): void {
    const r = s.r;
    const p = s.newPerson();
    const cast: Cast = { P1: p, P2: s.newPerson(), P3: s.newPerson(), O1: s.newOrg() };
    const us = r.chance(0.4);
    say(s, r.pick(['NEW STARTER FORM\n\n', 'EMPLOYEE DETAILS\n\n', 'Personal details form\n\n']));
    s.b.text('Title: ');
    s.b.text(r.pick(['Mr', 'Mrs', 'Ms', 'Miss', 'Mx', 'Dr']));
    s.b.phenomenon('neg-title-alone');
    say(s, '\nFirst name: {P1:first}\nSurname: {P1:last}\n', cast);
    say(s, 'Date of birth: {DOB}\n');
    say(s, us ? 'Social Security number: {SSN}\n' : 'National Insurance number: {NINO}\n');
    say(s, us ? 'Home address: {ADDR:us}\n' : 'Home address: {ADDR:uk}\n');
    if (!us && r.chance(0.5)) say(s, 'Previous postcode: {POSTCODE}\n');
    say(s, us ? 'Mobile: {PHONE:us}\n' : 'Mobile: {PHONE:uk}\n');
    say(s, 'Personal e-mail: {EMAIL:P1}\n', cast);
    say(s, `Emergency contact: {P2:full} (${r.pick(['partner', 'mother', 'father', 'sister', 'brother', 'friend'])}), {PHONE}\n`, cast);
    say(s, us ? 'Bank: routing {ROUTING}, account {ACCT:us}\n' : 'Bank: sort code {SORT}, account number {ACCT}\n');
    say(s, 'Start date: {DATE}\nJob title: {JOB}\nLine manager: {P3}\nEmployer: {O1}\n', cast);
    if (r.chance(0.4)) say(s, 'Salary: {SUM:large} a year\n');
    s.b.text('Signed: ');
    say(s, '{P1:sig}\n', cast);
}

function writeMeetingNotes(s: Scene): void {
    const r = s.r;
    const people = Array.from({ length: 6 }, () => s.newPerson());
    const cast: Cast = { P1: people[0], P2: people[1], P3: people[2], P4: people[3], P5: people[4], P6: people[5], O1: s.newOrg(), O2: s.newOrg(), O3: s.newOrg() };
    say(s, `${r.pick(['Meeting notes', 'Minutes', 'Notes of the weekly call', 'Board meeting minutes'])}: {O1}, {DATE}\n\n`, cast);
    s.b.text('Attendees: ');
    const forms = people.slice(0, 5).map(() => r.pick(['full', 'title', 'inv', 'full', 'intro'] as const));
    // A list that holds an inverted name ("Kang, Ji-yeon") is kept apart by semicolons, as a reader could not split it otherwise.
    const separator = forms.includes('inv') || r.chance(0.3) ? '; ' : ', ';
    people.slice(0, 5).forEach((p, i) => {
        if (i > 0) s.b.text(separator);
        s.person(p, forms[i]);
        if (r.chance(0.3)) say(s, ' ({O2:core})', cast);
    });
    s.b.text('\nApologies: ');
    s.person(people[5], 'intro');
    s.b.text('\n\n');
    const lines = r.sample(MEETING_LINES, r.between(5, 9));
    lines.forEach((l, i) => {
        s.b.text(`${i + 1}. `);
        say(s, l, cast);
        s.b.text('\n');
    });
    otherUses(s, '\nNote: ');
    s.b.text('\n');
}

function writeLetter(s: Scene): void {
    const r = s.r;
    const sender = s.newPerson({ suffix: r.chance(0.3) });
    const recipient = s.newPerson();
    const o = s.newOrg();
    s.employ(sender, o);
    const cast: Cast = { P1: sender, P2: recipient, P3: s.newPerson(), P4: s.newPerson(), O1: o, O2: s.newOrg() };
    say(s, '{O1}\n{ADDR:ml}\n\n{DATE:named}\n\n', cast);
    say(s, '{P2:intro}\n{ADDR:ml}\n\n', cast);
    s.b.phenomenon('neg-greeting-closing');
    if (r.chance(0.2)) {
        say(s, 'Dear Sir or Madam,\n\n');
        s.b.phenomenon('neg-title-alone');
    } else {
        say(s, 'Dear {P2:title},\n\n', cast);
    }
    say(s, `Re: ${r.pick(['your account', 'the lease at the property', 'your recent application', 'the outstanding balance'])}\n\n`);
    some(s, BUSINESS, 3, 5, cast);
    otherUses(s);
    s.b.text('\n\n');
    say(s, r.pick(['Yours sincerely,', 'Yours faithfully,', 'With best wishes,']));
    s.b.text('\n\n');
    say(s, '{P1:sig}\n', cast);
    say(s, r.chance(0.2) ? '{SRJOB}\n' : '{JOB}\n');
}

function writeTicket(s: Scene, lower: boolean): void {
    const r = s.r;
    const customer = s.newPerson();
    const agent = s.newPerson();
    const o = s.newOrg();
    const cast: Cast = { P1: customer, P2: agent, P3: s.newPerson(), P4: s.newPerson(), O1: o };
    if (lower) s.b.phenomenon('lowercase');
    say(s, `Ticket #{TICKET}: ${r.pick(['Double charge', 'Parcel not delivered', 'Cannot log in', 'Refund request', 'Change of address', 'Wrong invoice'])}\n`, cast);
    say(s, 'From: {P1:full} <{EMAIL:P1}>\nPriority: ', cast);
    s.b.text(r.pick(['High', 'Normal', 'Low']));
    s.b.text('\n\n');
    say(s, r.pick(['Hi,', 'Hello,', 'Hi there,', 'To whom it may concern,']));
    s.b.text(' ');
    s.b.phenomenon('neg-greeting-closing');
    some(s, TICKET_LINES, 2, 4, cast);
    s.b.text('\n');
    say(s, '{P1:sig}\n\n', cast);
    say(s, 'Reply from {P2:first} ({O1:core} support):\n', cast);
    some(s, TICKET_REPLIES, 1, 3, cast);
    otherUses(s);
    s.b.text('\n');
}

function writeNews(s: Scene): void {
    const r = s.r;
    const cast: Cast = { P1: s.newPerson(), P2: s.newPerson(), P3: s.newPerson(), P4: s.newPerson(), O1: s.newOrg(), O2: s.newOrg(), O3: s.newOrg(), O4: s.newOrg() };
    say(s, `{O1:core} ${r.pick(['to expand in', 'opens office in', 'agrees deal in', 'cuts jobs in'])} {LOC:city}\n\n`, cast);
    say(s, '{LOC:city}, {DATE:named}. ', cast);
    some(s, NEWS, 4, 8, cast);
    otherUses(s);
    s.b.text('\n');
}

function writeContactList(s: Scene): void {
    const r = s.r;
    const n = r.between(5, 10);
    if (r.chance(0.5)) {
        s.b.text('Name | Company | E-mail | Phone | City\n');
        for (let i = 0; i < n; i++) {
            const p = s.newPerson();
            const o = s.newOrg();
            s.employ(p, o);
            say(s, `{P1:${r.pick(['full', 'inv', 'full', 'intro'])}} | {O1} | {EMAIL:P1} | {PHONE:P1} | {LOC:city}\n`, { P1: p, O1: o });
        }
    } else {
        for (let i = 0; i < n; i++) {
            const p = s.newPerson();
            const o = s.newOrg();
            s.employ(p, o);
            say(s, r.chance(0.2) ? '{P1:full}, {SRJOB}\n{O1}\n{EMAIL:P1}\n{PHONE:P1}\n' : '{P1:intro}\n{JOB}, {O1}\n{EMAIL:P1}\n{PHONE:P1}\n', { P1: p, O1: o });
            if (r.chance(0.4)) say(s, '{ADDR}\n');
            if (r.chance(0.3)) say(s, '{DOMAIN:O1}\n', { O1: o });
            s.b.text('\n');
        }
    }
    s.b.text('\n');
}

/**
 * The kind proof1's texts in the test split, fixed, each a name written again in other forms: T2, T6, and T7 with a first name
 * alone after the full name. In dev, a twin of each with other names, so that the kind is split 50/50 like every other.
 */
export function writeProof(s: Scene, pair: number, split: 'dev' | 'test'): void {
    const b = s.b;
    const name = (text: string): void => {
        b.name('PERSON', [{ text, role: 'core' }]);
    };
    const which = pair % 3;
    if (split === 'test') {
        if (which === 0) {
            b.phenomenon('proof1-T2', 'partial-first-name');
            name('Alice Walker'); b.text(' met '); name('Bob Stone'); b.text('. Later '); name('Alice'); b.text(' called '); name('Bob');
            b.text(' about the '); b.entity('LOCATION', 'Paris'); b.text(' office.\n');
        } else if (which === 1) {
            b.phenomenon('proof1-T6', 'double-space', 'legal-form');
            name('ALICE WALKER'); b.text(', '); name('alice walker'); b.text(' and '); name('Alice  Walker'); b.text(' signed the ');
            b.name('ORGANIZATION', [{ text: 'Acme', role: 'core' }, { text: ' ', role: 'gap' }, { text: 'Corp', role: 'legal' }]);
            b.text(' contract.\n');
        } else {
            b.phenomenon('proof1-T7', 'partial-first-name', 'amount-word');
            name('Maria Bianchi'); b.text(' paid '); b.entity('AMOUNT', '1,250.75 euros'); b.text(' to '); name('Maria');
            b.text(' for the house at '); b.entity('ADDRESS', '10 Rome Road, London N1 9GU'); b.text('.\n');
        }
        return;
    }
    b.phenomenon('proof1-variant');
    if (which === 0) {
        b.phenomenon('proof1-T2', 'partial-first-name');
        name('Grace Lin'); b.text(' met '); name('Omar Haddad'); b.text('. Later '); name('Grace'); b.text(' called '); name('Omar');
        b.text(' about the '); b.entity('LOCATION', 'Leeds'); b.text(' office.\n');
    } else if (which === 1) {
        b.phenomenon('proof1-T6', 'double-space', 'legal-form');
        name('JUNE PARK'); b.text(', '); name('june park'); b.text(' and '); name('June  Park'); b.text(' signed the ');
        b.name('ORGANIZATION', [{ text: 'Halden', role: 'core' }, { text: ' ', role: 'gap' }, { text: 'Corp', role: 'legal' }]);
        b.text(' contract.\n');
    } else {
        b.phenomenon('proof1-T7', 'partial-first-name', 'amount-word');
        name('Daniel Okafor'); b.text(' paid '); b.entity('AMOUNT', '980.00 pounds'); b.text(' to '); name('Daniel');
        b.text(' for the flat at '); b.entity('ADDRESS', '12 Mill Lane, Leeds LS1 4AB'); b.text('.\n');
    }
}

function writeThread(s: Scene, minLength: number): void {
    const r = s.r;
    const people = Array.from({ length: r.between(4, 7) }, () => s.newPerson());
    const orgs = [s.newOrg(), s.newOrg(), s.newOrg()];
    people.forEach((p, i) => s.employ(p, orgs[i % 2]));
    let message = 0;
    while (s.b.length < minLength) {
        const from = people[message % people.length];
        const to = people[(message + 1 + r.int(people.length - 1)) % people.length];
        const others = r.sample(people.filter((p) => p !== from && p !== to), 2);
        const cast: Cast = { P1: from, P2: to, P3: others[0], P4: others[1], O1: orgs[message % 2], O2: orgs[(message + 1) % 2], O3: orgs[2] };
        say(s, 'From: {P1:full} <{EMAIL:P1}>\nTo: {P2:full} <{EMAIL:P2}>\nDate: {DATE}\n', cast);
        say(s, message === 0 ? 'Subject: {O2:core} renewal\n\n' : 'Subject: Re: {O2:core} renewal\n\n', cast);
        emailBody(s, cast, 3, 6);
        if (message > 0 && r.chance(0.5)) {
            say(s, '\n> On {DATE}, {P2:full} wrote:\n> ', cast);
            say(s, r.pick(BUSINESS), cast);
            s.b.text('\n');
        }
        s.b.text('\n');
        message++;
    }
}

function writeReport(s: Scene, minLength: number): void {
    const r = s.r;
    const people = Array.from({ length: 6 }, () => s.newPerson());
    const orgs = Array.from({ length: 5 }, () => s.newOrg());
    const cast: Cast = Object.fromEntries([...people.map((p, i) => [`P${i + 1}`, p]), ...orgs.map((o, i) => [`O${i + 1}`, o])]);
    say(s, `${r.pick(['Annual review', 'Quarterly report', 'Audit findings', 'Operations report'])}: {O1}\nPrepared by {P1:intro} for {P2:intro}, {DATE:named}\n\n`, cast);
    let section = 1;
    while (s.b.length < minLength) {
        say(s, `${section}. ${r.pick(['Finance', 'People', 'Suppliers', 'Customers', 'Offices', 'Risks', 'Payments', 'Contracts'])}\n\n`);
        some(s, REPORT, 4, 7, cast);
        s.b.text('\n\n');
        if (r.chance(0.4)) {
            s.b.text('Contact | E-mail | Phone\n');
            for (const p of r.sample(people, 3)) say(s, '{P1:full} | {EMAIL:P1} | {PHONE:P1}\n', { P1: p });
            s.b.text('\n');
        }
        section++;
    }
    otherUses(s, '\n');
    s.b.text('\n');
}

const lowered = (s: Scene): void => {
    if (s.b.mode === 'lower') s.b.phenomenon('lowercase');
};

export const KINDS: readonly KindSpec[] = [
    { kind: 'email', pairs: 40, mode: (k) => (k % 5 === 4 ? 'lower' : 'as-written'), write: (s) => { lowered(s); writeEmail(s); } },
    { kind: 'chat', pairs: 70, mode: () => 'lower', write: (s) => writeChat(s) },
    { kind: 'bank-statement', pairs: 30, mode: () => 'as-written', write: (s) => writeStatement(s, null) },
    { kind: 'card-statement', pairs: 25, mode: () => 'as-written', write: (s) => writeCardStatement(s) },
    { kind: 'invoice', pairs: 30, mode: () => 'as-written', write: (s) => writeInvoice(s) },
    { kind: 'cv', pairs: 20, mode: () => 'as-written', write: (s) => writeCv(s) },
    { kind: 'hr-form', pairs: 20, mode: () => 'as-written', write: (s) => writeHrForm(s) },
    { kind: 'meeting-notes', pairs: 30, mode: (k) => (k % 6 === 5 ? 'lower' : 'as-written'), write: (s) => { lowered(s); writeMeetingNotes(s); } },
    { kind: 'letter', pairs: 25, mode: () => 'as-written', write: (s) => writeLetter(s) },
    { kind: 'support-ticket', pairs: 35, mode: (k) => (k % 3 === 0 ? 'lower' : 'as-written'), write: (s) => writeTicket(s, s.b.mode === 'lower') },
    { kind: 'news', pairs: 30, mode: () => 'as-written', write: (s) => writeNews(s) },
    { kind: 'contact-list', pairs: 20, mode: () => 'as-written', write: (s) => writeContactList(s) },
    { kind: 'proof1', pairs: 3, mode: () => 'as-written', write: () => { throw new Error('kinds: proof1 is written by writeProof, with its split'); } },
    { kind: 'email-thread', pairs: 20, mode: () => 'as-written', write: (s) => writeThread(s, s.r.between(4_000, 8_000)) },
    { kind: 'report', pairs: 15, mode: () => 'as-written', write: (s) => writeReport(s, s.r.between(4_000, 8_000)) },
    { kind: 'multi-page-statement', pairs: 10, mode: () => 'as-written', write: (s) => writeStatement(s, s.r.between(12_000, 18_000)) },
    { kind: 'long-thread', pairs: 8, mode: () => 'as-written', write: (s) => writeThread(s, s.r.between(12_000, 18_000)) },
    { kind: 'long-report', pairs: 8, mode: () => 'as-written', write: (s) => writeReport(s, s.r.between(12_000, 18_000)) },
];
