// A document's session on the masker's side (packages/masker-wire, MaskSession), alone:
// held under its workspace and Space; a new cache where the project's erasure mark moved -- a page of the old mark still masking fills the old one,
// never the new --, the cache kept where the mark did not move; ended by the core's last page, by its idle bound at the server's sweep or when
// another session is called, by the bound on sessions, the least recently called first, and by the masker's own erasure of its workspace.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { NerPort } from '../ner/port.ts';
import { nerDouble } from '../ner/testing/nerDouble.ts';
import type { NerSpan } from '../ner/port.ts';
import type { SecondaryCache } from '../pipeline/secondaryCache.ts';
import { createSessions, SESSION_IDLE_MS, SESSIONS_MOST } from './sessions.ts';

const ID = 'a'.repeat(32);
const OTHER = 'b'.repeat(32);
const signal = () => new AbortController().signal;
const port = (): NerPort & { readonly sent: string[] } => {
    const sent: string[] = [];
    return { sent, identity: nerDouble().identity, maxChars: 3000, detect: async (texts) => { sent.push(...texts); return texts.map(() => []); } };
};

test('a session is held under its workspace and Space: the same id in another Space or workspace is another session, its own cache', async () => {
    const sessions = createSessions(() => 0);
    const p = port();
    await sessions.take('prj_a', 'space_a', { id: ID, erasureMark: 0 }).read(p, ['Velt Holdings'], signal());
    await sessions.take('prj_a', 'space_a', { id: ID, erasureMark: 0 }).read(p, ['Velt Holdings'], signal());
    await sessions.take('prj_a', 'space_b', { id: ID, erasureMark: 0 }).read(p, ['Velt Holdings'], signal());
    await sessions.take('prj_b', 'space_a', { id: ID, erasureMark: 0 }).read(p, ['Velt Holdings'], signal());
    assert.deepEqual(p.sent, ['Velt Holdings', 'Velt Holdings', 'Velt Holdings']);
    assert.equal(sessions.size, 3);
});

test('@lesson an erasure in the project: a page whose erasure mark is not the session\'s empties its cache first, and nothing held under the old mark answers', async () => {
    const sessions = createSessions(() => 0);
    const p = port();
    const take = (erasureMark: number) => sessions.take('prj_a', 'space_a', { id: ID, erasureMark });
    const first = take(4);
    await first.read(p, ['Velt Holdings', 'Ashby Mills'], signal());
    await take(4).read(p, ['Velt Holdings'], signal());
    assert.deepEqual(p.sent, ['Velt Holdings', 'Ashby Mills'], 'the same mark: the cache answers');
    const moved = take(5);
    assert.equal(first.counts().dropped, 2, 'the mark moved: emptied before the page reads');
    await moved.read(p, ['Velt Holdings', 'Ashby Mills'], signal());
    assert.deepEqual(p.sent, ['Velt Holdings', 'Ashby Mills', 'Velt Holdings', 'Ashby Mills']);
    // A page of another mark again, an older one read late: emptied again, never answered under a mark it was not filled under.
    const older = take(4);
    assert.equal(moved.counts().dropped, 2);
    await older.read(p, ['Velt Holdings'], signal());
    assert.equal(p.sent.length, 5, 'the older mark\'s page asks the model again');
    assert.notEqual(take(5), older, 'a new cache at every move of the mark, never the old one emptied in place');
    assert.equal(sessions.size, 1, 'one session throughout: its cache taken anew, the session never ended');
});

test('@lesson a page of the old mark still masking when the erasure\'s page takes the session fills the old cache, and the new mark\'s page asks the model again', async () => {
    const sessions = createSessions(() => 0);
    let release: () => void = () => {};
    const span: NerSpan = { start: 0, end: 16, type: 'ORGANIZATION', category: 'organization', score: 0.9 };
    const slow: NerPort = { identity: nerDouble().identity, maxChars: 3000, detect: async (texts) => {
        await new Promise<void>((resolve) => { release = resolve; });
        return texts.map(() => [span]);
    } };
    const before = sessions.take('prj_a', 'space_a', { id: ID, erasureMark: 3 });
    const reading = before.read(slow, ['Hesper Vane & Co'], signal());
    const after = sessions.take('prj_a', 'space_a', { id: ID, erasureMark: 4 });
    release();
    await reading;
    const p = port();
    assert.deepEqual(await after.read(p, ['Hesper Vane & Co'], signal()), [[]]);
    assert.deepEqual(p.sent, ['Hesper Vane & Co'], 'nothing read under the old mark answers under the new one');
});

test('@lesson the document\'s end: once the core\'s last page is answered the session ends, and the next page of that id opens another, empty', async () => {
    const sessions = createSessions(() => 0);
    const p = port();
    await sessions.take('prj_a', 'space_a', { id: ID, erasureMark: 0 }).read(p, ['Velt Holdings'], signal());
    sessions.end('prj_a', 'space_a', ID);
    assert.equal(sessions.size, 0);
    const next = sessions.take('prj_a', 'space_a', { id: ID, erasureMark: 0 });
    await next.read(p, ['Velt Holdings'], signal());
    assert.deepEqual(p.sent, ['Velt Holdings', 'Velt Holdings'], 'another session, empty');
    sessions.end('prj_a', 'space_a', OTHER);
    assert.equal(sessions.size, 1, 'ending a session no one holds does nothing');
    assert.equal(sessions.take('prj_a', 'space_a', { id: ID, erasureMark: 0 }), next);
});

test('a session idle past its bound ends when any session is next called; one called within it lives', async () => {
    let now = 1_000_000;
    const sessions = createSessions(() => now);
    sessions.take('prj_a', 'space_a', { id: ID, erasureMark: 0 });
    const other = sessions.take('prj_a', 'space_a', { id: OTHER, erasureMark: 0 });
    now += SESSION_IDLE_MS;
    sessions.take('prj_a', 'space_a', { id: OTHER, erasureMark: 0 });
    assert.equal(sessions.size, 2, 'at its bound, not past it');
    now += 1;
    assert.equal(sessions.take('prj_a', 'space_a', { id: OTHER, erasureMark: 0 }), other, 'the one called within its bound lives, its cache kept');
    assert.equal(sessions.size, 1, 'the idle one ended');
});

test('@lesson the server\'s sweep ends a session idle past its bound, whatever calls come; one within it lives', () => {
    let now = 1_000_000;
    const sessions = createSessions(() => now);
    sessions.take('prj_a', 'space_a', { id: ID, erasureMark: 0 });
    now += SESSION_IDLE_MS;
    const within = sessions.take('prj_a', 'space_a', { id: OTHER, erasureMark: 0 });
    sessions.sweep();
    assert.equal(sessions.size, 2, 'at its bound, not past it');
    now += 1;
    sessions.sweep();
    assert.equal(sessions.size, 1, 'past it, with no call of any session');
    assert.equal(sessions.take('prj_a', 'space_a', { id: OTHER, erasureMark: 0 }), within, 'the one within its bound lives');
});

test('@lesson the masker\'s own erasure of a workspace\'s stores ends every session of the workspace, its caches emptied; another workspace\'s are kept', async () => {
    const sessions = createSessions(() => 0);
    const p = port();
    const cache = sessions.take('prj_a', 'space_a', { id: ID, erasureMark: 0 });
    await cache.read(p, ['Velt Holdings'], signal());
    sessions.take('prj_a', 'space_b', { id: OTHER, erasureMark: 0 });
    sessions.take('prj_b', 'space_a', { id: ID, erasureMark: 0 });
    assert.equal(sessions.forget('prj_a'), 2);
    assert.deepEqual([sessions.size, cache.counts().dropped], [1, 1]);
    await sessions.take('prj_a', 'space_a', { id: ID, erasureMark: 0 }).read(p, ['Velt Holdings'], signal());
    assert.deepEqual(p.sent, ['Velt Holdings', 'Velt Holdings'], 'its next page opens a session anew');
});

test('past the most sessions, the one called least recently ends first', () => {
    let now = 0;
    const sessions = createSessions(() => now);
    const id = (n: number) => n.toString(16).padStart(32, '0');
    const caches: SecondaryCache[] = [];
    for (let n = 0; n < SESSIONS_MOST; n++) {
        now += 1;
        caches.push(sessions.take('prj_a', 'space_a', { id: id(n), erasureMark: 0 }));
    }
    now += 1;
    sessions.take('prj_a', 'space_a', { id: id(0), erasureMark: 0 });
    now += 1;
    sessions.take('prj_a', 'space_a', { id: id(SESSIONS_MOST), erasureMark: 0 });
    assert.equal(sessions.size, SESSIONS_MOST);
    // Session 1, the least recently called, went; session 0, called again, stays.
    assert.equal(sessions.take('prj_a', 'space_a', { id: id(0), erasureMark: 0 }), caches[0]);
    assert.notEqual(sessions.take('prj_a', 'space_a', { id: id(1), erasureMark: 0 }), caches[1], 'session 1 opened again');
});
