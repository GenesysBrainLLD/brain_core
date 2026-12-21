// The cast of a document and how its members are written: a person or a company is drawn once, introduced in a full
// form, and referred to after (a first name, a surname, a title and a surname), as English prose does; and a small
// template language that the sentence banks of kinds.ts are written in.
//
// THE TEMPLATES. `{P1}` writes person 1 (introduced at its first use, referred to after), `{P1:first}` a form named,
// `{P1's}` with a possessive. `{O1}` a company, `{EMAIL:P1}` that person's e-mail, `{AMOUNT}`, `{DATE}`... (the table
// in token()). Everything else is text. A token that plants a negative names it in the document's phenomena, so that
// the scorer can count the spurious predictions of every document that holds one.

import type { DocumentBuilder, Part } from './builder.ts';
import {
    GENERATIONAL_SUFFIXES, JOB_TITLES, LEGAL_FORMS, MONTH_NAMES, NEUTRAL_FIRST, ORG_STEMS, ORG_TRADES, ORIGINS, PAYMENT_METHODS,
    PLACE_NAMES, SR_JOB_TITLES, TITLES, WORD_NAMES, inventedName, type Gender, type Title,
} from './names.ts';
import { CITIES, COUNTRIES, REGIONS, placeParts } from './places.ts';
import type { Prng } from './prng.ts';
import {
    MAIL_DOMAINS, MONTHS, WEEKDAYS, address, amount, card, companyDomain, dateBetween, dateText, dob, domainMention,
    email, iban, ledger, nino, phone, postcode, roleEmail, routing, sortCode, ssn, sum, ukAccount, ukAddress, ukPhone, ukVat,
    usAccount, usAddress, usPhone, type Currency,
} from './values.ts';

export type Person = {
    readonly first: string;
    readonly last: string;
    readonly middle: string | null;
    readonly gender: Gender;
    readonly origin: string;
    readonly suffix: string | null;
    readonly title: Title;
    readonly tags: readonly string[];
    introduced: boolean;
    emailAddress: string | null;
    phoneNumber: string | null;
    domain: string | null;
};

export type Org = {
    readonly core: string;
    readonly words: readonly string[];
    readonly legal: readonly string[];
    readonly comma: boolean;
    readonly domain: string;
    introduced: boolean;
};

export type OrgShape = 'stem-trade' | 'stem' | 'partners' | 'surname-trade' | 'university' | 'bank';

export type PersonForm = 'full' | 'first' | 'last' | 'title' | 'inv' | 'sig' | 'intro' | 'greet' | 'initial' | 'ref' | 'statement';
export type OrgForm = 'full' | 'core' | 'short' | 'auto';

/** Whether a text is fit for the corpus; the generator passes the gates' own scanners (generate.ts). */
export type Acceptor = (text: string) => boolean;

const ORIGIN_WEIGHTS = ORIGINS.map((o) => [o, o.weight] as const);

export class Scene {
    readonly r: Prng;
    readonly b: DocumentBuilder;
    readonly accept: Acceptor;
    readonly people: Person[] = [];
    readonly orgs: Org[] = [];
    readonly #usedFirst = new Set<string>();
    readonly #usedLast = new Set<string>();
    readonly #usedStems = new Set<string>();

    constructor(r: Prng, b: DocumentBuilder, accept: Acceptor) {
        this.r = r;
        this.b = b;
        this.accept = accept;
    }

    // ------------------------------------------------------------ the cast

    newPerson(options: { gender?: Gender; plain?: boolean; suffix?: boolean } = {}): Person {
        const r = this.r;
        for (let attempt = 0; ; attempt++) {
            const tags: string[] = [];
            let gender: Gender = options.gender ?? r.weighted<Gender>([['f', 47], ['m', 47], ['x', 6]]);
            const invented = !options.plain && r.chance(0.04);
            const originEntry = r.weighted(ORIGIN_WEIGHTS);
            const origin = invented ? 'invented' : originEntry.origin;
            let first: string;
            const special = options.plain ? 1 : r.next() / 2 ** 32;
            if (special < 0.06) {
                const [name, g] = r.pick(WORD_NAMES);
                first = name;
                gender = g;
                tags.push('name-also-word');
            } else if (special < 0.09) {
                const [name, g] = r.pick(MONTH_NAMES);
                first = name;
                gender = g;
                tags.push('name-also-month');
            } else if (special < 0.12) {
                const [name, g] = r.pick(PLACE_NAMES);
                first = name;
                gender = g;
                tags.push('name-also-place');
            } else if (invented && r.chance(0.08)) {
                // The invented name the NER's window lessons put across a cut (ner/windows.test.ts).
                first = 'Zorabel';
            } else if (invented) {
                first = inventedName(r, this.accept);
            } else if (gender === 'x') {
                first = r.pick(NEUTRAL_FIRST);
            } else {
                first = r.pick(gender === 'f' ? originEntry.female : originEntry.male);
            }
            const last = first === 'Zorabel' ? 'Nuvvik' : invented ? inventedName(r, this.accept) : r.pick(originEntry.surnames);
            if (invented) tags.push('invented-name');
            if (attempt < 50 && (this.#usedFirst.has(first) || this.#usedLast.has(last) || first === last)) continue;
            this.#usedFirst.add(first);
            this.#usedLast.add(last);
            const middle = r.chance(0.18) ? r.pick(originEntry.male.concat(originEntry.female)) : null;
            const suffix = (options.suffix ?? (gender === 'm' ? r.chance(0.15) : r.chance(0.02))) ? suffixText(r) : null;
            const titles = TITLES.filter((t) => t.genders.includes(gender));
            const title = r.pick(titles);
            if (/[-]/.test(first + last)) tags.push('hyphenated-name');
            if (/'/.test(first + last)) tags.push('apostrophe-name');
            if (/^(de|del|de la|van|van den|van der|von|bin|al|el|ap|dela) /i.test(last) || /^(Al|El)-/.test(last)) tags.push('surname-particle');
            if (/[^\x00-\x7f]/.test(first + last + (middle ?? ''))) tags.push('diacritics');
            tags.push(`origin-${origin}`);
            const p: Person = { first, last, middle, gender, origin, suffix, title, tags, introduced: false, emailAddress: null, phoneNumber: null, domain: null };
            this.people.push(p);
            return p;
        }
    }

    newOrg(options: { legal?: boolean; shape?: OrgShape } = {}): Org {
        const r = this.r;
        for (let attempt = 0; ; attempt++) {
            // A university only when asked for (a CV's education): a company of every other text is no university.
            const shape = options.shape ?? r.weighted<OrgShape>([
                ['stem-trade', 54], ['stem', 19], ['partners', 10], ['surname-trade', 10], ['bank', 7]]);
            let words: string[];
            const stem = r.pick(ORG_STEMS);
            if (shape === 'stem-trade') words = [stem, ...r.pick(ORG_TRADES).split(' ')];
            else if (shape === 'stem') words = [stem];
            else if (shape === 'partners') words = [r.pick(r.pick(ORIGINS).surnames), '&', r.pick(r.pick(ORIGINS).surnames)];
            else if (shape === 'surname-trade') words = [r.pick(ORIGINS[0].surnames), ...r.pick(ORG_TRADES).split(' ')];
            else if (shape === 'university') words = ['University', 'of', r.pick(['Leeds', 'Bristol', 'Glasgow', 'Manchester', 'Exeter', 'York', 'Denver', 'Oregon', 'Utah', 'Kent'])];
            else words = [stem, 'Bank'];
            if (words.some((w) => w.includes(' '))) words = words.flatMap((w) => w.split(' '));
            const key = words.slice(0, 1).join(' ');
            if (attempt < 50 && this.#usedStems.has(key)) continue;
            this.#usedStems.add(key);
            const core = words.join(' ');
            const hasLegal = shape !== 'university' && (options.legal ?? r.chance(shape === 'partners' ? 0.9 : 0.72));
            const legal = hasLegal ? (shape === 'partners' ? [r.pick(['LLP', 'LLP', 'Ltd', 'LLC'])] : r.weighted(LEGAL_FORMS)) : [];
            const comma = legal.length === 1 && ['Inc.', 'Inc', 'LLC', 'Ltd', 'Ltd.', 'L.L.C.'].includes(legal[0]) && r.chance(0.12);
            const o: Org = { core, words, legal, comma, domain: companyDomain(r, words.filter((w) => w !== '&' && w !== 'of' && w !== 'University')), introduced: false };
            this.orgs.push(o);
            return o;
        }
    }

    // ------------------------------------------------------------ mentions

    person(p: Person, form: PersonForm = 'ref', possessive = false): void {
        const r = this.r;
        const b = this.b;
        let chosen: PersonForm = form;
        if (form === 'ref') chosen = p.introduced ? r.weighted<PersonForm>([['first', 4], ['last', 2], ['title', 2], ['full', 2]]) : 'intro';
        if (form === 'intro') chosen = 'intro';
        const wasIntroduced = p.introduced;
        const full = `${p.first} ${p.last}`;
        const parts: Part[] = [];
        const tags = new Set<string>(p.tags);
        const titleParts = (allowGlue: boolean): Part[] => {
            const t = titleText(r, p.title);
            if (t.text !== `${p.title.word}.` && p.title.dotted) tags.add('title-undotted');
            if (t.cased) tags.add('title-case');
            tags.add('title');
            if (allowGlue && t.text.endsWith('.') && r.chance(0.12)) {
                tags.add('title-glued');
                return [{ text: t.text, role: 'title' }];
            }
            return [{ text: t.text, role: 'title' }, { text: ' ', role: 'gap' }];
        };
        const suffixParts = (): Part[] => {
            if (p.suffix === null) return [];
            tags.add('suffix');
            if (r.chance(0.45)) {
                tags.add('suffix-comma');
                return [{ text: ', ', role: 'gap' }, { text: p.suffix, role: 'suffix' }];
            }
            return [{ text: ' ', role: 'gap' }, { text: p.suffix, role: 'suffix' }];
        };
        switch (chosen) {
            case 'intro': {
                const shape = r.weighted<'plain' | 'title' | 'middle' | 'title-middle'>([['plain', 6], ['title', 3], ['middle', 1], ['title-middle', 1]]);
                if (shape === 'title' || shape === 'title-middle') parts.push(...titleParts(true));
                const middle = (shape === 'middle' || shape === 'title-middle') && p.middle !== null;
                if (middle) tags.add('middle-initial');
                parts.push({ text: middle ? `${p.first} ${p.middle?.charAt(0)}. ${p.last}` : full, role: 'core' });
                parts.push(...suffixParts());
                break;
            }
            case 'full':
                parts.push({ text: full, role: 'core' });
                break;
            case 'sig':
                parts.push({ text: p.middle !== null && r.chance(0.3) ? `${p.first} ${p.middle.charAt(0)}. ${p.last}` : full, role: 'core' });
                parts.push(...suffixParts());
                break;
            case 'first':
                parts.push({ text: p.first, role: 'core' });
                tags.add(wasIntroduced ? 'partial-first-name' : 'first-name-only');
                break;
            case 'last':
                parts.push({ text: p.last, role: 'core' });
                tags.add(wasIntroduced ? 'partial-surname' : 'surname-only');
                break;
            case 'title':
            case 'greet': {
                if (chosen === 'greet' && r.chance(0.55)) {
                    parts.push({ text: p.first, role: 'core' });
                    tags.add(wasIntroduced ? 'partial-first-name' : 'first-name-only');
                    break;
                }
                parts.push(...titleParts(true));
                if (p.title.withSurname) {
                    parts.push({ text: p.last, role: 'core' });
                    tags.add('partial-title-surname');
                } else {
                    parts.push({ text: full, role: 'core' });
                }
                break;
            }
            case 'inv':
                parts.push({ text: `${p.last}, ${p.first}`, role: 'core' });
                tags.add('inverted-name');
                break;
            case 'initial':
                parts.push({ text: `${p.first.charAt(0)}. ${p.last}`, role: 'core' });
                tags.add('initials');
                break;
            case 'statement': {
                const titled = p.title.withSurname && r.chance(0.7);
                if (titled) parts.push({ text: p.title.word, role: 'title' }, { text: ' ', role: 'gap' });
                parts.push({ text: `${p.first.charAt(0)} ${p.middle !== null && r.chance(0.4) ? `${p.middle.charAt(0)} ` : ''}${p.last}`, role: 'core' });
                if (titled) tags.add('title');
                tags.add('initials');
                break;
            }
        }
        b.name('PERSON', parts);
        if (possessive) {
            b.text(/s$/i.test(parts[parts.length - 1].text) && r.chance(0.5) ? "'" : "'s");
            tags.add('possessive');
        }
        for (const t of tags) b.phenomenon(t);
        p.introduced = true;
    }

    org(o: Org, form: OrgForm = 'auto', possessive = false): void {
        const r = this.r;
        let chosen = form;
        if (form === 'auto') chosen = o.introduced ? r.weighted<OrgForm>([['core', 4], ['full', 3], ['short', 2]]) : 'full';
        if (chosen === 'short' && o.words.length < 2) chosen = 'core';
        if (chosen === 'short' && (o.words[0] === 'University' || o.words[1] === '&')) chosen = 'core';
        const parts: Part[] = [{ text: chosen === 'short' ? o.words[0] : o.core, role: 'core' }];
        if (chosen === 'full' && o.legal.length > 0) {
            this.b.phenomenon('legal-form');
            if (o.legal.length > 1) this.b.phenomenon('legal-form-double');
            if (o.comma) this.b.phenomenon('legal-form-comma');
            o.legal.forEach((l, i) => parts.push({ text: i === 0 && o.comma ? ', ' : ' ', role: 'gap' }, { text: l, role: 'legal' }));
        }
        if (chosen === 'short' || (chosen === 'core' && o.introduced && o.legal.length > 0)) this.b.phenomenon('partial-org');
        this.b.name('ORGANIZATION', parts);
        if (possessive) {
            this.b.text("'s");
            this.b.phenomenon('possessive');
        }
        o.introduced = true;
    }

    place(kind: 'city' | 'country' | 'region' | 'any' = 'any'): void {
        const r = this.r;
        const k = kind === 'any' ? r.weighted<'city' | 'country' | 'region'>([['city', 6], ['country', 3], ['region', 2]]) : kind;
        const raw = r.pick(k === 'city' ? CITIES : k === 'country' ? COUNTRIES : REGIONS);
        const { article, name } = placeParts(raw);
        this.b.text(article);
        this.b.entity('LOCATION', name);
        if (PLACE_NAMES.some(([n]) => n === name)) this.b.phenomenon('place-also-name');
        if (/[^\x00-\x7f]/.test(name)) this.b.phenomenon('diacritics');
    }

    emailOf(p: Person): string {
        if (p.emailAddress === null) {
            const domain = p.domain ?? this.r.pick(MAIL_DOMAINS);
            p.emailAddress = email(this.r, p.first, p.last, domain, this.accept);
        }
        return p.emailAddress;
    }

    phoneOf(p: Person): string {
        if (p.phoneNumber === null) p.phoneNumber = phone(this.r);
        return p.phoneNumber;
    }

    /** A sum of money as a ledger writes it, of the value given: invoices add up. */
    money(value: number, currency: Currency): void {
        this.b.entity('AMOUNT', ledger(value, currency));
    }

    /** The person works at the company: an e-mail at its domain from now on. */
    employ(p: Person, o: Org): void {
        p.domain = o.domain;
    }

    // ------------------------------------------------------------ the template language

    /** Writes a template; `cast` names the P1..Pn and O1..On it refers to. */
    say(template: string, cast: Readonly<Record<string, Person | Org>> = {}): void {
        const token = /\{([A-Z][A-Z0-9]*)(?::([A-Za-z0-9-]+))?('s)?\}/g;
        let at = 0;
        for (const m of template.matchAll(token)) {
            this.b.text(template.slice(at, m.index));
            this.token(m[1], m[2], m[3] !== undefined, cast);
            at = m.index + m[0].length;
        }
        this.b.text(template.slice(at));
        if (/\{|\}/.test(template.replace(token, ''))) throw new Error(`scene: a brace that is no token in ${JSON.stringify(template)}`);
    }

    token(name: string, arg: string | undefined, possessive: boolean, cast: Readonly<Record<string, Person | Org>>): void {
        const r = this.r;
        const b = this.b;
        const bound = cast[name];
        if (/^P[0-9]+$/.test(name)) {
            if (bound === undefined || !('first' in bound)) throw new Error(`scene: no person ${name}`);
            this.person(bound, (arg ?? 'ref') as PersonForm, possessive);
            return;
        }
        if (/^O[0-9]+$/.test(name)) {
            if (bound === undefined || !('core' in bound)) throw new Error(`scene: no company ${name}`);
            this.org(bound, (arg ?? 'auto') as OrgForm, possessive);
            return;
        }
        if (possessive) throw new Error(`scene: a possessive of ${name}`);
        const of = arg === undefined ? undefined : cast[arg];
        switch (name) {
            case 'EMAIL':
                if (of !== undefined && 'first' in of) b.entity('EMAIL', this.emailOf(of));
                else if (of !== undefined && 'core' in of) b.entity('EMAIL', roleEmail(r, of.domain));
                else b.entity('EMAIL', roleEmail(r, r.pick(MAIL_DOMAINS)));
                return;
            case 'PHONE':
                if (of !== undefined && 'first' in of) b.entity('PHONE', this.phoneOf(of));
                else b.entity('PHONE', arg === 'us' ? usPhone(r) : arg === 'uk' ? ukPhone(r) : phone(r));
                return;
            case 'AMOUNT': {
                const opts = (arg ?? '').split('-');
                const currency = opts.includes('usd') ? 'USD' : opts.includes('gbp') ? 'GBP' : opts.includes('eur') ? 'EUR' : undefined;
                const scale = opts.includes('small') ? 'small' : opts.includes('medium') ? 'medium' : opts.includes('large') ? 'large' : undefined;
                const value = amount(r, currency, scale, opts.includes('ledger') ? 'ledger' : 'prose');
                if (/ (dollars|pounds|euros)$/.test(value)) b.phenomenon('amount-word');
                if (/ (bucks|quid)$/.test(value)) b.phenomenon('amount-slang');
                if (/^[A-Z]{3} |[0-9] [A-Z]{3}$/.test(value)) b.phenomenon('amount-code');
                b.entity('AMOUNT', value);
                return;
            }
            case 'SUM':
                b.entity('AMOUNT', sum(r, arg === 'large' ? 'large' : arg === 'small' ? 'small' : 'medium', false));
                b.phenomenon('bare-sum');
                return;
            case 'ADDR': {
                const multi = arg === 'ml' || arg === 'ml-uk' || arg === 'ml-us';
                const value = arg === 'uk' || arg === 'ml-uk' ? ukAddress(r, multi) : arg === 'us' || arg === 'ml-us' ? usAddress(r, multi) : address(r, multi);
                if (multi) b.phenomenon('multi-line-address');
                if (/^(Flat|Unit) |, (Apt|Suite|Unit|#)/m.test(value)) b.phenomenon('address-unit');
                b.entity('ADDRESS', value);
                return;
            }
            case 'POSTCODE':
                b.entity('ADDRESS', postcode(r));
                b.phenomenon('postcode-alone');
                return;
            case 'IBAN':
                b.entity('IDENTIFIER', iban(r, arg === 'gb' ? 'GB' : undefined), 'iban');
                return;
            case 'SSN':
                b.entity('IDENTIFIER', ssn(r), 'ssn');
                return;
            case 'NINO':
                b.entity('IDENTIFIER', nino(r), 'nino');
                return;
            case 'VAT':
                b.entity('IDENTIFIER', ukVat(r), 'vat');
                return;
            case 'ROUTING':
                b.entity('IDENTIFIER', routing(r), 'routing');
                return;
            case 'SORT':
                b.entity('IDENTIFIER', sortCode(r), 'sortcode');
                return;
            case 'ACCT':
                b.entity('IDENTIFIER', arg === 'us' ? usAccount(r) : ukAccount(r), 'account');
                return;
            case 'CARD':
                b.entity('CARD', card(r));
                return;
            case 'LAST4':
                b.text(r.pick(['4242', '1111', '4444', '0005', '1117', '5100', '1881', '3222']));
                b.phenomenon('neg-card-last-four');
                return;
            case 'DOMAIN': {
                const o = of !== undefined && 'core' in of ? of : this.orgs.length > 0 ? r.pick(this.orgs) : this.newOrg();
                b.entity('DOMAIN', domainMention(r, o.domain));
                if (o.domain.endsWith('.co.uk')) b.phenomenon('domain-co-uk');
                return;
            }
            case 'URL': {
                const o = of !== undefined && 'core' in of ? of : this.orgs.length > 0 ? r.pick(this.orgs) : this.newOrg();
                b.text('https://');
                b.entity('DOMAIN', r.chance(0.5) ? `portal.${o.domain}` : `www.${o.domain}`);
                b.text(r.pick(['/login', '/account/settings', '/help/billing', '/orders', '/support/new']));
                b.phenomenon('domain-in-url');
                return;
            }
            case 'LOC':
                this.place(arg === 'city' ? 'city' : arg === 'country' ? 'country' : arg === 'region' ? 'region' : 'any');
                return;
            case 'DOB':
                b.entity('DOB', dob(r));
                b.phenomenon('dob');
                return;
            case 'DATE': {
                const v = dateBetween(r, 2019, 2026);
                const text = dateText(r, v, arg === 'named' ? 'named' : arg === 'numeric' ? 'numeric' : undefined);
                b.text(text);
                b.phenomenon('neg-date');
                if (/April|May|June|August/.test(text)) b.phenomenon('neg-month-weekday-name');
                return;
            }
            case 'MONTH': {
                const m = arg === 'name' ? r.pick(['April', 'May', 'June', 'August']) : r.pick(MONTHS);
                b.text(m);
                b.phenomenon(['April', 'May', 'June', 'August'].includes(m) ? 'neg-month-weekday-name' : 'neg-date');
                return;
            }
            case 'WEEKDAY':
                b.text(r.pick(WEEKDAYS));
                b.phenomenon('neg-month-weekday-name');
                return;
            case 'YEAR':
                b.text(String(r.between(2019, 2026)));
                return;
            case 'ORDER':
                b.text(r.weighted<string>([[`#${r.digits(6)}`, 3], [`#A-${r.digits(6)}`, 2], [`no. ${r.digits(6)}`, 2], [`ORD-${r.digits(5)}`, 1]]));
                b.phenomenon('neg-store-order-number');
                return;
            case 'STORE':
                b.text(r.weighted<string>([[`${r.between(10, 9999)}`, 3], [`#${r.between(10, 9999)}`, 2], [`${r.digits(4)}`, 1]]));
                b.phenomenon('neg-store-order-number');
                return;
            case 'TICKET':
                b.text(r.weighted<string>([[`${r.digits(5)}`, 2], [`SR-${r.digits(6)}`, 1], [`CS${r.digits(7)}`, 1]]));
                b.phenomenon('neg-store-order-number');
                return;
            case 'INVOICE':
                b.text(r.weighted<string>([[`INV-${r.between(2021, 2026)}-${r.digits(4)}`, 3], [`${r.digits(6)}`, 1], [`INV${r.digits(5)}`, 1]]));
                b.phenomenon('neg-store-order-number');
                return;
            case 'JOB':
                b.text(r.pick(JOB_TITLES));
                b.phenomenon('neg-job-title');
                return;
            case 'SRJOB':
                b.text(r.pick(SR_JOB_TITLES));
                b.phenomenon('neg-sr-job-title', 'neg-job-title');
                return;
            case 'PAY':
                b.text(r.pick(PAYMENT_METHODS));
                b.phenomenon('neg-payment-method');
                return;
            case 'N':
                b.text(String(r.between(2, 40)));
                b.phenomenon('neg-quantity');
                return;
            case 'PCT':
                b.text(`${r.between(2, 35)}${r.chance(0.3) ? `.${r.between(1, 9)}` : ''}%`);
                b.phenomenon('neg-quantity');
                return;
            case 'DAYS':
                b.text(`${r.between(2, 90)} ${r.chance(0.8) ? 'days' : 'working days'}`);
                b.phenomenon('neg-quantity');
                return;
            default:
                throw new Error(`scene: no token ${name}`);
        }
    }
}

function titleText(r: Prng, t: Title): { readonly text: string; readonly cased: boolean } {
    const dotted = t.dotted && r.chance(0.6);
    const word = `${t.word}${dotted ? '.' : ''}`;
    const variant = r.weighted<'as' | 'upper' | 'lower'>([['as', 20], ['upper', 1], ['lower', 1]]);
    return { text: variant === 'upper' ? word.toUpperCase() : variant === 'lower' ? word.toLowerCase() : word, cased: variant !== 'as' };
}

function suffixText(r: Prng): string {
    const s = r.weighted(GENERATIONAL_SUFFIXES.map((x) => [x, x.word === 'Jr' ? 5 : x.word === 'Sr' ? 3 : x.word === 'II' ? 2 : 1] as const));
    return s.dotted && r.chance(0.7) ? `${s.word}.` : s.word;
}
