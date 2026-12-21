import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LOCALE, maskedBy, PIPELINE_VERSION, stampText } from './maskedBy.ts';
import { DEFAULT_PROFILE, profileOf } from './categories.ts';
import { DETECTORS_DATA } from './detectors/index.ts';
import { NER_CONFIGURATION, NER_MODEL, type NerDescription } from './ner/model.ts';
import type { NerIdentity } from './ner/port.ts';

const NER: NerIdentity = { model: 'example/ner-model', revision: '0123456789abcdef0123456789abcdef01234567', threshold: 0.5, labels: 'labels/1', runtime: 'onnxruntime-node 1.0.0, cpu' };
const WINDOWS = { width: 2000, overlap: 256, widthTokens: 2304, overlapTokens: 384 };

test('the stamp names the schema, the pipeline, the model, the filter, the detectors\' data, the locale, the windows, the root\'s generation, the registry\'s and the profile', () => {
    const stamp = maskedBy(NER, null, WINDOWS, 3, 17, DEFAULT_PROFILE);
    assert.deepEqual(Object.keys(stamp).sort(), ['detectors', 'locale', 'ner', 'pipeline', 'privacyFilter', 'profile', 'registryGeneration', 'rootGeneration', 'schema', 'windows']);
    assert.equal(stamp.rootGeneration, 3);
    assert.equal(stamp.registryGeneration, 17);
    assert.equal(maskedBy(NER, null, WINDOWS, 3, null, DEFAULT_PROFILE).registryGeneration, null, 'none named: null, never 0, which is the empty registry');
    assert.deepEqual(stamp.windows, WINDOWS);
    assert.equal(stamp.schema, 'gbtag/1');
    assert.equal(stamp.pipeline, PIPELINE_VERSION);
    assert.equal(stamp.locale, 'en');
    assert.equal(LOCALE, 'en');
    assert.deepEqual(stamp.ner, { ...NER, configuration: NER_CONFIGURATION });
    assert.match(stamp.ner.configuration, /^[0-9a-f]{64}$/);
    assert.equal(stamp.privacyFilter, null);
    assert.deepEqual(Object.keys(stamp.detectors).sort(), ['jurisdictions', 'lists', 'publicSuffixList']);
    assert.equal(stamp.detectors.jurisdictions, 'US+GB');
});

test('@lesson the pipeline\'s version is raised with what it masks: pipeline/9', () => {
    // The stamp names the pipeline that masked a family, raised with every change of what it masks, so that a remasking campaign tells two
    // maskers apart; the profile a write was masked under is stamped beside it.
    assert.equal(PIPELINE_VERSION, 'pipeline/9');
    assert.equal(maskedBy(NER, null, WINDOWS, 0, null, DEFAULT_PROFILE).pipeline, 'pipeline/9');
});

test('its text is canonical: keys sorted at every level, no whitespace, the same bytes however the input was built', () => {
    const reordered: NerIdentity = { runtime: NER.runtime, labels: NER.labels, threshold: NER.threshold, revision: NER.revision, model: NER.model };
    assert.equal(stampText(maskedBy(reordered, null, WINDOWS, 0, null, DEFAULT_PROFILE)), stampText(maskedBy(NER, null, WINDOWS, 0, null, DEFAULT_PROFILE)));
    const text = stampText(maskedBy(NER, { model: 'example/filter', revision: 'abc' }, WINDOWS, 0, null, DEFAULT_PROFILE));
    assert.ok(text.startsWith('{"detectors":{"jurisdictions":"US+GB","lists":"'), text.slice(0, 60));
    assert.ok(!/\s/.test(text.replace(/"[^"]*"/g, '""')), 'no whitespace outside strings');
    assert.deepEqual(JSON.parse(text), JSON.parse(JSON.stringify(maskedBy(NER, { model: 'example/filter', revision: 'abc' }, WINDOWS, 0, null, DEFAULT_PROFILE))));
});

test('two stamps are one masker only when every field is equal: each field changed alone is another masker', () => {
    const base = maskedBy(NER, null, WINDOWS, 0, null, DEFAULT_PROFILE);
    assert.equal(stampText(maskedBy({ ...NER }, null, WINDOWS, 0, null, DEFAULT_PROFILE)), stampText(base), 'the permission: the same masker stamped twice');
    for (const changed of [
        maskedBy({ ...NER, model: 'example/other' }, null, WINDOWS, 0, null, DEFAULT_PROFILE),
        maskedBy({ ...NER, revision: 'f'.repeat(40) }, null, WINDOWS, 0, null, DEFAULT_PROFILE),
        maskedBy({ ...NER, threshold: 0.51 }, null, WINDOWS, 0, null, DEFAULT_PROFILE),
        maskedBy({ ...NER, labels: 'labels/2' }, null, WINDOWS, 0, null, DEFAULT_PROFILE),
        maskedBy({ ...NER, runtime: 'onnxruntime-node 1.0.0, mps' }, null, WINDOWS, 0, null, DEFAULT_PROFILE),
        maskedBy(NER, { model: 'example/filter', revision: 'abc' }, WINDOWS, 0, null, DEFAULT_PROFILE),
        { ...base, pipeline: 'pipeline/1' },
        { ...base, detectors: { ...base.detectors, publicSuffixList: 'another' } },
        { ...base, locale: 'it' as 'en' },
        maskedBy(NER, null, { ...WINDOWS, overlap: 255 }, 0, null, DEFAULT_PROFILE),
        maskedBy(NER, null, { ...WINDOWS, width: 1999 }, 0, null, DEFAULT_PROFILE),
        // The windows' width and overlap in the model's tokens: windows cut otherwise, other spans near a cut.
        maskedBy(NER, null, { ...WINDOWS, widthTokens: 2048 }, 0, null, DEFAULT_PROFILE),
        maskedBy(NER, null, { ...WINDOWS, overlapTokens: 256 }, 0, null, DEFAULT_PROFILE),
        // Another generation of the root mints other ids: another masker, with the same code and model.
        maskedBy(NER, null, WINDOWS, 1, null, DEFAULT_PROFILE),
        // Another generation of the registry, or one named where none was: decided against another registry, with the same masker.
        maskedBy(NER, null, WINDOWS, 0, 0, DEFAULT_PROFILE),
        maskedBy(NER, null, WINDOWS, 0, 1, DEFAULT_PROFILE),
        // Another profile: its version alone, or its categories alone -- what a change of profile masks otherwise.
        maskedBy(NER, null, WINDOWS, 0, null, profileOf([], 1)),
        maskedBy(NER, null, WINDOWS, 0, null, profileOf(['city'])),
    ]) {
        assert.notEqual(stampText(changed), stampText(base), stampText(changed).slice(0, 120));
    }
});

test('the model\'s configuration is the digest of what of its description can change a span: each such value changed alone is another masker, the licence and the limits are not', () => {
    const base = maskedBy(NER, null, WINDOWS, 0, null, DEFAULT_PROFILE);
    assert.equal(stampText(maskedBy(NER, null, WINDOWS, 0, null, DEFAULT_PROFILE, NER_MODEL)), stampText(base), 'NER_MODEL is the description by default');
    // The permission: the same description built in another order of its keys is the same digest (canonical JSON).
    const reordered = Object.fromEntries(Object.entries(NER_MODEL).reverse()) as unknown as NerDescription;
    assert.equal(stampText(maskedBy(NER, null, WINDOWS, 0, null, DEFAULT_PROFILE, reordered)), stampText(base));
    const labels = NER_MODEL.labels.map((l) => [...l] as [string, string, number]);
    const withLabel = (k: number, patch: Partial<{ 0: string; 1: string; 2: number }>) => labels.map((l, i) => (i === k ? Object.assign([...l], patch) as typeof l : l));
    for (const model of [
        { ...NER_MODEL, labels: [...labels, ['nickname', 'username', 0.5] as [string, string, number]] },
        { ...NER_MODEL, labels: withLabel(2, { 0: 'town' }) },
        { ...NER_MODEL, labels: withLabel(2, { 1: 'region' }) },
        { ...NER_MODEL, labels: withLabel(2, { 2: 0.41 }) },
        { ...NER_MODEL, labels: labels.slice(1) },
        { ...NER_MODEL, limits: { ...NER_MODEL.limits, threads: 6 } },
        { ...NER_MODEL, files: NER_MODEL.files.map((f, i) => (i === 2 ? { ...f, sha256: '0'.repeat(64) } : f)) },
        { ...NER_MODEL, library: 'gliner2==2.1.1' },
        { ...NER_MODEL, threshold: 0.03 },
        { ...NER_MODEL, labelsVersion: 'cat2' },
        // The labels in another order: the model reads them in theirs.
        { ...NER_MODEL, labels: [...labels].reverse() },
    ]) {
        const changed = maskedBy(NER, null, WINDOWS, 0, null, DEFAULT_PROFILE, model);
        assert.notEqual(stampText(changed), stampText(base));
        // Alone: the stamp differs in the configuration and nowhere else.
        assert.deepEqual({ ...changed, ner: { ...changed.ner, configuration: base.ner.configuration } }, base);
    }
    // What changes no span changes no stamp: the licence, and the limits that refuse or queue a call (each text is read
    // alone). A stamp that moved with them would start a remasking for nothing.
    for (const model of [
        { ...NER_MODEL, licence: 'MIT' },
        { ...NER_MODEL, limits: { ...NER_MODEL.limits, maxChars: 2999 } },
        { ...NER_MODEL, limits: { ...NER_MODEL.limits, maxTexts: 4, maxQueued: 16 } },
    ]) {
        assert.equal(stampText(maskedBy(NER, null, WINDOWS, 0, null, DEFAULT_PROFILE, model)), stampText(base));
    }
});

test('the detectors\' data is pinned: a word list of words.ts, a legal form, an IBAN length or the Public Suffix List changed without a new pin is red here', () => {
    // A list held in a detector's own code is code, under the pipeline's version: this pin does not see it.
    assert.equal(DETECTORS_DATA.publicSuffixList,
        '2026-10-22_08-36-41_UTC/8437e5262f13305f94087abe699b4fe2be1d1de8/da9851a20e8c9df57adbd20af589dfc80f780ce3c1a369a8a18abedda0b79bc8');
    assert.match(DETECTORS_DATA.lists, /^[0-9a-f]{64}$/);
    assert.equal(DETECTORS_DATA.lists, LISTS_PIN);
});

/**
 * The digest of the detectors' word lists as their modules write them: a list changed is a new pin and a new pipeline version, so that
 * no masker masks with other lists under the same version.
 */
const LISTS_PIN = '91b95646d28edd8dc6e4574cc5d1c9cff0eacbbbe104a4ef2c18833133df9cfb';

// @lesson -- red with the stamp naming no profile, or its categories in the order given (maskedBy.ts, profileStamp): two maskings under one
// profile stamped apart, and a masking under no version.
test('@lesson the stamp names the profile the masking ran under: its version, and the categories it switches off in the categories\' order, whatever order they were given in', () => {
    assert.deepEqual(maskedBy(NER, null, WINDOWS, 0, null, DEFAULT_PROFILE).profile, { version: 0, off: [] });
    assert.deepEqual(maskedBy(NER, null, WINDOWS, 0, null, profileOf(['site', 'person', 'city'], 4)).profile, { version: 4, off: ['person', 'city', 'site'] });
});
