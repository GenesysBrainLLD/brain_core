// The model's readings of a text whose script writes no space between its words (spaced.ts): its words spaced, its readings back on the
// text's own offsets; a text with spaces sent as written. On the NER's double. Every name is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WINDOW_PLAN } from './model.ts';
import { detectSpaced, wordsSpaced } from './spaced.ts';
import { nerDouble } from './testing/nerDouble.ts';
import { contentTokens, MAX_MODEL_TOKENS, modelTokens } from './tokens.ts';
import { modelView, windowsOf } from './windows.ts';

// @lesson -- red with a text of a script written with no space between its words sent as written (spaced.ts, wordsSpaced, detectSpaced):
// the model's word splitter reads a clause as one word, and "東京沿岸技術研究機構" or "李明" inside it as no name, left in clear in every passage.
test('@lesson a text of a script written with no space between its words is sent with its words spaced, its readings on the text\'s own offsets; a text with spaces, as written', async () => {
    const text = '東京沿岸技術研究機構の研究者と李明が来ました。';
    const port = nerDouble({ names: [{ surface: '東京沿岸技術研究機構', category: 'organization' }, { surface: '李明', category: 'person' }] });
    const spans = await detectSpaced(port, text, WINDOW_PLAN, new AbortController().signal);
    assert.deepEqual(spans.map((s) => [text.slice(s.start, s.end), s.category]), [['東京沿岸技術研究機構', 'organization'], ['李明', 'person']]);
    assert.deepEqual(port.calls.map((c) => c.texts), [['東京 沿岸 技術 研究 機構 の 研究者 と 李 明 が 来 ま した。']], 'its words spaced');
    const thai = 'ศูนย์วิจัยเทคโนโลยีชายฝั่งกรุงเทพได้ลงนามกับสมชาย';
    const read = await detectSpaced(nerDouble({ names: [{ surface: 'สมชาย', category: 'person' }] }), thai, WINDOW_PLAN, new AbortController().signal);
    assert.deepEqual(read.map((s) => thai.slice(s.start, s.end)), ['สมชาย'], 'a name glued to the words before it');
    assert.equal(wordsSpaced('ผู้รับOdalys Brandtมาถึง')?.text, 'ผู้รับ Odalys Brandt มา ถึง', 'a name glued to a script of no case');
    const latin = nerDouble({ names: [{ surface: 'Kestrel Holdings', category: 'organization' }] });
    await detectSpaced(latin, 'Paid Kestrel Holdings today.', WINDOW_PLAN, new AbortController().signal);
    assert.deepEqual(latin.calls.map((c) => c.texts), [['Paid Kestrel Holdings today.']], 'the control: as written');
});

// @lesson -- red with whether a text is past the model's tokens read on its spaced view (spaced.ts, detectSpaced; windows.ts, urlText): a page
// past them as admitted, its spaced view within them in eight windows, reads no URL's own text and leaves a name in a URL in clear; one
// within them, its spaced view past them, reads its URLs' own text.
test('@lesson whether a text is past the model\'s tokens is read on it as admitted, never on its spaced view: a page past them whose spaced view holds fewer reads its URLs\' own text in eight windows, a person in it read; one within them whose spaced view holds more reads none', async () => {
    const url = 'Profile: https://staff.example.org/people/marta-rossi/contact';
    const fill = 'Quiet notes on the weather and the river, kept for the archive. ';
    const cases = [
        { page: `${url}\n${fill.repeat(135)}\n${'在GitHub上用TypeScript和JavaScript写的React组件。'.repeat(200)}`, past: true },
        { page: `${url}\n${fill.repeat(193)}\n${'我们在河边散步，记下了天气和河水的样子，留作档案。'.repeat(120)}`, past: false },
    ];
    for (const { page, past } of cases) {
        const view = wordsSpaced(page)!.text;
        assert.deepEqual([contentTokens(page) > MAX_MODEL_TOKENS, modelTokens(modelView(view)) > MAX_MODEL_TOKENS, windowsOf(view, WINDOW_PLAN).length], [past, !past, 8], 'the case');
        const port = nerDouble({ names: [{ surface: 'marta rossi', category: 'person' }] });
        const spans = await detectSpaced(port, page, WINDOW_PLAN, new AbortController().signal);
        assert.equal(port.calls[0]!.texts.length, past ? 9 : 8, past ? 'eight windows and the URLs\' own text' : 'eight windows alone');
        assert.equal(spans.some((s) => s.fromUrl === true && page.slice(s.start, s.end).includes('marta')), past, 'the person in the URL');
    }
});
