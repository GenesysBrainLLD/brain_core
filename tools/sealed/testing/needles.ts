// Where a lesson's needle stands in what the core keeps or says: a value it asks to be nowhere -- a name, an amount, a card's digits --
// in any of its forms, as written, in lower case, in hex, in base64 and in base64url. A form as written stands whole (standsWhole): one
// that opens or closes on a digit only where no digit adjoins it there -- a JSON or a URL escape's last digit no number's, zeros past
// its fraction the same amount --, so that a duration a line writes unrounded, 2145.0039, holds no 145.00 while any text that writes
// the amount does, beside a point too, a date's part or a vector's fraction; one of fewer than 16 digits never inside a run of 16 or
// more hex characters, an id's or a key's, an escape's own characters no run's. A needle of letters stands wherever it is written.

/** The characters of a hex run, whose run of 16 or more is an id's or a key's. */
const HEX = /[0-9A-Fa-f]/u;

/** The escapes of JSON and of a URL, whose characters past the first no hex run reads through. */
const ESCAPES = /\\u[0-9A-Fa-f]{4}|\\[bf]|%[0-9A-Fa-f]{2}/gu;

/** The pattern of a form as written, every place it stands: its own characters, read whole at a digit's edge (the header). */
function wholeAt(form: string): RegExp {
    const escaped = form.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
    const opens = /^[0-9]/u.test(form) ? '(?:(?<![0-9])|(?<=\\\\u[0-9A-Fa-f]{4}|%[0-9A-Fa-f]{2}))' : '';
    const closes = !/[0-9]$/u.test(form) ? '' : form.includes('.') ? '(?!0*[1-9])' : '(?![0-9])';
    return new RegExp(`${opens}${escaped}${closes}`, 'gu');
}

/** Whether `text` holds `form` as written, read whole (wholeAt), a form of fewer than 16 digits never inside a hex run of 16 or more. */
export function standsWhole(text: string, form: string): boolean {
    const digits = form.length < 16 && /^[0-9]+$/u.test(form);
    const runs = digits ? text.replace(ESCAPES, (escape) => escape[0] + 'g'.repeat(escape.length - 1)) : text;
    for (const at of text.matchAll(wholeAt(form))) {
        if (!digits) return true;
        let [from, to] = [at.index, at.index + form.length];
        while (from > 0 && HEX.test(runs[from - 1]!)) from--;
        while (to < runs.length && HEX.test(runs[to]!)) to++;
        if (to - from < 16) return true;
    }
    return false;
}

/** Whether `text` holds `needle` in any of its forms: as written or in lower case where it stands whole (standsWhole), encoded anywhere. */
export function holdsNeedle(text: string, needle: string): boolean {
    const encoded = [Buffer.from(needle).toString('hex'), Buffer.from(needle).toString('base64'), Buffer.from(needle).toString('base64url')];
    return [needle, needle.toLowerCase()].some((form) => standsWhole(text, form)) || encoded.some((form) => text.includes(form));
}
