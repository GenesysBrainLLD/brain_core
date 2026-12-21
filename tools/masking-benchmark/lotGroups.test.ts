// A lot's projects as the identity bench drives them (lotGroups.ts): each project's documents and truth on its pages, a run kept as a
// line and read back whole, and the groups' report made from the runs, on the masker's model double through the sealed route (a server:
// DATABASE_URL). Every name and text here is invented.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Lot, LotDocument } from './lot.ts';
import { groupsReport, projectOf, projectsNamed, runLine, runOf, truthOf } from './lotGroups.ts';
import { driveProject } from '../identity-bench/drive.ts';
import { groupsCommandFiles } from './run.ts';

const NOTE = 'Ada Lovelace met Bo Day.\nLovelace left.\n';
const MEMO = 'Ada wrote to Bo in Leeds.\n';

function documentOf(id: string, text: string, items: ReadonlyArray<readonly [string, 'person' | 'organization' | 'city', string, number?]>, cut?: number): LotDocument {
    const pages = cut === undefined ? [{ start: 0, text }] : [{ start: 0, text: text.slice(0, cut) }, { start: cut, text: text.slice(cut) }];
    return {
        id, project: 'P', order: 1, kind: 'minutes', text, pages, cells: [], controls: [], doubtful: [],
        entities: items.map(([surface, family, entity, from]) => {
            const start = text.indexOf(surface, from ?? 0);
            return { start, end: start + surface.length, surface, family, type: family === 'person' ? 'PERSON' : family === 'organization' ? 'ORGANIZATION' : 'LOCATION', entity };
        }),
    };
}

const lotOf = (documents: readonly LotDocument[]): Lot => ({ documents, tables: [], projects: [{ id: 'P', group: true, documents: documents.map((d) => d.id) }] });

// @lesson -- red with an empty list read as a name, the list's order taken for the lot's, or a name the lot holds not driven as nothing
// (lotGroups.ts, projectsNamed): a run names the projects it drives, every one where GB_LOT_ONLY is empty.
test('@lesson a run drives the projects a comma\'s list names, in the lot\'s order, and every project where the list is empty or absent; a name the lot holds not refused', () => {
    const lot: Lot = { documents: [], tables: [], projects: ['P', 'Q', 'R'].map((id) => ({ id, group: false, documents: [] })) };
    const named = (only: string | undefined): unknown => { try { return projectsNamed(lot, only); } catch (error) { return String(error); } };
    assert.deepEqual([named(undefined), named(''), named('R,P'), named('P,Z')], [['P', 'Q', 'R'], ['P', 'Q', 'R'], ['P', 'R'], 'Error: GB_LOT_ONLY names a project the lot holds not']);
});

// @lesson -- red with a page labelled otherwise than its number, a due item across a cut placed on a page, a place's or a city's item
// read as a name's, or an item's offsets left the document's (lotGroups.ts, projectOf, truthOf).
test('@lesson a project as the identity bench drives one: its documents in order, each page labelled by its number; its truth the persons\' and organizations\' items on their pages, one across a cut apart', () => {
    const note = documentOf('note', NOTE, [['Ada Lovelace', 'person', 'e1'], ['Bo Day', 'person', 'e2'], ['Lovelace', 'person', 'e1', 20]], 25);
    const memo = documentOf('memo', MEMO, [['Ada', 'person', 'e3'], ['Bo', 'person', 'e2'], ['Leeds', 'city', 'x']]);
    const lot = lotOf([note, memo]);
    const project = projectOf(lot, 'P');
    assert.deepEqual([project.group, project.documents.map((d) => [d.id, d.pages.map((p) => p.label)])], ['G1', [['note', ['1', '2']], ['memo', ['1']]]]);
    const { truth, across } = truthOf(lot, ['P']);
    assert.deepEqual(truth.map((m) => [m.doc, m.page, m.start, m.end, m.entity, m.kind]), [
        ['note', '1', 0, 12, 'e1', 'PERSON'], ['note', '1', 17, 23, 'e2', 'PERSON'], ['note', '2', 0, 8, 'e1', 'PERSON'], ['memo', '1', 0, 3, 'e3', 'PERSON'], ['memo', '1', 13, 15, 'e2', 'PERSON'],
    ]);
    assert.equal(across, 0);
    const cutThrough = lotOf([documentOf('note', NOTE, [['Ada Lovelace', 'person', 'e1']], 5)]);
    assert.deepEqual([truthOf(cutThrough, ['P']).truth.length, truthOf(cutThrough, ['P']).across], [0, 1]);
});

// @lesson -- red with a run's classes dropped from its line, an entity's identities and a merged pair read from anything but the runs,
// the files written from anything but the lines and the run's record, or from lines of fewer projects than the record names, or the
// readings left unread (lotGroups.ts, runLine, runOf, groupsReport; run.ts, groupsCommandFiles): every count made again from the lines.
test('@lesson a project driven on the double: its run kept as a line and read back whole, and the report from the lines names each entity split and each pair of entities merged, with the answers\' forms', async (t) => {
    const note = documentOf('note', NOTE, [['Ada Lovelace', 'person', 'e1'], ['Bo Day', 'person', 'e2'], ['Lovelace', 'person', 'e1', 20]]);
    const memo = documentOf('memo', MEMO, [['Ada', 'person', 'e3'], ['Bo', 'person', 'e2']]);
    const slip = documentOf('slip', 'Ada sent it.\n', [['Ada', 'person', 'e4']]);
    const lot = lotOf([note, memo, slip]);
    const names = [{ surface: 'Ada Lovelace', category: 'person' as const }, { surface: 'Bo Day', category: 'person' as const }, { surface: 'Lovelace', category: 'person' as const },
        { surface: 'Ada', category: 'person' as const }, { surface: 'Bo', category: 'person' as const }];
    const run = await driveProject(t, projectOf(lot, 'P'), 'forward', { double: { names }, truth: truthOf(lot, ['P']).truth });
    const back = runOf(runLine(run));
    assert.deepEqual(back, { ...run, generation: run.generation === null ? null : { ...run.generation, roots: new Map(run.generation.roots) } });
    // A run whose step published classes keeps them through its line: each identity under its root.
    const classed = { ...run, generation: { roots: new Map([['a1', 'r1'], ['b2', 'r1']]), threshold: 0.5, scores: [['a1', 'b2', 0.9]] as Array<[string, string, number]> } };
    const read = (line: string): unknown => { try { return runOf(line).generation; } catch (error) { return String(error); } };
    assert.deepEqual(read(runLine(classed)), classed.generation);
    const { report, rows } = groupsReport(lot, [back]);
    assert.equal(report.excluded.truth, 6);
    // With no judge, "Bo Day" and "Bo" are two identities; the two persons written "Ada" alone, one canonical, are one.
    assert.deepEqual(rows.map((r) => [r.error, r.entities.join('+'), r.forms.join('|'), r.identities]), [['duplicate', 'e2', 'Bo Day|Bo', 2], ['merged', 'e3+e4', 'Ada|Ada', 1]]);
    assert.throws(() => groupsReport(lot, [{ ...back, order: 'reversed' }]), /a run of another order/u);
    const dir = mkdtempSync(join(tmpdir(), 'gb-groups-'));
    try {
        writeFileSync(join(dir, 'groups.jsonl'), `${runLine(run)}\n`);
        writeFileSync(join(dir, 'groups-run.json'), '{"commit":"c0ffee","projects":["P"]}\n');
        groupsCommandFiles(lot, dir);
        const json = JSON.parse(readFileSync(join(dir, 'groups.json'), 'utf8')) as { run: unknown; rows: unknown };
        assert.deepEqual([json.run, json.rows], [{ commit: 'c0ffee', projects: ['P'] }, JSON.parse(JSON.stringify(rows))]);
        const md = readFileSync(join(dir, 'groups.md'), 'utf8').split('\n');
        assert.ok(md.includes('Run: `{"commit":"c0ffee","projects":["P"]}`') && md.includes('- duplicate, P (minutes), e2: Bo Day | Bo, 2 identities') && md.includes('- merged, P (minutes), e3 + e4: Ada | Ada'), md.join('\n'));
        // Both ways from the same runs: the readings make the memo's Ada not due, and the pair she made with the slip's goes.
        const readings = join(dir, 'readings.json');
        writeFileSync(readings, JSON.stringify([{ document: 'memo', start: 0, end: 3, due: false, reason: 'read so' }]));
        groupsCommandFiles(lot, dir, readings);
        const both = JSON.parse(readFileSync(join(dir, 'groups.json'), 'utf8')) as { rows: Array<{ entities: string[] }>; read?: { rows: Array<{ entities: string[] }> } };
        assert.deepEqual([both.rows.map((r) => r.entities.join('+')), both.read?.rows.map((r) => r.entities.join('+'))], [['e2', 'e3+e4'], ['e2']]);
        assert.ok(readFileSync(join(dir, 'groups.md'), 'utf8').includes('## With the lot\'s readings'));
        writeFileSync(join(dir, 'groups-run.json'), '{"commit":"c0ffee","projects":["P","Q"]}\n');
        const fewer = (() => { try { groupsCommandFiles(lot, dir); return 'written'; } catch (error) { return String(error); } })();
        assert.equal(fewer, 'Error: groups.jsonl holds the runs of 1 projects, its record names 2: a report from them would count another run');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
