// The call derived.mask on the NER's double, its source a write ingest.mask made: the answer exactly what the channel declares, the derived
// write's dictionary and values opening under the Space's current epoch; the source's forms opened alone, its values never, whatever they are;
// the scope, material of another refused before a rule reads a word; the derived write's own namespace, dictionary, identities, stamp and
// provenance; a source under a retired epoch; the bounds and the model's failures, each the channel's refusal.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { decodeBase64url, encodeBase64url } from '../../../../packages/anchor/src/index.ts';
import {
    MAX_CONTENT_UNITS, MAX_DICTIONARY_PIECES, MAX_DICTIONARY_PIECE_BYTES, MAX_SOURCE_DICTIONARY_BYTES, MAX_SOURCE_UNITS, MAX_SOURCE_WRITES, MAX_WRITE_DICTIONARY_BYTES,
    derivedSourceSize, type DerivedMaskAnswer, type MaskerRefusal, UNSET_PROFILE,
} from '../../../../packages/masker-wire/src/index.ts';
import { REDACTED, decodeMasked, parseTags, type ParsedTag } from '../../../../packages/gbtag/src/index.ts';
import { CodecRefused, DEFAULT_CAP_BYTES, FIXED_BYTES, MAX_PIECES, blobEpoch, openFamilyDictionary, openRegistryValue, sealFamilyDictionary, shapeOf, type WriteShape } from '../codec/gbc1.ts';
import { rotateEpochByHand } from '../custody/testing/rotation.ts';
import type { SelfWrap } from '../custody/types.ts';
import { maskedBy, stampText } from '../maskedBy.ts';
import { WINDOW_PLAN } from '../ner/model.ts';
import { nameOf, nerDouble, type DoubleName } from '../ner/testing/nerDouble.ts';
import { DERIVED_STAMP, PLACEHOLDERS, type DerivedText } from '../pipeline/derived.ts';
import { derivedMask, type DerivedMaskCall } from './derivedMask.ts';
import { ingestMask, type IngestCallDeps } from './ingestMask.ts';
import { identify } from '../tags/identity.ts';
import { TEST_KEYS } from '../tags/testing/testKeys.ts';
import { PHRASE_MOST_UNITS, clearTextVocabulary, entryOf, maskedTextEntries, recordMacOf, type TextVocabulary } from '../tags/vocabulary.ts';
import { MaskerRefused } from './refusal.ts';
import { createTurns } from './turns.ts';
import { createSessions } from './sessions.ts';
import { MEMORY_ID, SPACE, WORKSPACE, random, sealedWorld, type World } from './testing/world.ts';
import { DEFAULT_PROFILE } from '../categories.ts';

const SOURCE = 'Elspeth Varrow signs for Glenmarrow Freight Ltd. The annual fee is $48,250.00, payable on 4 March 2025.';
const READS: readonly DoubleName[] = [nameOf('Elspeth Varrow', 'PERSON'), nameOf('Glenmarrow Freight Ltd', 'ORGANIZATION'), nameOf('Tobias Quellmore', 'PERSON')];
const FAMILY = 'fedcba9876543210fedcba9876543210';
const signal = () => new AbortController().signal;
const bytes = (text: string) => decodeBase64url(text) as Uint8Array;
const depsOf = (world: World, names: readonly DoubleName[] = READS) => {
    const ner = nerDouble({ names });
    return { deps: { custody: world.custody, clock: world.clock, ner, random, turns: createTurns(1, 8), sessions: createSessions(world.clock) } satisfies IngestCallDeps, ner };
};
const tagsOf = (text: string) => parseTags(text).map((t) => text.slice(t.start, t.end));

async function refusalOf(run: () => Promise<unknown>): Promise<MaskerRefusal | 'answered'> {
    try {
        await run();
        return 'answered';
    } catch (error) {
        if (error instanceof MaskerRefused) return error.code;
        throw error;
    }
}

/** A source as the core sends it: each text with its MAC, the entries of its own phrases and long words under the world's root, a list a text. */
function vouched(world: World, source: Omit<DerivedMaskCall['source'], 'macs' | 'macOf'>): DerivedMaskCall['source'] {
    const keys = world.custody.openRoot(WORKSPACE, world.root);
    const macOf = (text: string) => { const { vocabulary, uncounted } = maskedTextEntries(keys, text); return [...vocabulary.entries, ...uncounted]; };
    return { ...source, macs: source.texts.map(macOf), macOf: source.texts.map((_, i) => i) };
}

/** A call's members a lesson gives, its source with its MAC or without, which `vouched` then gives it. */
type Over = Partial<Omit<DerivedMaskCall, 'source'>> & { readonly source?: Omit<DerivedMaskCall['source'], 'macs' | 'macOf'> & Partial<Pick<DerivedMaskCall['source'], 'macs' | 'macOf'>> };

/** A world with a source write ingest.mask made, reading `names`, and a derived call of it as the core would build it. */
async function derivedWorld(content = SOURCE, names: readonly DoubleName[] = READS) {
    const world = await sealedWorld();
    const { answer: source } = await ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content } }) }), depsOf(world, names).deps, signal());
    const person = tagsOf(source.masked).find((t) => t.startsWith('[PERSON_')) as string;
    const freight = tagsOf(source.masked).find((t) => t.startsWith('[ORGANIZATION_')) as string;
    const amount = tagsOf(source.masked).find((t) => t.startsWith('[AMOUNT_')) as string;
    const write = { memoryId: MEMORY_ID, namespace: source.namespace, space: SPACE, dictionary: source.dictionary };
    const call = (derived: readonly DerivedText[], over: Over = {}): DerivedMaskCall => {
        const given = over.source ?? { texts: [source.masked], writes: [write] };
        return {
            workspace: WORKSPACE, space: SPACE, family: FAMILY, currentEpoch: world.epoch.counter, roots: [world.root], epochKeys: [world.epoch], sourceKeys: [world.epoch],
            knownIdentities: [], vetoes: { pairs: [], past: false }, registryGeneration: 0, profile: UNSET_PROFILE, call: 'extract.records:7', derived, ...over,
            source: given.macs !== undefined && given.macOf !== undefined ? { ...given, macs: given.macs, macOf: given.macOf } : vouched(world, given),
        };
    };
    return { world, source, write, call, person, freight, amount };
}

const DERIVED: readonly DerivedText[] = [
    { text: 'ELSPETH VARROW owes $5,000.00 to Tobias Quellmore for Glenmarrow Freight Ltd.' },
    { identifiers: ['GlenmarrowFreightLtdFee', 'invoice_total'] },
];

test('the answer is exactly what the channel declares; the derived write\'s dictionary and values open under the Space\'s current epoch, and give the masked texts back with the source\'s', async () => {
    const d = await derivedWorld();
    const { answer, counts } = await derivedMask(d.call([...DERIVED, { text: `${d.person} paid ${d.amount}.` }]), depsOf(d.world).deps, signal());
    assert.deepEqual(Object.keys(answer).sort(), ['anchors', 'derived', 'dictionary', 'epoch', 'identities', 'maskedBy', 'namespace', 'provenance', 'redactedLarge',
        'tier3Tags', 'values']);
    assert.deepEqual(answer.derived.map((t) => Object.keys(t).sort().join()), ['erasureKeys,keptEntries,masked,pieceKeys,vocabulary',
        'erasureKeys,identifiers,keptEntries,pieceKeys,vocabulary', 'erasureKeys,keptEntries,masked,pieceKeys,vocabulary']);
    const [prose, names, kept] = answer.derived as unknown as [{ masked: string }, { identifiers: { holdsMasked: boolean; holdsClear: boolean }[] }, { masked: string }];
    assert.deepEqual(names.identifiers, [{ holdsMasked: true, holdsClear: false }, { holdsMasked: false, holdsClear: false }]);
    // The source shows no name in clear: no text keeps one, and none takes a key. The amount masked anew is the write's own, no person's by its reading.
    assert.deepEqual(answer.derived.map((d) => [d.erasureKeys, d.pieceKeys]), [[[], []], [[], []], [[], []]]);
    assert.deepEqual(answer.tier3Tags, [{ tag: `[AMOUNT_${answer.namespace}_1]`, personal: false }]);
    assert.deepEqual(answer.identities.map((i) => i.partsOnly), answer.identities.map(() => false), 'each a whole reading\'s');
    assert.equal(kept.masked, `${d.person} paid ${d.amount}.`, 'the source\'s tags kept, identical');
    assert.equal(answer.epoch, d.world.epoch.counter);
    for (const piece of answer.dictionary) assert.equal(blobEpoch(bytes(piece)), answer.epoch);
    const key = d.world.custody.openEpochKey(WORKSPACE, SPACE, d.world.epoch, 'decrypt');
    const derived = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: FAMILY, namespace: answer.namespace }, answer.dictionary.map(bytes));
    const source = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: d.source.namespace }, d.source.dictionary.map(bytes));
    const decode = (masked: string) => decodeMasked(masked, (tag: ParsedTag) => {
        if (tag.kind === 'tier12') return derived.forms.find((f) => f.id === tag.id)?.form ?? undefined;
        if (tag.kind !== 'tier3') return undefined;
        const dictionary = tag.namespace === answer.namespace ? derived : tag.namespace === d.source.namespace ? source : undefined;
        return dictionary?.tier3.find((v) => v.type === tag.type && v.counter === tag.counter)?.value ?? undefined;
    });
    assert.equal(decode(prose.masked), 'ELSPETH VARROW owes $5,000.00 to Tobias Quellmore for Glenmarrow Freight Ltd.', 'its own writings first');
    // The texts are one write, one dictionary: a tag kept comes back as its first form in the write, her writing in the first text; its value
    // from the source's dictionary, which the derived write never holds.
    assert.equal(decode(kept.masked), 'ELSPETH VARROW paid $48,250.00.', 'a tag kept');
    for (const value of answer.values) assert.equal(openRegistryValue(key, { workspace: WORKSPACE, space: SPACE, entity: value.id }, bytes(value.blob)), 'tobias quellmore');
    assert.deepEqual(answer.identities.map((i) => Object.keys(i).sort().join()), ['class,commitment,id,partsOnly,type,words'],
        'no canonical among them, the mark of what made it, a person\'s name\'s word keys');
    assert.deepEqual([counts.texts, counts.identifierNames, counts.sourceWrites, counts.nameForms, counts.newTags, counts.keptTags], [2, 2, 1, 3, 2, 2]);
});

test('@lesson each derived text answers its vocabulary as the core stores the text: prose its masked text\'s entries and ids, a list of identifiers those of its identifiers that hold no masked material, read as written', async () => {
    const d = await derivedWorld();
    const { answer, counts } = await derivedMask(d.call(DERIVED), depsOf(d.world).deps, signal());
    const keys = d.world.custody.openRoot(WORKSPACE, d.world.root);
    const [prose, names] = answer.derived as unknown as [{ masked: string; vocabulary: TextVocabulary }, { vocabulary: TextVocabulary }];
    assert.deepEqual(prose.vocabulary, maskedTextEntries(keys, prose.masked).vocabulary);
    assert.ok(prose.vocabulary.ids.length > 0, 'the prose\'s tags\' ids');
    // The first identifier holds a tagged name, masked material: none of it. The second is stored as written: its phrases, no id.
    assert.deepEqual(names.vocabulary, { entries: clearTextVocabulary(keys, 'invoice_total').entries, ids: [] });
    assert.deepEqual(names.vocabulary.entries, ['invoice', 'invoice_total', 'total'].map((p) => entryOf(keys, p)).sort());
    assert.equal(counts.vocabularyEntries, prose.vocabulary.entries.length + names.vocabulary.entries.length);
});

test('@lesson a source write\'s forms are opened alone: its Tier 3 values\' pieces, garbled, under another key or random bytes of their shape, give the same answer; its forms\' piece garbled is refused', async () => {
    const d = await derivedWorld();
    // One namespace for every run: the answers compare byte for byte.
    const answerOf = async (dictionary: readonly string[]) => {
        const deps = { ...depsOf(d.world).deps, random: (n: number) => (n === 8 ? new Uint8Array(8).fill(0x42) : random(n)) };
        const { answer } = await derivedMask(d.call(DERIVED, { source: { texts: [d.source.masked], writes: [{ ...d.write, dictionary }] } }), deps, signal());
        return JSON.stringify({ derived: answer.derived, anchors: answer.anchors, identities: answer.identities, maskedBy: answer.maskedBy, provenance: answer.provenance });
    };
    const honest = await answerOf(d.source.dictionary);
    assert.equal(d.source.dictionary.length, 2, 'the forms, then the values');
    const [forms, values] = d.source.dictionary as [string, string];
    const valuesBytes = bytes(values);
    const garbled = Uint8Array.from(valuesBytes);
    garbled[40] = (garbled[40] as number) ^ 0xff;
    const shaped = Uint8Array.from(randomBytes(valuesBytes.length));
    shaped.set(valuesBytes.subarray(0, 5));
    const otherKey = sealFamilyDictionary(new Uint8Array(randomBytes(32)), blobEpoch(valuesBytes), { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: d.source.namespace },
        { tier3: [{ type: 'AMOUNT', counter: 1, value: '$1.00' }], forms: [] }, shapeOf([d.source.masked], d.source.namespace, true), random)[1] as Uint8Array;
    for (const [what, piece] of [['garbled', garbled], ['random bytes of its shape', shaped], ['under another key', otherKey]] as const) {
        assert.equal(await answerOf([forms, encodeBase64url(piece)]), honest, `the values' piece ${what}`);
    }
    const formsGarbled = bytes(forms);
    formsGarbled[40] = (formsGarbled[40] as number) ^ 0xff;
    assert.equal(await refusalOf(() => answerOf([encodeBase64url(formsGarbled), values])), 'material_unauthentic');
});

// @lesson -- a derived masking that read a source's registry, or a derived write that kept one, would hand a later reading tags a model wrote.
test('@lesson a source write\'s registry moves nothing a derived masking answers: its dictionary sealed with the registry, a value\'s pair among it, and without gives the same answer, and the derived write keeps none', async () => {
    const d = await derivedWorld();
    const key = d.world.custody.openEpochKey(WORKSPACE, SPACE, d.world.epoch, 'encrypt');
    const context = { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: d.source.namespace };
    const page = openFamilyDictionary(key, context, d.source.dictionary.map(bytes));
    assert.equal(page.occurrences?.length, tagsOf(d.source.masked).filter((t) => !t.startsWith('[AMOUNT_')).length, 'the source, a page, holds its registry');
    // Without its registry: the same tags, sealed as a write that holds none.
    const without = sealFamilyDictionary(key, d.world.epoch.counter, context, { tier3: page.tier3, forms: page.forms }, { ...page.shape, page: false }, random).map(encodeBase64url);
    const answerOf = async (dictionary: readonly string[]) => {
        const deps = { ...depsOf(d.world).deps, random: (n: number) => (n === 8 ? new Uint8Array(8).fill(0x42) : new Uint8Array(n).fill(0x24)) };
        const { answer } = await derivedMask(d.call(DERIVED, { source: { texts: [d.source.masked], writes: [{ ...d.write, dictionary }] } }), deps, signal());
        return answer;
    };
    // A writing's identity in place of an e-mail's beside the page's own pairs: no answer moves either.
    const withValue = sealFamilyDictionary(key, d.world.epoch.counter, context, { ...page, urlWritings: [...(page.urlWritings ?? []),
        { writing: page.forms[0]!.id, inPlaceOf: identify(TEST_KEYS, 'EMAIL', 'alice@example.com').id }] }, page.shape, random).map(encodeBase64url);
    const [withRegistry, withNone, withValuePair] = [await answerOf(d.source.dictionary), await answerOf(without), await answerOf(withValue)];
    assert.deepEqual(withRegistry, withNone);
    assert.deepEqual(withValuePair, withNone, 'a value\'s pair');
    const derived = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: FAMILY, namespace: withRegistry.namespace }, withRegistry.dictionary.map(bytes));
    assert.ok(derived.forms.length > 0, 'the derived write names entities');
    assert.deepEqual([derived.occurrences, derived.urlWritings], [undefined, undefined], 'and keeps neither run');
});

// @lesson -- red with a form held too_long handed to the rules as a source's form (calls/derivedMask.ts, sourceForms): its null read as a name.
test('@lesson a source write\'s form past its family\'s cap, held too_long, is no form to find: the call answers, the name the model\'s reading\'s, which gives it its source\'s tag; a form within its cap rule 1 finds alone', async () => {
    const long = 'Bartholomew Alexander Fitzwilliam Montgomery-Smythe of Ravensworth';
    const reads = [nameOf(long, 'PERSON'), nameOf('Elspeth Varrow', 'PERSON')];
    const d = await derivedWorld(`${long} and Elspeth Varrow signed the lease.`, reads);
    const [held, elspeth] = tagsOf(d.source.masked);
    const key = d.world.custody.openEpochKey(WORKSPACE, SPACE, d.world.epoch, 'decrypt');
    const forms = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: d.source.namespace }, d.source.dictionary.map(bytes)).forms;
    assert.deepEqual(forms.filter((f) => `[PERSON_${f.id}]` === held).map((f) => f.form), [null], `${Buffer.byteLength(long)} bytes, past a person's 64`);
    const masked = async (text: string, names: readonly DoubleName[]) => ((await derivedMask(d.call([{ text }]), depsOf(d.world, names).deps, signal())).answer.derived[0] as { masked: string }).masked;
    assert.equal(await masked(`${long} renewed it.`, reads), `${held} renewed it.`, 'read by the model, under the identity its canonical gives');
    assert.equal(await masked('Elspeth Varrow renewed it.', []), `${elspeth} renewed it.`, 'the control: a form held, found with no reading');
});

// @lesson -- red with a later masking reading a derived write's own dictionary alone (sourceForms here), or with its sources' forms copied
// into it (pipeline/derived.ts, formsOfWrite): a form its source holds of a tag it keeps left in clear, or its dictionary as wide as theirs.
test('@lesson a derived write holds its own tags\' slots alone, a tag standing once its source\'s first form: a later masking that reads the write it names beside it finds the source\'s second form; the derived write alone does not', async () => {
    const d = await derivedWorld();
    const key = d.world.custody.openEpochKey(WORKSPACE, SPACE, d.world.epoch, 'encrypt');
    const body = '0a1b2c3d4e5f6071';
    const ns = '00000000000000ab';
    const text = `[ORGANIZATION_${body}] met; [ORGANIZATION_${body}] signed.`;
    const forms = [{ id: body, form: 'Board of Velmont' }, { id: body, form: 'Velmont Harbour Board' }];
    const page = sealFamilyDictionary(key, d.world.epoch.counter, { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: ns }, { tier3: [], forms },
        shapeOf([text], ns, false), random).map(encodeBase64url);
    const derivedOf = async (source: { readonly texts: readonly string[]; readonly writes: DerivedMaskCall['source']['writes'] }, said: string) =>
        (await derivedMask(d.call([{ text: said }], { source }), depsOf(d.world, []).deps, signal())).answer;
    const pageWrite = { memoryId: MEMORY_ID, namespace: ns, space: SPACE, dictionary: page };
    const first = await derivedOf({ texts: [text], writes: [pageWrite] }, `[ORGANIZATION_${body}] replied.`);
    const opened = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: FAMILY, namespace: first.namespace }, first.dictionary.map(bytes));
    assert.deepEqual(opened.forms, forms.slice(0, 1), 'its one standing, its source\'s first form');
    assert.deepEqual(opened.shape.names, [{ id: body, type: 'ORGANIZATION', stands: 1 }], 'once in its text, whatever its source\'s standings');
    assert.deepEqual(first.provenance.sources, [{ memoryId: MEMORY_ID, namespace: ns }], 'the write it names');
    const firstWrite = { memoryId: FAMILY, namespace: first.namespace, space: SPACE, dictionary: first.dictionary };
    const texts = [(first.derived[0] as { masked: string }).masked];
    const next = await derivedOf({ texts, writes: [firstWrite, pageWrite] }, 'The Velmont Harbour Board met.');
    assert.equal((next.derived[0] as { masked: string }).masked, `The [ORGANIZATION_${body}] met.`, 'the source\'s second form, found in the write the derived write names');
    const alone = await derivedOf({ texts, writes: [firstWrite] }, 'The Velmont Harbour Board met.');
    assert.ok(!(alone.derived[0] as { masked: string }).masked.includes(body), 'the control: the derived write alone holds its own form');
});

/** A body's forms on an English page, and on a page in Italian, a language the NER reads. */
const ENGLISH = ['Velmont Harbour Board', 'Board of Velmont', 'Velmont Authority', 'Harbour Authority of Velmont', 'Velmont Port Commission'];
const ITALIAN = ['Consorzio del Porto di Velmonte', 'Consorzio Portuale di Velmonte', 'Ente Porto di Velmonte', 'Capitaneria di Velmonte',
    'Commissione Marittima di Velmonte', 'Consorzio Velmontese'];

// @lesson -- red with a derived write's room for its sources' forms as wide as their standings, or bounded (pipeline/derived.ts,
// formsOfWrite): a tag its sources name on every line takes pieces past its own tags', or a form past the bound splits from its body.
test('@lesson a derived write\'s dictionary is its own tags\' whatever its sources say: over two sources naming a body 300 times each, one piece and one slot; over sources of five forms in English and six in Italian, one of them itself derived, a later masking that reads the writes it names finds each as the one body', async () => {
    const d = await derivedWorld();
    const key = d.world.custody.openEpochKey(WORKSPACE, SPACE, d.world.epoch, 'encrypt');
    const body = '0a1b2c3d4e5f6071';
    const tag = `[ORGANIZATION_${body}]`;
    type Source = { readonly text: string; readonly write: DerivedMaskCall['source']['writes'][number] };
    const sourceOf = (ns: string, stands: number, forms: readonly string[]): Source => {
        const text = Array.from({ length: stands }, () => `${tag} paid.`).join(' ');
        const pieces = sealFamilyDictionary(key, d.world.epoch.counter, { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: ns },
            { tier3: [], forms: forms.map((form) => ({ id: body, form })) }, shapeOf([text], ns, false), random).map(encodeBase64url);
        return { text, write: { memoryId: MEMORY_ID, namespace: ns, space: SPACE, dictionary: pieces } };
    };
    const derivedOf = async (sources: readonly Source[], said: string) => {
        const source = { texts: sources.map((s) => s.text), writes: sources.map((s) => s.write) };
        const { answer } = await derivedMask(d.call([{ text: said }], { source }), depsOf(d.world, []).deps, signal());
        const opened = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: FAMILY, namespace: answer.namespace }, answer.dictionary.map(bytes));
        const masked = (answer.derived[0] as { masked: string }).masked;
        return { masked, pieces: answer.dictionary.length, stands: opened.shape.names.map((n) => n.stands), forms: opened.forms.map((f) => f.form),
            source: { text: masked, write: { memoryId: FAMILY, namespace: answer.namespace, space: SPACE, dictionary: answer.dictionary } } };
    };
    const dense = await derivedOf([sourceOf('00000000000000a1', 300, ['Acme Corp']), sourceOf('00000000000000a2', 300, ['ACME CORP'])], `${tag} replied.`);
    assert.deepEqual([dense.pieces, dense.stands, dense.forms], [1, [1], ['Acme Corp']], 'its own standing alone');
    const english = sourceOf('00000000000000a3', 5, ENGLISH);
    const italian = sourceOf('00000000000000a4', 6, ITALIAN);
    // A source itself derived, a brief of the Italian page: its one slot the page's first form.
    const brief = await derivedOf([italian], `${tag} si riunisce oggi.`);
    assert.deepEqual([brief.stands, brief.forms], [[1], ITALIAN.slice(0, 1)]);
    // The second pass, over the English page and the brief, the page the brief names beside them, as the core sends them.
    const second = await derivedOf([english, brief.source, italian], `${tag} met; ${tag} si riunisce.`);
    assert.deepEqual([second.pieces, second.stands, second.forms], [1, [2], ENGLISH.slice(0, 2)], 'its own standings alone');
    // A later masking over the second write and the writes it names finds every form as the one body; over the second write alone, its own.
    const said = [...ENGLISH, ...ITALIAN].join('; ');
    const later = await derivedOf([second.source, english, brief.source, italian], said);
    assert.equal(later.masked, [...ENGLISH, ...ITALIAN].map(() => tag).join('; '));
    const alone = await derivedOf([second.source], said);
    assert.equal(alone.masked.split(tag).length - 1, 2, `the control: its two forms alone, ${alone.masked}`);
});

test('@lesson rule 0 at the call: two sources of the same tags and other Tier 3 values give the same answer, and the model reads the same bytes', async () => {
    const world = await sealedWorld();
    const fixed = () => new Uint8Array(8).fill(0x42);
    const ingestWith = async (amount: string) => {
        const deps = { ...depsOf(world).deps, random: (n: number) => (n === 8 ? fixed() : random(n)) };
        const { answer } = await ingestMask(world.maskCall({ envelope: world.envelope({ payload: { memoryId: MEMORY_ID, content: `Elspeth Varrow paid ${amount} on Friday.` } }) }), deps, signal());
        return answer;
    };
    const a = await ingestWith('$1,250.75');
    const b = await ingestWith('£98,000.00');
    assert.equal(a.masked, b.masked, 'the same tags');
    const key = world.custody.openEpochKey(WORKSPACE, SPACE, world.epoch, 'decrypt');
    const valuesOf = (s: typeof a) => openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: s.namespace }, s.dictionary.map(bytes)).tier3;
    assert.notDeepEqual(valuesOf(a), valuesOf(b), 'other values behind them');
    assert.deepEqual(b.dictionary.map((piece) => bytes(piece).length), a.dictionary.map((piece) => bytes(piece).length), 'in dictionaries of one length');
    const amount = tagsOf(a.masked).find((t) => t.startsWith('[AMOUNT_')) as string;
    const runs: string[] = [];
    for (const s of [a, b]) {
        const { deps, ner } = depsOf(world, [{ surface: 'total liabilities', category: 'amount', score: 0.95 }]);
        const call: DerivedMaskCall = {
            workspace: WORKSPACE, space: SPACE, family: FAMILY, currentEpoch: world.epoch.counter, roots: [world.root], epochKeys: [world.epoch], sourceKeys: [world.epoch], knownIdentities: [], vetoes: { pairs: [], past: false },
            registryGeneration: 0, profile: UNSET_PROFILE, call: 'answer:1', source: vouched(world, { texts: [s.masked], writes: [{ memoryId: MEMORY_ID, namespace: s.namespace, space: SPACE, dictionary: s.dictionary }] }),
            derived: [{ text: `The fee of ${amount} and total liabilities.` }],
        };
        const { answer } = await derivedMask(call, { ...deps, random: (n: number) => (n === 8 ? fixed() : random(n)) }, signal());
        const opened = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: FAMILY, namespace: answer.namespace }, answer.dictionary.map(bytes));
        runs.push(JSON.stringify({ read: ner.calls, derived: answer.derived, anchors: answer.anchors, opened, maskedBy: answer.maskedBy }));
    }
    assert.equal(runs[0], runs[1]);
    assert.ok((runs[0] as string).includes(PLACEHOLDERS.AMOUNT), 'the tag read as its placeholder');
});

test('@lesson the scope: material of another scope is refused before a rule reads a word -- one Space, the call\'s: a source write of another Space, honest and with its own Space\'s key, a wrap of another Space, a dictionary relabelled to another family or namespace, a root of another workspace', async () => {
    const d = await derivedWorld();
    const call = (over: Over) => {
        const { deps, ner } = depsOf(d.world);
        return { run: () => derivedMask(d.call(DERIVED, over), deps, signal()), ner };
    };
    const otherSpace = d.world.custody.mintSpaceEpochKey(WORKSPACE, 'space_other');
    const expect = async (over: Over, refusal: MaskerRefusal, what: string) => {
        const c = call(over);
        assert.equal(await refusalOf(c.run), refusal, what);
        assert.equal(c.ner.calls.length, 0, `${what}: the model never read`);
    };
    await expect({ sourceKeys: [d.world.epoch, otherSpace] }, 'material_scope_mismatch', 'a source key of a Space no source write is in');
    await expect({ epochKeys: [otherSpace] }, 'material_scope_mismatch', 'a key to seal of another Space');
    // A write of another Space, honest: its dictionary sealed under that Space's key, brought with it. Opened, its forms would stand in this
    // Space's dictionary, where an entity of that Space alone must never rehydrate: refused by its column, before any key.
    const otherKey = d.world.custody.openEpochKey(WORKSPACE, 'space_other', otherSpace, 'encrypt');
    const otherNs = '00000000000000aa';
    const otherText = 'Chaired by [PERSON_0a1b2c3d4e5f6071]; [PERSON_0a1b2c3d4e5f6071] seconded.';
    const sealed = sealFamilyDictionary(otherKey, otherSpace.counter, { workspace: WORKSPACE, space: 'space_other', family: FAMILY, namespace: otherNs },
        { tier3: [], forms: [{ id: '0a1b2c3d4e5f6071', form: 'Ysolde Morvellane' }, { id: '0a1b2c3d4e5f6071', form: 'Y. Morvellane' }] }, shapeOf([otherText], otherNs, false), random);
    const genuine = { memoryId: FAMILY, namespace: otherNs, space: 'space_other', dictionary: sealed.map(encodeBase64url) };
    await expect({ source: { texts: [d.source.masked, otherText], writes: [d.write, genuine] }, sourceKeys: [d.world.epoch, otherSpace] },
        'material_scope_mismatch', 'a write of another Space with its own key');
    await expect({ source: { texts: [d.source.masked, otherText], writes: [d.write, genuine] }, sourceKeys: [d.world.epoch] },
        'material_scope_mismatch', 'a write of another Space without its key: by its column, before any key');
    // This Space's dictionary relabelled to another family or namespace: the key opens nothing, the tag fails.
    for (const [what, write] of [['another family', { ...d.write, memoryId: FAMILY }], ['another namespace', { ...d.write, namespace: '0000000000000001' }]] as const) {
        await expect({ source: { texts: [d.source.masked], writes: [write] }, sourceKeys: [d.world.epoch] }, 'material_unauthentic', what);
    }
    const otherRoot = d.world.custody.mintWorkspaceRoot('prj_other');
    await expect({ roots: [otherRoot] }, 'wrap_unopenable', 'a root of another workspace');
    await expect({ currentEpoch: undefined }, 'epoch_context_missing', 'no epoch');
    await expect({ currentEpoch: 1 }, 'epoch_not_current', 'another epoch');
    // The control: the honest call answers, and the model read.
    const honest = call({});
    assert.equal(await refusalOf(honest.run), 'answered');
    assert.equal(honest.ner.calls.length, 2);
});

test('@lesson the derived write: a namespace of its own, never the source\'s; its dictionary and values sealed under its family and namespace; its stamp the masker\'s and the rules\'; its provenance beside it', async () => {
    const d = await derivedWorld();
    const { answer } = await derivedMask(d.call(DERIVED), depsOf(d.world).deps, signal());
    assert.match(answer.namespace, /^[0-9a-f]{16}$/);
    assert.notEqual(answer.namespace, d.source.namespace);
    const key = d.world.custody.openEpochKey(WORKSPACE, SPACE, d.world.epoch, 'decrypt');
    const opened = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: FAMILY, namespace: answer.namespace }, answer.dictionary.map(bytes));
    assert.deepEqual(opened.tier3, [{ type: 'AMOUNT', counter: 1, value: '$5,000.00' }]);
    assert.throws(() => openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: MEMORY_ID, namespace: answer.namespace }, answer.dictionary.map(bytes)), /material_unauthentic/, 'bound to its family');
    const prose = (answer.derived[0] as { masked: string }).masked;
    assert.equal(tagsOf(prose).find((t) => t.startsWith('[AMOUNT_')), `[AMOUNT_${answer.namespace}_1]`);
    const stamp = JSON.parse(answer.maskedBy) as Record<string, unknown>;
    assert.deepEqual(stamp.derived, DERIVED_STAMP);
    const { derived: _derived, ...masker } = stamp;
    assert.equal(JSON.stringify(masker), stampText(maskedBy(nerDouble().identity, null, WINDOW_PLAN, 0, 0, DEFAULT_PROFILE)), 'the masker\'s stamp, as an ingest\'s');
    assert.deepEqual(answer.provenance, { call: 'extract.records:7', sources: [{ memoryId: MEMORY_ID, namespace: d.source.namespace }] });
    assert.ok(!answer.maskedBy.includes(d.source.namespace) && !answer.maskedBy.includes('extract.records'), 'the provenance is no part of the stamp');
});

test('a source write under a retired epoch opens with its retired wrap; the derived write is sealed under the current one', async () => {
    const d = await derivedWorld();
    const rotated = rotateEpochByHand(d.world.material.wrapKeys[0]!, d.world.epoch);
    const { answer } = await derivedMask(d.call(DERIVED, { currentEpoch: 1, epochKeys: [rotated.current], sourceKeys: [rotated.retired as SelfWrap] }), depsOf(d.world).deps, signal());
    assert.equal(answer.epoch, 1);
    assert.equal((answer.derived[0] as { masked: string }).masked.includes(d.person), true);
    // The source's key brought for another epoch than its pieces': no wrap of theirs.
    assert.equal(await refusalOf(() => derivedMask(d.call(DERIVED, { currentEpoch: 1, epochKeys: [rotated.current], sourceKeys: [rotated.current] }), depsOf(d.world).deps, signal())), 'wrap_key_unknown');
});

test('@lesson the bounds before the model\'s turn: derived texts past the content\'s units, prose or identifiers, are content_too_long and the model reads nothing; at the bound they are read; the context counts with the prose', async () => {
    const d = await derivedWorld();
    const run = async (derived: readonly DerivedText[], over: Over = {}) => {
        const { deps, ner } = depsOf(d.world);
        return { refusal: await refusalOf(() => derivedMask(d.call(derived, over), deps, signal())), calls: ner.calls.length };
    };
    // A context of the source the prose fits beside, read; one past what the prose leaves, content_too_long before the model.
    // Two of these and the blank line between them are 19,992 units, under the 20,000.
    const long = 'word '.repeat(MAX_CONTENT_UNITS / 10 - 1);
    const withContext = (context: string): Over => ({ source: { texts: [d.source.masked, context], writes: [d.write], context } });
    assert.deepEqual(await run([{ text: long }], withContext('Quarterly notes.')), { refusal: 'answered', calls: 1 });
    assert.deepEqual(await run([{ text: long }], withContext(long)), { refusal: 'answered', calls: 1 });
    assert.deepEqual(await run([{ text: long }], withContext(`${long}${long}x`)), { refusal: 'content_too_long', calls: 0 });
    assert.deepEqual(await run([{ text: 'a '.repeat(MAX_CONTENT_UNITS / 2) + 'b' }]), { refusal: 'content_too_long', calls: 0 });
    assert.deepEqual(await run([{ identifiers: ['x'.repeat(MAX_CONTENT_UNITS + 1)] }]), { refusal: 'content_too_long', calls: 0 });
    assert.deepEqual(await run([{ text: 'word '.repeat(MAX_CONTENT_UNITS / 5 - 1) }]), { refusal: 'answered', calls: 1 });
});

test('@lesson the source has bounds of its own, the counts the core packs it by, refused before any key, any work or the model\'s turn: its texts\' units together, and its writes, as many as MAX_SOURCE_WRITES read at the store\'s most; and its dictionaries\' bytes, read off their text, past what that many take', async () => {
    const d = await derivedWorld();
    const derived: readonly DerivedText[] = [{ text: 'The fee stands.' }];
    const run = async (source: NonNullable<Over['source']>) => {
        const { deps, ner } = depsOf(d.world);
        return { refusal: await refusalOf(() => derivedMask(d.call(derived, { source }), deps, signal())), calls: ner.calls.length };
    };
    // The source's texts: the write's masked text and a filler, together at the bound and one unit past it.
    const texts = (units: number) => [d.source.masked, 'x '.repeat(units).slice(0, units - d.source.masked.length)];
    assert.deepEqual(await run({ texts: texts(MAX_SOURCE_UNITS), writes: [d.write] }), { refusal: 'answered', calls: 1 });
    assert.deepEqual(await run({ texts: texts(MAX_SOURCE_UNITS + 1), writes: [d.write] }), { refusal: 'source_too_large', calls: 0 });
    // The writes: MAX_SOURCE_WRITES, every other one at the store's most and its pieces no key opens, hold the bounds: read, and refused for
    // what they are. One write more, however small -- a dictionary of no tag, 37 bytes --, is refused before a byte is decoded or a key opened.
    const garbage = (pieces: number, bytes: number) => ({ ...d.write, memoryId: FAMILY, dictionary: Array<string>(pieces).fill('A'.repeat(Math.ceil((bytes * 4) / 3))) });
    const most = Array.from({ length: MAX_SOURCE_WRITES - 1 }, () => garbage(MAX_DICTIONARY_PIECES, MAX_DICTIONARY_PIECE_BYTES));
    assert.deepEqual(await run({ texts: [d.source.masked], writes: [d.write, ...most] }), { refusal: 'material_unauthentic', calls: 0 });
    assert.deepEqual(await run({ texts: [d.source.masked], writes: [d.write, ...most, garbage(1, 37)] }), { refusal: 'source_too_large', calls: 0 });
    // Bytes past what MAX_SOURCE_WRITES of the most take, which no write the store holds reaches: refused so too, before a byte is decoded.
    assert.deepEqual(await run({ texts: [d.source.masked], writes: [d.write, garbage(1, MAX_SOURCE_DICTIONARY_BYTES)] }), { refusal: 'source_too_large', calls: 0 });
});

test('a write\'s dictionary at the most, as the source\'s bounds count it, is the codec\'s: its most pieces, each the largest blob its cap seals; one sealed to its last piece measures within it', async () => {
    assert.deepEqual([MAX_DICTIONARY_PIECES, MAX_DICTIONARY_PIECE_BYTES], [MAX_PIECES, DEFAULT_CAP_BYTES]);
    const world = await sealedWorld();
    const key = world.custody.openEpochKey(WORKSPACE, SPACE, world.epoch, 'encrypt');
    const context = { workspace: WORKSPACE, space: SPACE, family: FAMILY, namespace: 'a1'.repeat(8) };
    // Each counter of the shape a slot at the amounts' cap, whatever its value: the most counters fill the pieces after the forms' one, its
    // run's head five bytes, its counter's count of three.
    const shape = (last: number): WriteShape => ({ names: [], tier3: [{ type: 'AMOUNT', first: 1, last }], page: false });
    const values = (n: number, length: number) => Array.from({ length: n }, (_, k) => ({ type: 'AMOUNT' as const, counter: k + 1, value: `$${k + 1}.00 `.padEnd(length, '0') }));
    const seal = (n: number, length: number) => sealFamilyDictionary(key, world.epoch.counter, context, { tier3: values(n, length), forms: [] }, shape(n), random);
    const counters = Math.floor(((MAX_PIECES - 1) * (DEFAULT_CAP_BYTES - FIXED_BYTES) - 5) / (2 + 64));
    try {
        for (const [n, length] of [[counters, 64], [counters, 1_000], [260, 30], [1, 5]] as const) {
            const pieces = seal(n, length);
            assert.ok(pieces.length <= MAX_DICTIONARY_PIECES && pieces.every((piece) => piece.length <= MAX_DICTIONARY_PIECE_BYTES), `${n} of ${length}`);
            assert.ok(derivedSourceSize({ texts: [], writes: [{ dictionary: pieces.map(encodeBase64url) }] }).dictionaryBytes <= MAX_WRITE_DICTIONARY_BYTES);
        }
        const last = seal(counters, 5);
        assert.equal(last.length, MAX_DICTIONARY_PIECES, 'the control: at its last piece');
        assert.ok(last.slice(1, -1).every((piece) => piece.length === MAX_DICTIONARY_PIECE_BYTES), 'each values piece but the last the largest blob the cap seals');
        assert.deepEqual(seal(counters, 1_000).map((piece) => piece.length), last.map((piece) => piece.length), 'values past their cap, too_long, take the same pieces');
        assert.throws(() => seal(counters + 1, 5), (error: unknown) => error instanceof CodecRefused && error.code === 'too_many_pieces');
    } finally {
        key.fill(0);
    }
});

test('@lesson the source\'s budget is asked before any key and before the turn: past it, no custody method is called and no turn taken, whatever else the call lacks', async () => {
    const d = await derivedWorld();
    const derived: readonly DerivedText[] = [{ text: 'The fee stands.' }];
    const big = { texts: [d.source.masked, 'x'.repeat(MAX_SOURCE_UNITS)], writes: [d.write] };
    // A custody that counts what is asked of it, and turns that count what is taken, or that are all busy.
    const run = async (over: Over, busy = false) => {
        const asked: string[] = [];
        // The custody is sealed: a copy of it, each method counting before it answers.
        const target = d.world.custody as unknown as Record<string, unknown>;
        const methods = new Set([...Object.keys(target), ...Object.getOwnPropertyNames(Object.getPrototypeOf(target) ?? {})].filter((k) => k !== 'constructor'));
        const custody = Object.fromEntries([...methods].map((k) => {
            const value = target[k];
            return [k, typeof value === 'function' ? (...a: unknown[]) => {
                asked.push(k);
                return (value as (...x: unknown[]) => unknown).apply(target, a);
            } : value];
        })) as unknown as typeof d.world.custody;
        const free = createTurns(1, 8);
        let taken = 0;
        const turns = { take: (s: AbortSignal) => {
            taken += 1;
            return busy ? Promise.reject(new MaskerRefused('masker_busy')) : free.take(s);
        }, quiet: (s: AbortSignal) => free.quiet(s), places: free.places };
        const { deps } = depsOf(d.world);
        const refusal = await refusalOf(() => derivedMask(d.call(derived, over), { ...deps, custody, turns }, signal()));
        return { refusal, asked: asked.length, taken };
    };
    // Past the budget: refused for it, nothing asked of the custody, no turn taken -- with no current epoch, with no roots, with no free turn
    // too: a budget asked after the turn and the keys would let each of those refuse first.
    const pastAnd: ReadonlyArray<readonly [Over, boolean]> = [[{ source: big }, false], [{ source: big, currentEpoch: undefined }, false], [{ source: big, roots: [] }, false], [{ source: big }, true]];
    for (const [over, busy] of pastAnd) assert.deepEqual(await run(over, busy), { refusal: 'source_too_large', asked: 0, taken: 0 });
    // The controls: within the budget, each of those is refused for itself.
    assert.equal((await run({ currentEpoch: undefined })).refusal, 'epoch_context_missing');
    assert.equal((await run({ roots: [] })).refusal, 'wrap_key_unknown');
    assert.equal((await run({}, true)).refusal, 'masker_busy');
});

test('@lesson a derived text\'s own writing of a name past a value\'s bytes is no form of the derived write, as the ingest redacts it: the call answers, the tag stands, counted -- never a failure of the masker', async () => {
    const d = await derivedWorld();
    const key = d.world.custody.openEpochKey(WORKSPACE, SPACE, d.world.epoch, 'decrypt');
    const utf8 = (text: string) => new TextEncoder().encode(text).length;
    // Rule 1 joins a form's words across any run of spaces; the parts a hyphen joins to a person's name are a part of the name's own, here
    // past a value's bytes too, and redacted as the ingest redacts a value past them.
    const long = [`Elspeth${' '.repeat(1100)}Varrow signed the form.`, `Signed by Elspeth Varrow${'-Varrow'.repeat(150)} today.`];
    for (const text of long) {
        const { answer } = await derivedMask(d.call([{ text }]), depsOf(d.world).deps, signal());
        const masked = (answer.derived[0] as { masked: string }).masked;
        assert.ok(masked.includes(d.person) && !masked.includes('Varrow'), masked.slice(0, 80));
        assert.ok(answer.redactedLarge >= 1, 'counted');
        const opened = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: FAMILY, namespace: answer.namespace }, answer.dictionary.map(bytes));
        assert.ok(opened.forms.every((f) => f.form !== null), 'no form past a value\'s bytes, not even one held too_long');
        assert.ok(opened.forms.some((f) => f.form === 'Elspeth Varrow'), 'the source\'s form shows the tag');
    }
    // At the bound: a writing of 1,024 bytes is the write's form of its tag in the slot its one standing gives, held too_long past the
    // person's cap; of 1,025, none, the source's first form in that slot.
    for (const [spaces, forms] of [[1011, [null]], [1012, ['Elspeth Varrow']]] as const) {
        const writing = `Elspeth${' '.repeat(spaces)}Varrow`;
        const { answer } = await derivedMask(d.call([{ text: `${writing} signed.` }]), depsOf(d.world).deps, signal());
        const opened = openFamilyDictionary(key, { workspace: WORKSPACE, space: SPACE, family: FAMILY, namespace: answer.namespace }, answer.dictionary.map(bytes));
        assert.deepEqual(opened.forms.filter((f) => `[PERSON_${f.id}]` === d.person).map((f) => f.form), forms, `${utf8(writing)} bytes`);
    }
});

test('the model\'s failures, each the channel\'s refusal, never a word of them; a call with nothing to read reads nothing', async () => {
    const d = await derivedWorld();
    const failing = (fail: 'unavailable' | 'timeout') => ({ custody: d.world.custody, clock: d.world.clock, ner: nerDouble({ names: READS, fail }), random, turns: createTurns(1, 8), sessions: createSessions(d.world.clock) });
    assert.equal(await refusalOf(() => derivedMask(d.call(DERIVED), failing('unavailable'), signal())), 'ner_unavailable');
    assert.equal(await refusalOf(() => derivedMask(d.call(DERIVED), failing('timeout'), signal())), 'ner_timeout');
    const aborted = new AbortController();
    aborted.abort();
    assert.equal(await refusalOf(() => derivedMask(d.call(DERIVED), depsOf(d.world).deps, aborted.signal)), 'deadline_passed');
    const { deps, ner } = depsOf(d.world);
    const { answer } = await derivedMask(d.call([]), deps, signal());
    assert.deepEqual([answer.derived, answer.anchors, ner.calls.length], [[], [], 0]);
    // An invented tag is REDACTED, and the answer holds no word of what it stood for.
    const { answer: invented } = await derivedMask(d.call([{ text: '[PERSON_00000000deadbeef] signed.' }]), depsOf(d.world).deps, signal());
    assert.equal((invented.derived[0] as { masked: string }).masked, `${REDACTED} signed.`);
    const typed: DerivedMaskAnswer = invented;
    assert.equal(typed.redactedLarge, 0);
});

test('@lesson a derived write\'s stamp carries the registry\'s generation its call names, as an ingest\'s does', async () => {
    const d = await derivedWorld();
    const generation = async (over: Over) => (JSON.parse((await derivedMask(d.call(DERIVED, over), depsOf(d.world).deps, signal())).answer.maskedBy) as { readonly registryGeneration: number | null }).registryGeneration;
    assert.equal(await generation({ registryGeneration: 9 }), 9);
    assert.equal(await generation({ registryGeneration: 0 }), 0);
});

test('@lesson the call hands back what the core reads of a derived write beside its texts: the keys of a name each derived text keeps in clear, an identifier\'s name in clear, the identity only a reading\'s parts made', async () => {
    // The source's masking did not read the second person, so its source shows her in clear; the derived texts' model reads her, and rule 2 keeps her.
    const d = await derivedWorld(`${SOURCE} Witnessed by Odalys Quenfeld.`);
    assert.ok(d.source.masked.includes('Odalys Quenfeld'), 'the source shows her in clear');
    const reads = [...READS, nameOf('Odalys Quenfeld', 'PERSON'), nameOf('odalys quenfeld', 'PERSON'), nameOf('Elspeth Varrow County', 'ORGANIZATION')];
    const { answer, counts } = await derivedMask(d.call([{ text: 'Odalys Quenfeld witnessed it.' }, { text: 'Elspeth Varrow County approved.' },
        { identifiers: ['odalys_quenfeld_share'] }]), depsOf(d.world, reads).deps, signal());
    const [first, second, third] = answer.derived;
    assert.equal(first!.erasureKeys.length, 1, 'her erasure key');
    assert.equal(first!.pieceKeys.length, 2, 'and her two words\'');
    assert.deepEqual([second!.erasureKeys, second!.pieceKeys], [[], []], 'a text that keeps no name in clear');
    assert.deepEqual([third!.erasureKeys, third!.pieceKeys], [first!.erasureKeys, first!.pieceKeys], 'one name, the same keys in an identifier');
    assert.deepEqual((third as { identifiers: unknown }).identifiers, [{ holdsMasked: false, holdsClear: true }]);
    // "County", read inside the organization where the source never shows it, is masked as a name of its own: an identity only a part made.
    assert.match((second as { masked: string }).masked, /^\[PERSON_[0-9a-f]{16}\] \[ORGANIZATION_[0-9a-f]{16}\] approved\.$/u);
    assert.deepEqual(answer.identities.map((i) => [i.type, i.partsOnly]), [['ORGANIZATION', true]]);
    assert.deepEqual([counts.erasureKeys, counts.pieceKeys, counts.partIdentities, counts.clearIdentifiers], [1, 2, 1, 1]);
});

test('@lesson a derived text gives no entry of what only its source shows: a name rule 2 keeps on the source\'s word, in prose or in an identifier, is no entry, and the words around it are', async () => {
    const d = await derivedWorld();
    const keys = d.world.custody.openRoot(WORKSPACE, d.world.root);
    // A call whose source the core writes itself: a text that shows the name in clear, and no source write.
    const forged = d.call([{ text: 'Tobias Quellmore signed for the depot.' }, { identifiers: ['Tobias Quellmore', 'depot_total'] }],
        { source: { texts: ['Tobias Quellmore signed the lease.'], writes: [] }, sourceKeys: [] });
    const { answer } = await derivedMask(forged, depsOf(d.world).deps, signal());
    const [prose, names] = answer.derived as unknown as [{ masked: string; vocabulary: TextVocabulary }, { identifiers: unknown[]; vocabulary: TextVocabulary }];
    assert.equal(prose.masked, 'Tobias Quellmore signed for the depot.', 'rule 2 keeps the name the source shows');
    for (const phrase of ['tobias', 'quellmore', 'tobias quellmore', 'tobias quellmore signed']) assert.ok(!prose.vocabulary.entries.includes(entryOf(keys, phrase)), phrase);
    assert.ok(prose.vocabulary.entries.includes(entryOf(keys, 'signed for the')), 'the words around the name are entries');
    assert.deepEqual(names.identifiers, [{ holdsMasked: false, holdsClear: true }, { holdsMasked: false, holdsClear: false }]);
    assert.deepEqual(names.vocabulary.entries, clearTextVocabulary(keys, 'depot_total').entries, 'an identifier holding the name gives none');
});

// @lesson -- red with the sources read unauthenticated (derivedMask.ts, authenticated): a name in clear the core added to a source text,
// which rule 2 then keeps in a derived text, passes; red with a text's phrases of one word alone asked, its words all the page's in another
// order pass.
test('@lesson every source text is authenticated by its MAC before any rule reads a word: a name in clear added, the page\'s words in another order, another unit\'s entries, refused source_unauthentic, the model never read; the page and a passage cut from it, by the page\'s entries, answered', async () => {
    const d = await derivedWorld();
    const page = d.source.masked;
    const entries = d.source.vocabulary.entries;
    const run = async (texts: readonly string[], macs: ReadonlyArray<readonly string[]>, macOf: readonly number[]) => {
        const { deps, ner } = depsOf(d.world);
        return { refusal: await refusalOf(() => derivedMask(d.call(DERIVED, { source: { texts, writes: [d.write], macs, macOf } }), deps, signal())), read: ner.calls.length > 0 };
    };
    assert.deepEqual(await run([page], [entries], [0]), { refusal: 'answered', read: true }, 'the page, by its own entries');
    const passage = page.slice(page.indexOf('The annual fee'));
    assert.deepEqual(await run([page, passage], [entries], [0, 0]), { refusal: 'answered', read: true }, 'a passage cut from it where a word ends, by its page\'s');
    const refused = { refusal: 'source_unauthentic', read: false };
    assert.deepEqual(await run([`${page} Corvin Haldane signed.`], [entries], [0]), refused, 'a name in clear added');
    assert.deepEqual(await run(['The annual fee payable is March 2025.'], [entries], [0]), refused, 'the page\'s words in another order: its phrases of two words new');
    assert.deepEqual(await run([page, 'Corvin Haldane signed.'], [entries, []], [0, 1]), refused, 'a text of no entry');
    const keys = d.world.custody.openRoot(WORKSPACE, d.world.root);
    const another = maskedTextEntries(keys, 'Corvin Haldane signed.').vocabulary.entries;
    assert.deepEqual(await run([page, 'Corvin Haldane signed.'], [entries, another], [1, 0]), refused, 'each text by another\'s entries');
    assert.deepEqual(await run([page, 'Corvin Haldane signed.'], [entries, another], [0, 1]), { refusal: 'answered', read: true }, 'the control: each by its own');
});

// @lesson -- red with a typed record's lines proved by its unit's entries (derivedMask.ts, authenticated's binding), or its digest made over an
// identity's type or over text a tag's form can write (tags/vocabulary.ts, recordMacOf): another record's word or tag, or a tag's form written as
// text, in its lines passed, or a type its first stage gave a tag refused it.
test('@lesson a typed record\'s lines bound to their record are proved by their digest alone: its lines as written, an identity\'s tag of another type answered; another record\'s word, tag or binding, or a tag written as text where it stood, refused source_unauthentic, the model never read', async () => {
    const d = await derivedWorld();
    const keys = d.world.custody.openRoot(WORKSPACE, d.world.root);
    const lines = 'berth: North tower\nprice: [AMOUNT_0123456789abcdef_1]\nquoted_by: [PERSON_a1a1a1a1a1a1a1a1]';
    const record = { space: SPACE, write: '0123456789abcdef', version: `typ_${'5'.repeat(24)}@1`, ordinal: 0 };
    const mac = recordMacOf(keys, record, lines);
    const run = async (text: string, bound = record) => {
        const { deps, ner } = depsOf(d.world);
        const source = { texts: [d.source.masked, text], writes: [d.write], macs: [d.source.vocabulary.entries, []], macOf: [0, 1], records: [{ at: 1, ...bound, mac }] };
        return { refusal: await refusalOf(() => derivedMask(d.call(DERIVED, { source }), deps, signal())), read: ner.calls.length > 0 };
    };
    assert.deepEqual(await run(lines), { refusal: 'answered', read: true }, 'its lines as written, no entry of them');
    assert.deepEqual(await run(lines.replace('[PERSON_', '[ORGANIZATION_')), { refusal: 'answered', read: true }, 'an identity\'s tag of another type: one its first stage may give');
    const refused = { refusal: 'source_unauthentic', read: false };
    assert.deepEqual(await run(lines.replace('tower', 'grove')), refused, 'another record\'s word');
    assert.deepEqual(await run(lines.replace('_1]', '_2]')), refused, 'another value\'s tag');
    assert.deepEqual(await run(lines.replace('[PERSON_a1a1a1a1a1a1a1a1]', '[#a1a1a1a1a1a1a1a1]')), refused, 'an identity\'s tag written as text');
    const literal = lines.replace('North tower', 'North [#a1a1a1a1a1a1a1a1]');
    const literalMac = recordMacOf(keys, record, literal);
    assert.notEqual(literalMac, recordMacOf(keys, record, literal.replace('[#a1a1a1a1a1a1a1a1]', '[PERSON_a1a1a1a1a1a1a1a1]')), 'a text and a tag, two digests');
    for (const bound of [{ ...record, ordinal: 1 }, { ...record, write: 'fedcba9876543210' }, { ...record, version: `typ_${'5'.repeat(24)}@2` }]) {
        assert.deepEqual(await run(lines, bound), refused, `another record's binding: ${JSON.stringify(bound)}`);
    }
});

// @lesson -- red with a phrase's form lowered whole (tags/vocabulary.ts, vocabularyForm): JavaScript lowers a capital sigma by what follows
// it, so a passage cut after "Ε.Σ." writes ς where its page writes σ, and derived.mask refuses an honest source, source_unauthentic.
test('@lesson a passage cut after a capital sigma and a mark, where a word ends, is vouched for by its page\'s entries: the sigma one letter whatever follows it', async () => {
    const page = 'Η σύμβαση χρηματοδοτείται από το πρόγραμμα Ε.Σ.Π.Α. και ολοκληρώνεται στην ΟΔΟΣ.ΑΘΗΝΩΝ εντός του έτους.';
    const d = await derivedWorld(page);
    const masked = d.source.masked;
    assert.ok(masked.includes('Ε.Σ.Π.Α.') && masked.includes('ΟΔΟΣ.ΑΘΗΝΩΝ'), masked);
    const run = async (texts: readonly string[]) => {
        const { deps } = depsOf(d.world, []);
        return refusalOf(() => derivedMask(d.call([{ text: 'A brief of the contract.' }], { source: { texts, writes: [d.write], macs: [d.source.vocabulary.entries], macOf: texts.map(() => 0) } }), deps, signal()));
    };
    for (const cut of ['Ε.Σ.', 'ΟΔΟΣ.']) {
        const end = masked.indexOf(cut) + cut.length;
        assert.equal(await run([masked.slice(0, end)]), 'answered', `a cut after "${cut}"`);
    }
    assert.equal(await run([`${masked} ΟΔΟΣ ΚΕΝΤΡΟΥ`]), 'source_unauthentic', 'the control: a word the page does not show');
});

// @lesson -- red with the entries of what rule 2 keeps never answered (derivedMask.ts, keptEntries): a brief's leaf that kept a name on its
// source's word, sent back as a later call's source with what the core stored of it, is refused, its records never written.
test('@lesson a derived text that keeps a stretch on its source\'s word answers the entries of what it keeps apart: with its vocabulary, every phrase of it, so that, stored and sent back as a later call\'s source, it is authenticated whole; one that keeps nothing answers none', async () => {
    const d = await derivedWorld();
    const keys = d.world.custody.openRoot(WORKSPACE, d.world.root);
    const forged = d.call([{ text: 'Tobias Quellmore signed for the depot.' }, { text: 'The depot was swept.' }],
        { source: { texts: ['Tobias Quellmore signed the lease.'], writes: [] }, sourceKeys: [] });
    const { answer } = await derivedMask(forged, depsOf(d.world).deps, signal());
    const [kept, plain] = answer.derived as unknown as Array<{ masked: string; vocabulary: TextVocabulary; keptEntries: string[] }>;
    assert.equal(kept!.masked, 'Tobias Quellmore signed for the depot.', 'the control: rule 2 keeps the name');
    assert.deepEqual([...kept!.vocabulary.entries, ...kept!.keptEntries].sort(), maskedTextEntries(keys, kept!.masked).vocabulary.entries, 'every phrase of the text, the two apart');
    assert.ok(kept!.keptEntries.includes(entryOf(keys, 'tobias quellmore')), 'the name\'s phrase among those kept');
    assert.deepEqual(plain!.keptEntries, [], 'a text that keeps nothing');
    // Stored, then a later call's source: by its vocabulary and what it keeps, answered; by its vocabulary alone, refused.
    const again = (macs: readonly string[]) => derivedMask(d.call([{ text: 'A note.' }], { source: { texts: [kept!.masked], writes: [], macs: [macs], macOf: [0] }, sourceKeys: [] }),
        depsOf(d.world).deps, signal());
    assert.equal(await refusalOf(() => again([...kept!.vocabulary.entries, ...kept!.keptEntries])), 'answered');
    assert.equal(await refusalOf(() => again(kept!.vocabulary.entries)), 'source_unauthentic', 'the vocabulary alone vouches for none of what it keeps');
});

test('@lesson an identifier holding a value rule 2 keeps on the source\'s word gives no entry: an amount, a street, a date of birth, alone or beside another identifier', async () => {
    const d = await derivedWorld();
    const keys = d.world.custody.openRoot(WORKSPACE, d.world.root);
    const reads: readonly DoubleName[] = [{ surface: '4,500 dollars', category: 'amount' }, { surface: '12 Quenfeld Lane', category: 'street' },
        { surface: '14 March 1985', category: 'dob' }];
    for (const [source, identifiers, own] of [
        ['The rent was 4,500 dollars then.', ['4,500 dollars'], []],
        ['They live at 12 Quenfeld Lane.', ['12 Quenfeld Lane'], []],
        ['Born 14 March 1985.', ['14 March 1985'], []],
        ['The rent was 4,500 dollars then.', ['depot_total', '4,500 dollars'], ['depot_total']],
    ] as Array<[string, string[], string[]]>) {
        // A call whose source the core writes itself: a text that shows the value in clear, and no source write.
        const forged = d.call([{ identifiers }], { source: { texts: [source], writes: [] }, sourceKeys: [] });
        const { answer, counts } = await derivedMask(forged, depsOf(d.world, reads).deps, signal());
        const [list] = answer.derived as unknown as [{ identifiers: Array<{ holdsMasked: boolean; holdsClear: boolean }>; vocabulary: TextVocabulary }];
        assert.equal(counts.sourceClear, 1, `rule 2 keeps the value the source shows: ${source}`);
        assert.ok(list.identifiers.every((i) => !i.holdsMasked), source);
        const expected = own.flatMap((word) => clearTextVocabulary(keys, word).entries);
        assert.deepEqual([...list.vocabulary.entries].sort(), [...expected].sort(), `only the identifiers that hold no such value give entries: ${identifiers.join(', ')}`);
    }
});

/** An invented word past a phrase's bound: 280 letters, in lower case, as a ledger's code of no name and no value. */
const LONG = 'thrennvale'.repeat(28);

// @lesson -- red with the words past the phrase's bound left unread (derivedMask.ts, authenticated; tags/vocabulary.ts, phrasesOf): a
// source of one word of 257 units passes with no entry, and rule 2 keeps in clear a name of that length the core wrote into a source.
test('@lesson every word of a source text is vouched for, whatever its length: one of 256 units by its phrase\'s entry, one of 257 by its own apart; with none, refused source_unauthentic before the model reads, a name of that length the core wrote in among them', async () => {
    const d = await derivedWorld();
    const keys = d.world.custody.openRoot(WORKSPACE, d.world.root);
    const run = async (text: string, mac: readonly string[], derived = 'An ordinary note.', names: readonly DoubleName[] = []) => {
        const { deps, ner } = depsOf(d.world, names);
        const call = d.call([{ text: derived }], { source: { texts: [text], writes: [], macs: [mac], macOf: [0] }, sourceKeys: [] });
        return { refusal: await refusalOf(() => derivedMask(call, deps, signal())), read: ner.calls.length > 0 };
    };
    for (const units of [PHRASE_MOST_UNITS, PHRASE_MOST_UNITS + 1]) {
        const word = 'q'.repeat(units);
        const { vocabulary, uncounted } = maskedTextEntries(keys, word);
        assert.deepEqual([vocabulary.entries.length, uncounted.length], units > PHRASE_MOST_UNITS ? [0, 1] : [1, 0], `${units} units: its entry, counted or apart`);
        assert.deepEqual(await run(word, []), { refusal: 'source_unauthentic', read: false }, `${units} units, no entry`);
        assert.deepEqual(await run(word, [...vocabulary.entries, ...uncounted]), { refusal: 'answered', read: true }, `${units} units, by its entry`);
    }
    // A name of 257 units the core wrote into a source, which rule 2 would keep in the derived text that copies it.
    const name = 'Q'.repeat(PHRASE_MOST_UNITS + 1);
    assert.deepEqual(await run(name, [], name, [nameOf(name, 'PERSON')]), { refusal: 'source_unauthentic', read: false }, 'a long name in no unit');
});

// @lesson -- red with the long word's entry left out of the ingest's answer (ingestMask.ts, uncountedEntries): the page's honest word is
// vouched for by nothing, and every later call that reads the page as its source is refused.
test('@lesson a long word inside an authentic page is vouched for by its entry, answered apart: the page answered; one word more, short or long, refused; its unit without the word\'s entry, its vocabulary alone, refused', async () => {
    const d = await derivedWorld(`${SOURCE} The ledger code is ${LONG}.`);
    const keys = d.world.custody.openRoot(WORKSPACE, d.world.root);
    const page = d.source.masked;
    assert.ok(page.includes(LONG), `the control: the word in clear, ${page.slice(-40)}`);
    assert.deepEqual(d.source.uncountedEntries, [entryOf(keys, LONG)], 'the long word\'s entry, apart');
    assert.ok(!d.source.vocabulary.entries.includes(entryOf(keys, LONG)), 'and none of the vocabulary\'s');
    const run = async (texts: readonly string[], mac: readonly string[]) => {
        const { deps, ner } = depsOf(d.world);
        return { refusal: await refusalOf(() => derivedMask(d.call(DERIVED, { source: { texts, writes: [d.write], macs: [mac], macOf: texts.map(() => 0) } }), deps, signal())), read: ner.calls.length > 0 };
    };
    const unit = [...d.source.vocabulary.entries, ...d.source.uncountedEntries];
    assert.deepEqual(await run([page], unit), { refusal: 'answered', read: true }, 'the page, by its unit');
    const passage = page.slice(page.indexOf('The ledger code'));
    assert.deepEqual(await run([passage], unit), { refusal: 'answered', read: true }, 'a passage of it holding the word, by its page\'s unit');
    const refused = { refusal: 'source_unauthentic', read: false };
    assert.deepEqual(await run([`${page} Quorvel`], unit), refused, 'a short word added');
    assert.deepEqual(await run([`${page} ${'velt'.repeat(70)}`], unit), refused, 'a long word added');
    assert.deepEqual(await run([page.replace(LONG, `${LONG}x`)], unit), refused, 'the long word lengthened by a letter');
    assert.deepEqual(await run([page], d.source.vocabulary.entries), refused, 'the page\'s unit without the word\'s entry, its vocabulary alone');
});

// @lesson -- red with the long word's entry left out of a derived text's answer (derivedMask.ts, keptEntries): a brief that copied the
// page's long word is stored with no entry of it, and the third stage, reading the brief as its source, is refused.
test('@lesson a derived text\'s long word is answered apart among the entries its vocabulary leaves out, whether the text keeps a stretch on its source\'s word or none: stored and sent back as a later call\'s source, authenticated whole; by its vocabulary alone, refused', async () => {
    const d = await derivedWorld();
    const keys = d.world.custody.openRoot(WORKSPACE, d.world.root);
    const forged = d.call([{ text: `Tobias Quellmore signed for the depot ${LONG}.` }, { text: `The depot code ${LONG} stands.` }],
        { source: { texts: ['Tobias Quellmore signed the lease.'], writes: [] }, sourceKeys: [] });
    const { answer } = await derivedMask(forged, depsOf(d.world).deps, signal());
    const [kept, plain] = answer.derived as unknown as Array<{ masked: string; vocabulary: TextVocabulary; keptEntries: string[] }>;
    assert.ok(kept!.masked.startsWith('Tobias Quellmore') && plain!.masked.includes(LONG), 'the controls: rule 2 keeps the name; the word in clear');
    for (const [what, text] of [['keeping a stretch', kept!], ['keeping none', plain!]] as const) {
        assert.ok(text.keptEntries.includes(entryOf(keys, LONG)) && !text.vocabulary.entries.includes(entryOf(keys, LONG)), `${what}: the long word apart`);
        const whole = maskedTextEntries(keys, text.masked);
        assert.deepEqual([...text.vocabulary.entries, ...text.keptEntries].sort(), [...whole.vocabulary.entries, ...whole.uncounted].sort(), `${what}: every phrase and word, the two apart`);
        const again = (macs: readonly string[]) => derivedMask(d.call([{ text: 'A note.' }], { source: { texts: [text.masked], writes: [], macs: [macs], macOf: [0] }, sourceKeys: [] }),
            depsOf(d.world).deps, signal());
        assert.equal(await refusalOf(() => again([...text.vocabulary.entries, ...text.keptEntries])), 'answered', what);
        assert.equal(await refusalOf(() => again(text.vocabulary.entries)), 'source_unauthentic', `${what}: the vocabulary alone`);
    }
});
