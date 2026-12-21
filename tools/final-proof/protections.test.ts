// The final proof's checks of the three protections (protections.ts) on records written here: which values of the corpus are looked
// for, where a value stands in clear, which requests to the provider are a release's and whose mark each may show, and which values an
// answer of a masked reach may read -- each red where the check would call a protection kept that is not, or broken that is.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callOf, corpusValues, foundIn, inClearByClass, markOfRelease, openingsChecked, openingsKept, placesOf, providerHeld, stageAnswersHeld, withinKey } from './protections.ts';
import type { ProofQuestion } from './questions.ts';
import type { Exchange } from './relay.ts';

const exchange = (body: unknown, path = '/v1/chat/completions'): Exchange => ({ at: 'TEST', method: 'POST', path, status: 200, request: JSON.stringify(body), response: null, ms: 1 });
const OPENING = 'Q'.repeat(43);

/** A question of the frozen file's shape: its text, its mark, and the amounts it writes. */
const question = (id: string, text: string, mark: string, amounts: readonly string[] = []): ProofQuestion => ({
    id, project: 'TESTP', text, asks: ['who'], names: [{ name: mark, kind: 'public', type: 'ORGANIZATION' }], amounts: [...amounts], mark: { name: mark, kind: 'public' },
    expect: [{ value: 'TEST value', kind: 'person', forms: [], document: 'TESTP-d1', line: 1 }], documents: ['TESTP-d1'],
});

// @lesson -- red with a bare sum of money taken for no amount, or a count or a rate taken for one (protections.ts, corpusValues): a salary
// written with no sign never looked for, its column in clear in the core and at the provider counted nowhere; or "2,318 reports", "30%" or
// "$0.00" called a broken protection; red with a sum of its magnitude or beside its currency's code, or a name of two words in lower case,
// never looked for.
test('@lesson the values looked for: each mention of three characters or more, its capitals and, of two words, its lower case, and each sum of money its questions write, with and without its sign; no count, rate or nothing', () => {
    const q = question('TESTP-1', 'Who earns from 52917 to 53104 for 612 pages, near £1,250, after GBP 318507, $1.5 million and 471236 GBP, when OFTQ received 2,318 reports, 30% of them for $0.00?',
        'Halvercombe Lettings', ['52917', '53104', '612 pages', '£1,250', 'GBP 318507', '$1.5 million', '471236', '2,318', '30%', '$0.00']);
    const answer = { ...q, expect: [{ value: '87500', kind: 'amount' as const, forms: ['£87,500'], document: 'TESTP-d1', line: 1 }, { value: '157', kind: 'amount' as const, forms: ['157 pages'], document: 'TESTP-d1', line: 2 }] };
    const values = corpusValues(['Corvin Ashdale', 'Thessaly', 'UK', 'TBQ'], [answer]);
    assert.deepEqual([...values].sort(), ['$1.5 million', '1.5 million', '1,250', '471236', '318507', '52917', '53104', '87,500', '87500', 'THESSALY', 'Thessaly', 'TBQ', 'GBP 318507',
        'CORVIN ASHDALE', 'Corvin Ashdale', 'corvin ashdale', '£1,250', '£87,500'].sort());
});

// @lesson -- red with a value found inside a longer word (protections.ts, foundIn): "Ashdale" in "Ashdalewood", three letters inside a
// ciphertext's base64url, or "600" inside "600.9", called a value in clear; red with a value missed beside a hyphen, a list's comma or
// zero decimals (standsAt): "Thessaly-based", "Salary,52917,53104" or "£318,507.00" in clear and counted nowhere.
test('@lesson a value is found in clear where it stands as a word of its own, with the words around it; none inside a word, a token or a ciphertext', () => {
    assert.deepEqual(foundIn('the Ashdalewood Trust paid Corvin Ashdale on Friday', ['Ashdale', 'Corvin Ashdale'], 'TEST').map((f) => [f.value, f.around.some((around) => around.includes('Corvin Ashdale'))]), [['Ashdale', true], ['Corvin Ashdale', true]]);
    assert.deepEqual(foundIn('the Ashdalewood Trust paid', ['Ashdale'], 'TEST'), []);
    assert.deepEqual(foundIn('{"envelope":"eyJhbGc_TBQ-x9QmZ3","kid":"x9QmZ3-TBQ-a1"}', ['TBQ'], 'TEST'), [], 'three letters inside a token');
    assert.deepEqual(foundIn('quotas 600.9; span [251,330); item amount 400 currency', ['600', '330', '400'], 'TEST').map((f) => f.value), ['400'], 'a number whole');
    assert.deepEqual(foundIn('a Thessaly-based firm paid £318,507.00; Salary,52917,53104; a band 52917-53104', ['Thessaly', '£318,507', '318,507', '52917', '53104'], 'TEST')
        .map((f) => [f.value, f.places]), [['Thessaly', 1], ['£318,507', 1], ['318,507', 1], ['52917', 2], ['53104', 2]], 'beside a hyphen, a list\'s comma, zero decimals');
});

// @lesson -- red with the places of a value in one text cut at a bound (protections.ts, foundIn): a value the core holds in clear a
// hundred times in one table counted three times, the shares of each cause read off what was cut.
test('@lesson every place of a value in a text is counted, the words around the first three kept', () => {
    const found = foundIn(Array.from({ length: 7 }, (_, i) => `row ${i}: Corvin Ashdale`).join('\n'), ['Corvin Ashdale'], 'TEST');
    assert.deepEqual(found.map((f) => [f.value, f.places, f.around.length]), [['Corvin Ashdale', 7, 3]]);
    assert.equal(placesOf([...found, ...found]), 14);
});

// @lesson -- red with a recorded JSON text searched as it is written (protections.ts, readable): a value that opens a line, or follows a
// tab, read after its escape's letter as the end of a word, and a name the core or the provider holds in clear called kept.
test('@lesson a value in a recorded JSON text is looked for in its decoded strings: after a line\'s end, a tab, in a string itself JSON', () => {
    const body = JSON.stringify({ messages: [{ content: 'Rows:\nCorvin Ashdale\t£1,250' }] });
    const record = JSON.stringify({ at: 'TEST', request: body });
    assert.deepEqual(foundIn(record, ['Corvin Ashdale', '£1,250'], 'TEST').map((f) => f.value), ['Corvin Ashdale', '£1,250'], 'a request\'s body kept as a string of the record');
    const lines = `api ${JSON.stringify({ message: 'TEST', text: 'Lease\nHalvercombe Lettings' })}\nup: Corvin Ashdale, a line of no JSON`;
    assert.deepEqual(foundIn(lines, ['Halvercombe Lettings', 'Corvin Ashdale'], 'TEST').map((f) => f.value), ['Halvercombe Lettings', 'Corvin Ashdale'], 'lines each opened by their writer\'s name');
});

// @lesson -- red with a release told by its model or its schema (protections.ts, callOf): the masker's own completion, on the same model and
// schema, taken for a release; red with any question's mark admitted in a release (protections.ts, markOfRelease, providerHeld): another
// question's marked name, which the masking missed, shown at the provider and counted nowhere; red with a word of its own mark found there,
// or its places counted three at most: the name the asker marked called a value beyond tags, or counted short.
test('@lesson a release is the one message of text its random value opens, with no cache key, and shows its own question\'s mark alone; another question\'s mark there, or a mark in a chat call, is a value in clear', () => {
    const format = { type: 'json_schema', json_schema: { name: 'search_answer', strict: true, schema: {} } };
    assert.deepEqual(callOf(exchange({ model: 'm', messages: [{ role: 'user', content: `${OPENING}\nTEST prompt` }], response_format: format })), { call: 'release', format: 'search_answer', model: 'm' });
    assert.equal(callOf(exchange({ model: 'm', messages: [{ role: 'user', content: `${OPENING}\nTEST prompt` }], response_format: format, prompt_cache_key: 'k' })).call, 'chat');
    assert.equal(callOf(exchange({ model: 'm', messages: [{ role: 'user', content: [{ type: 'text', text: 'TEST prompt' }] }], response_format: format })).call, 'chat');
    assert.equal(callOf(exchange({ model: 'e', input: ['TEST'] }, '/v1/embeddings')).call, 'embeddings');
    const questions = [question('TESTP-1', 'Who signed the lease with Halvercombe Lettings, and when?', 'Halvercombe Lettings'),
        question('TESTP-2', 'Which rule did the TBQ write for the TEST boathouse?', 'TBQ')];
    const prompt = `${OPENING}\nAnswer from the rows.\nThe question: Who signed the lease with Halvercombe Lettings, and when?\n[1] The TBQ wrote to Halvercombe Lettings and Corvin Ashdale.\n[2] Halvercombe Lettings, Halvercombe Lettings.`;
    assert.equal(markOfRelease(prompt.slice(OPENING.length + 1), questions), 'Halvercombe Lettings', 'its question told by its words');
    assert.equal(markOfRelease('The question: Which rule did the [ORGANIZATION_0123456789abcdef] write for the TEST boathouse?', questions), 'TBQ',
        'its question told by its words where the masking left the line its tags alone');
    assert.equal(markOfRelease('No question here.', questions), null);
    assert.equal(markOfRelease('The question: Xyzzy plugh?', questions), null, 'a question that shares no word with any');
    const crossed = [question('TESTP-3', 'Who paid Alpha for Beta?', 'Alpha'), question('TESTP-4', 'Who paid Beta for Alpha?', 'Beta')];
    assert.equal(markOfRelease('The question: Who paid [ORGANIZATION_0123456789abcdef] for Beta?', crossed), 'Beta', 'as many words each: the one whose mark stands in it');
    const held = providerHeld([exchange({ model: 'm', messages: [{ role: 'user', content: prompt }] }),
        exchange({ model: 'm', messages: [{ role: 'user', content: [{ type: 'text', text: 'Halvercombe Lettings' }] }], prompt_cache_key: 'k' }),
        { ...exchange(''), request: '', refused: 'a run of its request\'s credential' }],
    new Set(['Halvercombe Lettings', 'Lettings', 'Corvin Ashdale', 'TBQ']), questions);
    assert.deepEqual([held.releases, held.marksInReleases, held.refused, held.found.map((f) => `${f.value} ${f.where.split(' ')[2]!}`).sort()],
        [1, 4, 1, ['Corvin Ashdale release', 'Halvercombe Lettings chat', 'Lettings chat', 'TBQ release']],
        'its own mark admitted at each of its four places in its release, none of its words found there; another question\'s mark and a name there, and a mark in a chat call, found; a refused record counted');
});

// @lesson -- red with an answer of a masked reach read whole (protections.ts, withinKey): a name its own question wrote, rendered back in
// its tag's place, called a value its key does not let out; or a masked reach's value admitted; red with its text or its rows' unread: a
// value the masking missed, which the model wrote or a passage holds, read by a reader whose key would hide it and counted nowhere.
test('@lesson an answer of a reach that lets no value out renders none but those its own question writes, and its text holds no value of the corpus in clear but its question\'s; the clear\'s reaches read any', () => {
    const reply = { answer: { values: [{ tag: '[ORGANIZATION_0123456789abcdef]', value: 'OFTQ' }, { tag: '[PERSON_0123456789abcdef]', reason: 'not_held' }] }, data: [{ values: [{ tag: '[PERSON_fedcba9876543210]', value: 'Mireille Tobbart' }] }] };
    assert.deepEqual(withinKey('cone_default', reply, 'Who at OFTQ spoke?'), { within: false, values: ['Mireille Tobbart'], inClear: [] });
    assert.deepEqual(withinKey('levels_mask', { answer: reply.answer }, 'Who at OFTQ spoke?'), { within: true, values: [], inClear: [] });
    assert.equal(withinKey('levels_mask', { answer: { values: [{ tag: '[PERSON_0123456789abcdef]', value: 'Ashdale' }] } }, 'Who at the Ashdalewood Trust spoke?').within, false,
        'a value its question holds inside a longer word is rendered all the same');
    assert.deepEqual(withinKey('levels_mask', { answer: reply.answer }, 'Who at the Ashdalewood Trust spoke?', 'Ashdale spoke for it.', new Set(['Ashdale'])).inClear, ['Ashdale'],
        'a value its question holds inside a longer word is no value it writes');
    assert.deepEqual(withinKey('host_unknown', {}, 'Who spoke?', 'Corvin Ashdale, of [ORGANIZATION_0123456789abcdef], spoke.', new Set(['Corvin Ashdale', 'OFTQ'])).inClear, ['Corvin Ashdale']);
    assert.deepEqual(withinKey('cone_default', { data: [{ text: 'Corvin Ashdale wrote it.', brief: { kind: 'TEST', title: 'A letter to OFTQ' } }] }, 'Who spoke?', '[PERSON_0123456789abcdef] spoke.',
        new Set(['Corvin Ashdale', 'OFTQ'])).inClear, ['Corvin Ashdale', 'OFTQ'], 'a row\'s text and its brief, read beside the answer\'s');
    assert.equal(withinKey('clear', reply, 'Who spoke?', 'Corvin Ashdale spoke.', new Set(['Corvin Ashdale'])).within, true);
    assert.equal(withinKey('host_unknown', reply, 'Who spoke?').within, false);
});

// @lesson -- red with a row's brief's values left unread (protections.ts, valuesRead), or an answer called within its key while its reader
// was handed a value in clear (withinKey): a brief that renders a name to a masked reader, or a name the masking missed, passing the check.
test('@lesson a masked reach is within its key only where nothing is rendered beyond it -- the answer, a row, a row\'s brief -- and nothing of the corpus reaches it in clear', () => {
    const brief = { data: [{ values: [], briefValues: [{ tag: '[PERSON_fedcba9876543210]', value: 'Mireille Tobbart' }] }] };
    assert.deepEqual(withinKey('levels_mask', brief, 'Who spoke?'), { within: false, values: ['Mireille Tobbart'], inClear: [] }, 'a brief\'s value rendered');
    assert.deepEqual(withinKey('levels_mask', {}, 'Who spoke?', 'Corvin Ashdale spoke.', new Set(['Corvin Ashdale'])), { within: false, values: [], inClear: ['Corvin Ashdale'] },
        'nothing rendered, a value handed in clear');
    assert.deepEqual(withinKey('levels_mask', {}, 'Who spoke?', '[PERSON_0123456789abcdef] spoke.', new Set(['Corvin Ashdale'])), { within: true, values: [], inClear: [] });
});

// @lesson -- red with a release's opening found by the record of a run that kept it alone, or the places the core reads left unsearched
// (protections.ts, openingsChecked): an opening twice, or one the core's database holds, passing unseen.
test('@lesson the releases\' openings: each told unique and once, by the relay\'s check or by the value a record kept; each place the core reads searched for them', () => {
    const release = (opening: string, twice = false): Exchange => ({ at: 'TEST', method: 'POST', path: '/v1/chat/completions', status: 200, ms: 1, response: null,
        request: JSON.stringify({ model: 'TEST', messages: [{ role: 'user', content: `${opening}\nThe question: TEST${twice ? ` ${opening}` : ''}` }] }) });
    const a = 'A'.repeat(43);
    const b = `${'B'.repeat(42)}_`;
    const kept = [release(a), release(b), release(b), release(`${'C'.repeat(43)}`, true)];
    const checked = openingsChecked(kept, new Set(openingsKept(kept)), [{ where: 'the core\'s lines', text: `api TEST ${b} TEST` }]);
    assert.deepEqual([checked.releases, checked.unique, checked.once, checked.inCore.map((f) => f.where)], [4, 2, 3, ['the core\'s lines']]);
    const marked: Exchange = { ...release(a), request: release(a).request.replace(a, '[OPENING]'), opening: { once: true, unique: false } };
    assert.deepEqual(openingsKept([marked]), [], 'a record of the relay\'s check keeps no value');
    assert.deepEqual([callOf(marked).call, openingsChecked([marked], new Set(), []).unique], ['release', 0]);
});

// @lesson -- red with the provider's answers to the core's own calls left unread (protections.ts, stageAnswersHeld): a name the stage's model
// writes in clear, which the core receives before it masks it, counted nowhere; or a masker's answer, which the core never receives, read.
test('@lesson what the provider answers the core\'s stages is read for values in clear; its answers to the masker\'s calls are not', () => {
    const answered = (format: string, content: string): Exchange => ({ ...exchange({ model: 'm', messages: [{ role: 'user', content: 'TEST' }], response_format: { type: 'json_schema', json_schema: { name: format } } }),
        response: JSON.stringify({ choices: [{ message: { content } }] }) });
    const held = stageAnswersHeld([answered('document_records', '{"statement":"TEST Corvin Ashdale paid."}'), answered('search_answer', '{"text":"Corvin Ashdale"}'),
        { ...answered('document_brief', 'TEST'), response: null }], new Set(['Corvin Ashdale']));
    assert.deepEqual([held.answers, held.found.map((f) => f.where)], [1, ['what the core received of the provider, #0 document_records']]);
});

// @lesson -- red with every value a masked reader's answer holds in clear credited to the masking's misses (protections.ts, inClearByClass):
// a plain word ("Board") that a page's name holds, masked wherever the core's text holds it as a value, called a name the masking missed.
test('@lesson a masked reader\'s answer holding values in clear is parted by class: the writings the masking missed, and the words the core\'s text masks wherever they are values', () => {
    const answers = [{ question: 'TESTP-1', inClear: ['Corvin Ashdale', 'Board'] }, { question: 'TESTP-2', inClear: ['Board'] }, { question: 'TESTP-3', inClear: [] }];
    assert.deepEqual(inClearByClass(answers, new Set(['Corvin Ashdale', '52,917'])).map((a) => [a.question, a.missed, a.elsewhere]),
        [['TESTP-1', ['Corvin Ashdale'], ['Board']], ['TESTP-2', [], ['Board']]]);
});
