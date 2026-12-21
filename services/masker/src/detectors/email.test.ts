import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectEmails, EMAIL_DOMAIN_MAX_LENGTH, EMAIL_LOCAL_MAX_LENGTH, EMAIL_MAX_LENGTH } from './email.ts';
import { detectDomains } from './domain.ts';
import { detectAll } from './index.ts';

const found = (text: string) => detectEmails(text).map((s) => [text.slice(s.start, s.end), s.canonical]);

test('an address in prose is taken whole, its canonical lowercased, the punctuation around it left out', () => {
    assert.deepEqual(found('Write to jane.doe@example.com today.'), [['jane.doe@example.com', 'jane.doe@example.com']]);
    assert.deepEqual(found('JANE.DOE@EXAMPLE.COM'), [['JANE.DOE@EXAMPLE.COM', 'jane.doe@example.com']]);
    assert.deepEqual(found('(alice@example.com), <bob@example.org>; "carol@example.net".'), [
        ['alice@example.com', 'alice@example.com'], ['bob@example.org', 'bob@example.org'], ['carol@example.net', 'carol@example.net']]);
    assert.deepEqual(found('mail first_last+news@mail.example.co.uk.'), [['first_last+news@mail.example.co.uk', 'first_last+news@mail.example.co.uk']]);
    assert.deepEqual(found("o'neil@example.com and 'quoted@example.com'"), [
        ["o'neil@example.com", "o'neil@example.com"], ['quoted@example.com', 'quoted@example.com']]);
    assert.deepEqual(found('a@x.com,b@y.org'), [['a@x.com', 'a@x.com'], ['b@y.org', 'b@y.org']]);
    assert.deepEqual(found('mailto:alice@example.com'), [['alice@example.com', 'alice@example.com']]);
});

test('an address of any script: the local part in NFC, the domain in its ACE form', () => {
    const zoe = 'zo' + String.fromCodePoint(0xeb);
    const decomposed = 'zoe' + String.fromCodePoint(0x308);
    assert.deepEqual(found(`${zoe}@b${String.fromCodePoint(0xfc)}cher.de`), [[`${zoe}@b${String.fromCodePoint(0xfc)}cher.de`, `${zoe}@xn--bcher-kva.de`]]);
    // The same address with its diacritic decomposed has the same canonical.
    assert.equal(detectEmails(`${decomposed}@example.com`)[0]!.canonical, `${zoe}@example.com`);
});

test('an address at a reserved name is still an address: the @ is evidence enough, without the Public Suffix List', () => {
    assert.deepEqual(found('ops@acme.test or root@host.example'), [['ops@acme.test', 'ops@acme.test'], ['root@host.example', 'root@host.example']]);
});

test('no address without a local part, two domain labels and a top-level label of letters', () => {
    for (const text of ['user@localhost', 'a@b', '@example.com', 'alice@.com', 'alice..x@example.com', 'alice.@example.com',
        'alice@example.c', 'alice@example.123', 'price @ 5 dollars', 'a@b.com_x', 'meet @ example.com']) {
        assert.deepEqual(detectEmails(text), [], text);
    }
});

test('RFC 5321 bounds the address: the local part at 64, the domain at 253, the whole at 254, and past them there is none', () => {
    const local64 = 'a'.repeat(EMAIL_LOCAL_MAX_LENGTH);
    assert.equal(EMAIL_LOCAL_MAX_LENGTH, 64);
    assert.equal(EMAIL_DOMAIN_MAX_LENGTH, 253);
    assert.equal(EMAIL_MAX_LENGTH, 254);
    assert.deepEqual(found(`x ${local64}@example.com y`), [[`${local64}@example.com`, `${local64}@example.com`]]);
    assert.deepEqual(detectEmails(`x a${local64}@example.com y`), [], 'a local part of 65');
    // A domain of four labels of 63 and a top-level label: 4 * 64 + 1 = 257 characters, past 253.
    const label = 'b'.repeat(63);
    assert.deepEqual(detectEmails(`a@${label}.${label}.${label}.${label}.com`), [], 'a domain past 253');
    // An address of exactly 254 characters, and one of 255.
    const domain240 = `${'c'.repeat(63)}.${'d'.repeat(63)}.${'e'.repeat(63)}.${'f'.repeat(44)}.com`;
    assert.equal(domain240.length, 240);
    const at254 = `${'g'.repeat(13)}@${domain240}`;
    assert.equal(at254.length, 254);
    assert.deepEqual(found(at254), [[at254, at254]]);
    assert.deepEqual(detectEmails(`h${at254}`), [], 'an address of 255 characters');
});

test('@lesson an address of 5,012 characters is none: the run is no address, and its domain is the domain detector\'s', () => {
    // A local part of 5,000 characters, which a reading with no bound takes as one e-mail span of 5,012.
    const text = `see ${'x'.repeat(5000)}@example.com now`;
    assert.deepEqual(detectEmails(text), []);
    // No tail of the run is masked as an address with a wrong identity; its domain is the domain detector's.
    assert.deepEqual(detectDomains(text).map((s) => text.slice(s.start, s.end)), ['example.com']);
    const positive = `see ${'x'.repeat(64)}@example.com now`;
    assert.equal(detectEmails(positive).length, 1, 'the positive control at the bound');
});

test('a text of many at-signs costs no more than its length: every scan is bounded', () => {
    const text = `${'a'.repeat(100_000)}@${'@b'.repeat(50_000)}`;
    assert.deepEqual(detectEmails(text), []);
});

test('@lesson an address written with "at" for its "@" is the same address, inside angle brackets or first on a header\'s line; in prose it is none', () => {
    // The e-mail's `name at domain` form: an archive writes an address so to keep it from harvesters. Its host is a domain the domain
    // rule reads.
    const emails = (text: string) => detectAll(text).filter((s) => s.type === 'EMAIL').map((s) => [text.slice(s.start, s.end), s.canonical]);
    assert.deepEqual(emails('Reply to <orlenaq at example.org> soon.'), [['orlenaq at example.org', 'orlenaq@example.org']]);
    assert.deepEqual(emails('From: Orlena.Q at Example.org\nSubject: hi'), [['Orlena.Q at Example.org', 'orlena.q@example.org']]);
    assert.deepEqual(emails('Cc: jo at example.co.uk'), [['jo at example.co.uk', 'jo@example.co.uk']]);
    // The same identity as the address written with its "@".
    assert.deepEqual(emails('From: orlenaq@example.org'), [['orlenaq@example.org', 'orlenaq@example.org']]);
    // A header after any line break, behind a reply's quote marks, its colon glued to the address, its "at" in capitals, and the other
    // headers a mail writes an address in.
    for (const [text, address] of [['x\rTo: bo at example.org', 'bo at example.org'], [`x${String.fromCharCode(0x2028)}To: bo at example.org`, 'bo at example.org'],
        ['> From: orlenaq at example.org', 'orlenaq at example.org'], ['> > Cc: jo at example.org', 'jo at example.org'], ['From:orlenaq at example.org', 'orlenaq at example.org'],
        ['<orlenaq AT example.org>', 'orlenaq AT example.org'], ['Bcc: jo at example.org', 'jo at example.org'], ['Return-Path: <jo at example.org>', 'jo at example.org'],
        ['Delivered-To: jo at example.org', 'jo at example.org']] as const) {
        assert.deepEqual(emails(text).map(([s]) => s), [address], JSON.stringify(text));
    }
    // Its controls: prose, a name and a place, a header that holds more than the address, a host no domain.
    for (const prose of ['meet Anna at Station Road', 'look at example.org today', 'Orlena at example.org said so', 'Sent from orlenaq at example.org yesterday',
        'To: the team at example.org', '<meet Anna at Station Road>', 'From: orlenaq at localhost', '<orlenaq at example>']) {
        assert.deepEqual(emails(prose), [], prose);
    }
});
