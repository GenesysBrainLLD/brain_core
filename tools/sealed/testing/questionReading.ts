// The NER of a world where a question's word that is no value is read as one: the double's two invented names everywhere, and "donations"
// read as an amount in a question alone, so that a word the stores show in clear is the vocabulary summary's to keep in clear
// (tools/sealed/questionMask.test.ts, tools/sealed/searchRoute.test.ts).

import { nerDouble, type NerDoubleCall } from '../../../services/masker/src/ner/testing/nerDouble.ts';
import type { NerPort, NerSpan } from '../../../services/masker/src/ner/port.ts';

/**
 * The model of this world: the double's names everywhere, and "donations" read as an amount in a question alone -- a Tier 3 reading of a
 * word that is no value.
 */
export function questionReadingPort(): NerPort & { readonly calls: NerDoubleCall[] } {
    const double = nerDouble({ names: [{ surface: 'Orsolya Thrennick', category: 'person' }, { surface: 'Kelderwick Holdings', category: 'organization' }] });
    return {
        identity: double.identity, maxChars: double.maxChars, calls: double.calls,
        async detect(texts, signal) {
            const answers = await double.detect(texts, signal);
            return texts.map((text, i) => {
                const at = text.indexOf('donations');
                const extra: NerSpan[] = text.includes('?') && at >= 0 ? [{ start: at, end: at + 'donations'.length, type: 'AMOUNT', category: 'amount', score: 0.95 }] : [];
                return [...answers[i]!, ...extra].sort((a, b) => a.start - b.start || a.end - b.end);
            });
        },
    };
}
