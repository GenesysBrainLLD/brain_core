// The journey's fifth step: three documents in three languages, each written through a client of its own, followed through their three
// stages, and read back down to their words -- each page the one the run wrote but for what its tags stand for, each record in its unit and
// its unit's history, of the document it was drawn from, said by its unit as by itself, each person one entity whose passages are hers.

import { check, holdsWriting, sameJson, type Behind } from '../checks.ts';
import { asJson, listOf, texts, type Json } from '../contracts.ts';
import { AMOUNT, ENGLISH, GERMAN, PROFILE, SPANISH, type RehearsalDocument } from '../material.ts';
import type { Language, Own, Rehearsal, Step } from '../rehearsal.ts';
import { atRest, catalog, cliFeed, dataOf, feedRead, historyOf, jobEnded, jobHolds, pageRead, recordsOf, standsHolds, tool, typeOf, unitsOf } from './readings.ts';
import { saidBy } from './replies.ts';

export const LANGUAGES: ReadonlyArray<readonly [Language, RehearsalDocument]> = [['en', ENGLISH], ['de', GERMAN], ['es', SPANISH]];

/** Each document's write, by its client: what it answered of its one page, in the surface's names, and its job's end. */
const WRITERS: Readonly<Record<Language, { readonly by: string; write(r: Rehearsal, pages: readonly string[]): Promise<{ readonly pages: readonly Json[]; job(jobId: string): Promise<Json> }> }>> = {
    en: {
        by: 'the CLI',
        async write(r, pages) {
            const answered = r.ok(await r.key('writer', ['memories', 'ingest', '--document', r.json('english', { pages }), '--publish', '--space', r.need('alpha')]), 'the English document');
            return { pages: listOf(answered.pages), job: async (jobId) => r.ok(await r.key('writer', ['jobs', 'get', jobId, '--wait']), "the English document's job") };
        },
    },
    de: {
        by: 'the TypeScript SDK',
        async write(r, pages) {
            const key = await r.keyCredential('writer');
            const answered = r.value(await r.sdk.ingestDocument(key, { projectId: r.project, spaceId: r.need('alpha'), pages: [...pages], publishToSpace: true }), 'the German document');
            return { pages: listOf(answered.pages), job: (jobId) => jobEnded(r, "the German document's job", async () => r.value(await r.sdk.call(key, 'getJob', { projectId: r.project, jobId }), 'getJob')) };
        },
    },
    es: {
        by: 'the Python SDK',
        async write(r, pages) {
            const call = async (operation: string, input: Json) => r.value(await r.python.call(r.keyFile('writer'), operation, { project_id: r.project, ...input }), operation);
            const answered = await call('ingest_document', { space_id: r.need('alpha'), pages: [...pages], publish_to_space: true });
            return {
                pages: listOf(answered.pages).map((p) => ({ number: p.number, documentId: p.document_id, version: p.version, jobId: p.job_id, repeated: p.repeated })),
                job: (jobId) => jobEnded(r, "the Spanish document's job", () => call('getJob', { job_id: jobId })),
            };
        },
    },
};

export const DOCUMENTS: Step = {
    name: 'documents in three languages, through their three stages, read back',
    async run(r, checks) {
        for (const [language, document] of LANGUAGES) {
            const { by, write } = WRITERS[language];
            const { pages, job } = await write(r, document.pages);
            const [page = {}] = pages;
            const written = r.wrote('alpha', page, { app: 'writer' }, document.pages[0] as string);
            r.made.documents[language] = written;
            const ended = await job(written.jobId);
            checks.push(check(`the ${document.language} document, written through ${by}, has its first stage`, {
                'its one page': pages.length === 1 && page.number === 1, 'its first version': page.version === 1, 'not a repeat': page.repeated === false, ...jobHolds(ended, written), 'something written': Number(asJson(ended.outcome).written) > 0,
            }, { page, state: ended.state, outcome: ended.outcome }));
        }
        const documents = LANGUAGES.map(([language]) => r.document(language));
        checks.push(check('three documents, each of its own', { 'three ids': new Set(documents.map((d) => d.documentId)).size === LANGUAGES.length }, documents.map((d) => d.documentId)));
        const items = await atRest(r, 'writer', 'alpha', documents);
        const { items: given } = await feedRead(cliFeed(r, 'reader', 'alpha'));
        const types = await catalog(r);
        checks.push(check('the catalog of types reads, each type by its name', { 'types there': types.length > 0, 'each version once': new Set(types.map((t) => `${String(t.name)} ${String(t.version)}`)).size === types.length }, types.map((t) => t.name)));
        for (const [language, document] of LANGUAGES) await pageHolds(r, checks, language, document);
        const before = await pageRead(r, r.need('beforeNote'), 'the note written before the profile changed');
        checks.push(check(`the ${PROFILE.category} written before the profile changed stays behind its tag: unset, the profile masks it`, {
            'the note as written': before.behind !== null, 'its address behind a tag': before.behind?.find((b) => b.writing === PROFILE.before)?.tag.startsWith('[EMAIL_') === true,
        }, before.text));
        const stated: Stated[] = [];
        for (const [language, document] of LANGUAGES) {
            const written = r.document(language);
            const item = items.get(written.documentId);
            const typeIds = texts(item?.typeIds).map(String);
            checks.push(check(`the ${document.language} document stands in the feed, its three stages done`, {
                ...standsHolds(r, item, written, 'alpha'), "by the writer's app": item?.writer === r.need('app_writer'), 'given to another app that reads the Space': given.has(written.documentId),
                'its types of the catalog': typeIds.length > 0 && typeIds.every((id) => typeOf(types, id) !== undefined),
            }, item));
            stated.push(...await recordsHold(r, checks, language, document, typeIds.map((id) => typeOf(types, id))));
        }
        await peopleHold(r, checks);
        const found = await tool(r, 'writer', 'record-search', { query: ENGLISH.question }, ['alpha'], 'the records found');
        const records = listOf(dataOf(found).records);
        const read = records.filter((x) => documents.some((d) => d.documentId === x.document)).map((record) => ({ record, unit: stated.find(({ history }) => history.some((row) => isSaid(row, record))) }));
        checks.push(check('the records nearest a question are found, of documents the run wrote and of types of the catalog', {
            'of the document that answers it': records.some((x) => x.document === r.document('en').documentId), 'none of another document': records.every((x) => r.writtenIn('alpha').includes(String(x.document))),
            'none of another type': records.every((x) => types.some((t) => t.name === x.type)),
            "each in its unit's history, of the same document, in the same words": read.every(({ unit }) => unit !== undefined),
            'each by its unit as it says itself, its key and its values': read.every(({ record, unit }) => unit === undefined || saidAlike(record, unit)),
        }, records.map((x) => `${String(x.type)} of ${String(x.document)}`)));
    },
};

/** Whether each writing `masked` names stands behind a tag of its family and nowhere in clear in a text; and each, but an amount, behind one tag wherever it stands. */
export function maskedIn(text: string, behind: readonly Behind[], masked: RehearsalDocument['masked']): { readonly hidden: boolean; readonly alike: boolean } {
    const named = Object.entries(masked).flatMap(([family, writings]) => writings.map((writing) => ({ family, writing })));
    return {
        hidden: named.every(({ family, writing }) => !holdsWriting(text, writing) && behind.some((b) => b.tag.startsWith(`[${family}_`) && holdsWriting(b.writing, writing))),
        alike: named.every(({ family, writing }) => family === 'AMOUNT' || new Set(behind.filter((b) => b.writing === writing).map((b) => b.tag)).size <= 1),
    };
}

/** A document's page read back: the text the run wrote, what it masks behind tags of its own, its people each one tag, what else it names behind a tag of its kind, what it leaves in clear in clear. */
async function pageHolds(r: Rehearsal, checks: Parameters<Step['run']>[1], language: Language, document: RehearsalDocument): Promise<void> {
    const written = r.document(language);
    const { data, text, behind } = await pageRead(r, written.documentId, `the ${document.language} document's page`);
    const held = behind ?? [];
    const tagsOf = (writing: string) => new Set(held.filter((b) => b.writing === writing).map((b) => b.tag));
    const { hidden, alike } = maskedIn(text, held, document.masked);
    checks.push(check(`the ${document.language} page reads back as it was written, its people behind tags of their own`, {
        'that page, whole, at the version written': data.document === written.documentId && data.page === 1 && data.last_page === 1 && data.complete === true && data.version === written.version,
        'word for word but for what its tags stand for': behind !== null,
        'each tag for one writing': new Set(held.map((b) => b.tag)).size === new Set(held.map((b) => `${b.tag} ${b.writing.toLowerCase()}`)).size,
        'each of its people behind one tag, a person\'s': document.people.every((name) => tagsOf(name).size === 1 && [...tagsOf(name)].every((tag) => tag.startsWith('[PERSON_'))),
        'no two people behind one': new Set(document.people.flatMap((name) => [...tagsOf(name)])).size === document.people.length,
        'each organization, place and amount it names behind a tag of its kind, nowhere in clear': hidden, 'each organization and place one tag wherever it stands': alike,
    }, text));
    if (language !== 'en') return;
    const amount = held.find((b) => b.writing.includes(AMOUNT.writing));
    checks.push(check(`the masking profile holds in it: the ${PROFILE.category} in clear, the amount behind its tag`, { 'the address in clear': holdsWriting(text, PROFILE.writing), 'the amount behind a tag of amounts': amount?.tag.startsWith('[AMOUNT_') === true }, text));
    if (amount !== undefined) r.made.ids.amountTag = amount.tag;
}

/** A unit read back: its type as the catalog has it, its row, and the rows of its history. */
type Stated = { readonly type: Json; readonly row: Json; readonly history: readonly Json[] };

/** Whether a row of a unit's history is a record found: its id, of its document, in its words. */
const isSaid = (row: Json, record: Json): boolean => sameJson([row.id, row.document, row.statement], [record.id, record.document, record.statement]);

/** A field's value as a unit has it in front, a list as the text its JSON is kept as; and a value of its key's as two are compared, a list as a set, whatever its order. */
const inFront = (value: unknown): string => (Array.isArray(value) ? `[${value.map((x) => JSON.stringify(x)).join(', ')}]` : String(value));
const inKey = (value: unknown): unknown => (Array.isArray(value) ? [...new Set(value)].sort() : String(value).trim());

/** The field a unit's front says the state itself under, of a record whose every field its key or its period takes: it has no words. */
const STATE_ITSELF = '_state';

/**
 * Whether a record found states what its unit says of it: each value in front it is said to have stated; and, its unit alone, each word of
 * its unit's key, but a period's, which the key writes as its days, and each field of its own in front, where it stands there, but those
 * the type keys by or takes for its period.
 */
export function saidAlike(record: Json, { type, row, history }: Stated): boolean {
    const [fields, front, period] = [asJson(record.fields), asJson(row.front), asJson(type.period)];
    const said = Object.entries(front).every(([name, values]) => listOf(values).every((held) => !listOf(held.said_by).some((by) => sameJson(by.id, record.id)) || held.value === (name === STATE_ITSELF ? '' : inFront(fields[name]))));
    if (history.length > 1) return said;
    const keyed = Object.entries(asJson(row.unit)).every(([name, held]) => name === period.within || sameJson(inKey(held), inKey(fields[name])));
    const apart = [...texts(type.unitKey), period.from, period.to, period.at, period.within];
    const whole = type.succession !== 'state' || record.standing !== 'front' || row.ended !== undefined || Object.keys(fields).every((name) => apart.includes(name) || front[name] !== undefined);
    return said && keyed && whole;
}

/** A document's records, read type by type in the units they state, each unit held to its history: every record it names there, of this document among them, its words those of the documents they were drawn from. */
async function recordsHold(r: Rehearsal, checks: Parameters<Step['run']>[1], language: Language, document: RehearsalDocument, types: ReadonlyArray<Json | undefined>): Promise<readonly Stated[]> {
    const written = r.document(language);
    const alpha = r.need('alpha');
    const read = [];
    const stated = [];
    for (const typed of types) {
        const type = String(typed?.name);
        const { rows, whole, replies } = await unitsOf(r, 'alpha', type, { doc: written.documentId }, `the ${document.language} document's records of ${type}`);
        read.push({ type, rows, whole, replies });
        for (const row of rows) {
            const records = recordsOf(row);
            const history = await historyOf(r, 'alpha', records[0], `a unit's history, of ${type}`);
            const documents = history.rows.map((x) => r.made.own[String(x.document)]).filter((own): own is Own => own !== undefined);
            stated.push({ type: asJson(typed), row, records, history, ...saidBy(r.known, row, documents), known: documents.length === history.rows.length });
        }
    }
    const isThis = (row: Json): boolean => row.document === written.documentId;
    checks.push(check(`the ${document.language} document's records read back by their types, each in its unit and its unit's history`, {
        'units of each type, whole': read.length > 0 && read.every((t) => t.whole && t.rows.length > 0), 'each type\'s of that type': read.every((t) => t.replies.every((reply) => dataOf(reply).type === t.type)),
        "each unit said by records of the Space's": stated.every((u) => u.records.every(([space]) => space === alpha)),
        'each of them in its unit\'s history, whole': stated.every((u) => u.history.whole && u.records.every(([, id]) => u.history.rows.some((row) => texts(row.id)[1] === id))),
        'of this document, none of one the run did not write': stated.every((u) => u.known && u.history.rows.some(isThis)), 'at the version written': stated.every((u) => u.history.rows.filter(isThis).every((row) => row.version === written.version)),
        'nothing in clear of what its documents mask': stated.every((u) => u.masked), 'no tag but of their words': stated.every((u) => u.tagged),
    }, read.map((t) => `${t.rows.length} of ${t.type}`)));
    return stated.map(({ type, row, history }) => ({ type, row, history: history.rows }));
}

/** Each person the documents name found by her name: the one tag her page shows, and the passages that hold it, all of her own document. */
async function peopleHold(r: Rehearsal, checks: Parameters<Step['run']>[1]): Promise<void> {
    for (const [language, document] of LANGUAGES) {
        const found: Array<{ readonly name: string; readonly data: Json }> = [];
        for (const name of document.people) found.push({ name, data: dataOf(await tool(r, 'writer', 'entity', { tag: name, list: 'passages' }, ['alpha'], `${name}'s passages`)) });
        const each = (holds: (data: Json, name: string) => boolean): boolean => found.every(({ data, name }) => holds(data, name));
        const passages = (data: Json) => listOf(data.passages);
        checks.push(check(`the ${document.language} document's people are found by their names, each by her tag and in her passages`, {
            'each by the tag her page shows': each((data, name) => r.known.get(String(data.tag))?.includes(name) === true),
            'passages of hers, all read': each((data) => passages(data).length > 0 && data.complete === true && data.total === passages(data).length),
            'each of her own document': each((data) => passages(data).every((p) => p.document === r.document(language).documentId)), 'each holding her tag': each((data) => passages(data).every((p) => String(p.text).includes(String(data.tag)))),
        }, found.map(({ data }) => `${String(data.tag)}: ${passages(data).length} passages`)));
    }
}
