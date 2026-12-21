import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectDomains, HOSTNAME_MAX_LENGTH } from './domain.ts';
import { asciiLabels, isRegistrableHost, publicSuffix } from './publicSuffix.ts';

const found = (text: string) => detectDomains(text).map((s) => [text.slice(s.start, s.end), s.canonical]);

test('@lesson www.example.co.uk is taken whole, never as example.co: the suffix comes from the list', () => {
    // Read as example.co, it would be another domain, its .uk in clear.
    assert.deepEqual(found('See www.example.co.uk for details.'), [['www.example.co.uk', 'www.example.co.uk']]);
    assert.deepEqual(found('example.co.uk'), [['example.co.uk', 'example.co.uk']]);
    assert.deepEqual(found('Mail is on mail.internal.example.com.'), [['mail.internal.example.com', 'mail.internal.example.com']]);
    assert.deepEqual(found('WWW.EXAMPLE.ORG'), [['WWW.EXAMPLE.ORG', 'www.example.org']]);
    assert.deepEqual(found('Visit Example.com today'), [['Example.com', 'example.com']]);
});

test('a URL gives its hostname, never its path', () => {
    assert.deepEqual(found('Log in at https://portal.acme-corp.io/login?next=/a.html now'), [['portal.acme-corp.io', 'portal.acme-corp.io']]);
    assert.deepEqual(found('http://example.com/docs/readme.md'), [['example.com', 'example.com']]);
});

test('a hostname under no rule of the list, or that is a public suffix itself, is no domain', () => {
    for (const text of ['file.txt', 'co.uk', 'localhost', 'e.g. this', 'i.e. that', '3.14', 'v1.2.3', 'a $1.5m deal',
        'acme.test', 'host.example', 'host.invalid', 'Mr.Smith', 'Dr.Alice Walker']) {
        assert.deepEqual(detectDomains(text), [], text);
    }
});

test('a sentence that lost its space is no domain: the top-level label must be written in one case', () => {
    assert.deepEqual(detectDomains('I liked it.It was good.'), []);
    assert.deepEqual(detectDomains('call now.Gov offices open'), []);
    assert.deepEqual(found('i liked it.it was good'), [['it.it', 'it.it']], 'all lowercase, it is one: a declared limit');
});

test('a step of a path is no domain; a file whose extension is a top-level domain is one, a declared limit', () => {
    assert.deepEqual(detectDomains('see src/main.rs and C:\\tools\\setup.py'), []);
    assert.deepEqual(found('run setup.py, then read notes.md'), [['setup.py', 'setup.py'], ['notes.md', 'notes.md']]);
});

test('an internationalized hostname is read in its ACE form, and its canonical is that form', () => {
    const buecher = `b${String.fromCodePoint(0xfc)}cher.de`;
    assert.deepEqual(found(`see ${buecher} now`), [[buecher, 'xn--bcher-kva.de']]);
    assert.deepEqual(found('see xn--bcher-kva.de now'), [['xn--bcher-kva.de', 'xn--bcher-kva.de']]);
});

test("an e-mail's domain is also a domain span, inside the address's: the precedence drops it", () => {
    assert.deepEqual(found('jane.doe@example.com'), [['example.com', 'example.com']]);
});

test('a hostname is at most 253 characters', () => {
    const label = 'a'.repeat(63);
    const at253 = `${label}.${label}.${label}.${'b'.repeat(57)}.com`;
    assert.equal(at253.length, HOSTNAME_MAX_LENGTH);
    assert.deepEqual(found(at253), [[at253, at253]]);
    assert.deepEqual(detectDomains(`${label}.${label}.${label}.${'b'.repeat(58)}.com`), []);
});

test('the list\'s algorithm: the longest rule, a wildcard for any one label, an exception one label shorter', () => {
    // *.ck and !www.ck are rules of the list.
    assert.deepEqual(publicSuffix(asciiLabels('foo.ck')!), { suffixLabels: 2, explicit: true });
    assert.deepEqual(publicSuffix(asciiLabels('bar.foo.ck')!), { suffixLabels: 2, explicit: true });
    assert.deepEqual(publicSuffix(asciiLabels('www.ck')!), { suffixLabels: 1, explicit: true });
    assert.equal(isRegistrableHost(asciiLabels('foo.ck')!), false);
    assert.equal(isRegistrableHost(asciiLabels('bar.foo.ck')!), true);
    assert.equal(isRegistrableHost(asciiLabels('www.ck')!), true);
    assert.deepEqual(publicSuffix(asciiLabels('example.co.uk')!), { suffixLabels: 2, explicit: true });
    assert.deepEqual(publicSuffix(asciiLabels('file.txt')!), { suffixLabels: 1, explicit: false });
    // A numeric label is a label, never an IPv4 address.
    assert.deepEqual(asciiLabels('0.example.com'), ['0', 'example', 'com']);
    assert.equal(asciiLabels('a..b'), undefined);
    assert.equal(asciiLabels('-a.com'), undefined);
});
