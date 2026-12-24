// The waits of the sealed suites for what they hold: a wait for a door, a pass, a row taken or an answer races the work that is to reach
// it (reachedBy, services/core/src/repositories/testing/stageWorld.ts), so that work ended first fails the lesson at once, never a wait to
// its bound that holds its suite past its share of the file's. Every other wait the sealed suites make on what was made before it is read
// by the compiler's parser -- an await of a value, through parentheses, an assertion, an index, a promise's own then, catch or finally and
// each branch of a choice; a call of the harness's that resolves once the work reaches a place; values gathered -- and declared below, by
// module, each wait by what it waits on, with why: one more, or one swapped for another, is red until it races its work or is declared.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';

import { sourceOf, tree } from './tree.ts';

/** `e` read through what hides nothing of it: parentheses, a non-null or a type's assertion. */
function bare(e: ts.Expression): ts.Expression {
    while (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e) || ts.isTypeAssertionExpression(e)) e = e.expression;
    return e;
}

/** A name or a property of one, as one text: an index by a string a property, an optional chain a chain; null for anything else. */
function named(e: ts.Expression): string | null {
    const read = bare(e);
    if (ts.isIdentifier(read)) return read.text;
    if (read.kind === ts.SyntaxKind.ThisKeyword) return 'this';
    if (ts.isPropertyAccessExpression(read)) {
        const of = named(read.expression);
        return of === null ? null : `${of}.${read.name.text}`;
    }
    if (ts.isElementAccessExpression(read)) {
        const of = named(read.expression);
        const at = bare(read.argumentExpression);
        if (of === null) return null;
        return ts.isStringLiteralLike(at) ? `${of}.${at.text}` : `${of}[${at.getText().replace(/\s+/g, ' ')}]`;
    }
    return null;
}

/** A chain named() reads not, its receiver reached through a call: its names back to that receiver -- `worldOf(t).h.log.until`'s are h.log.until. */
function tail(e: ts.Expression): string | null {
    const read = bare(e);
    if (!ts.isPropertyAccessExpression(read) && !ts.isElementAccessExpression(read)) return null;
    const of = tail(read.expression);
    if (ts.isPropertyAccessExpression(read)) return of === null ? read.name.text : `${of}.${read.name.text}`;
    const at = bare(read.argumentExpression);
    if (ts.isStringLiteralLike(at)) return of === null ? at.text : `${of}.${at.text}`;
    return `${of ?? ''}[${at.getText().replace(/\s+/g, ' ')}]`;
}

/** What an await waits on: each branch of a choice, the receiver of a promise's own then, catch or finally, what Promise.resolve is handed. */
function waitedOn(e: ts.Expression): ts.Expression[] {
    const read = bare(e);
    if (ts.isConditionalExpression(read)) return [...waitedOn(read.whenTrue), ...waitedOn(read.whenFalse)];
    if (ts.isBinaryExpression(read)) {
        const kind = read.operatorToken.kind;
        if (kind === ts.SyntaxKind.CommaToken) return waitedOn(read.right);
        if ([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.QuestionQuestionToken].includes(kind)) return [...waitedOn(read.left), ...waitedOn(read.right)];
    }
    if (ts.isCallExpression(read)) {
        const callee = bare(read.expression);
        if (ts.isPropertyAccessExpression(callee) && ['then', 'catch', 'finally'].includes(callee.name.text)) return waitedOn(callee.expression);
        if (named(callee) === 'Promise.resolve' && read.arguments.length === 1) return waitedOn(read.arguments[0]!);
    }
    return [read];
}

/** The harness's calls that resolve once the work reaches a place: an answer held on the wire, the masker's timer armed, a statement on
 * the server's log, a notice held, a wait seen on the server, a place of heldWorlds.ts. */
const ARRIVALS: ReadonlySet<string> = new Set(['holdNextAnswer', 'whenArmed', 'noticesHeld', 'onTheServer']);
const arrival = (call: ts.CallExpression, callee: string): boolean => ARRIVALS.has(callee.split('.').at(-1)!) || /(^|\.)log\.until$/.test(callee)
    || (/(^|\.)place$/.test(callee) && call.arguments.length === 0);

/** Whether `call` is the hold reachedBy races: its first argument, through what hides nothing. */
function raced(call: ts.CallExpression): boolean {
    let at: ts.Node = call;
    while (ts.isParenthesizedExpression(at.parent) || ts.isNonNullExpression(at.parent) || ts.isAsExpression(at.parent) || ts.isSatisfiesExpression(at.parent)
        || ts.isTypeAssertionExpression(at.parent)) at = at.parent;
    return ts.isCallExpression(at.parent) && named(at.parent.expression) === 'reachedBy' && at.parent.arguments[0] === at;
}

/** The sealed suites' modules of `files` and the waits each makes on what was made before it, each by what it waits on, in order. */
function waitsOf(files: ReadonlyMap<string, string>): Record<string, string[]> {
    const found: Record<string, string[]> = {};
    for (const [path, text] of files) {
        if (!/^tools\/sealed\/.*\.ts$/.test(path)) continue;
        const waits: string[] = [];
        const visit = (node: ts.Node): void => {
            if (ts.isAwaitExpression(node)) {
                for (const each of waitedOn(node.expression)) {
                    const value = named(each) ?? tail(each);
                    const gathered = ts.isCallExpression(each) ? named(each.expression) : null;
                    if (value !== null) waits.push(`value ${value}`);
                    else if (gathered !== null && /^Promise\.(all|allSettled|race|any)$/.test(gathered)) waits.push(`gathered ${gathered}`);
                }
            }
            if (ts.isCallExpression(node)) {
                const callee = named(node.expression) ?? tail(node.expression);
                if (callee !== null && arrival(node, callee) && !raced(node)) waits.push(`arrival ${callee}`);
            }
            ts.forEachChild(node, visit);
        };
        visit(sourceOf(path, text));
        if (waits.length > 0) found[path] = waits.sort();
    }
    return found;
}

/** The sealed suites' modules and the waits each makes, by what each waits on, with why: work let go, the work's own side of a door, or a place
 * no promise of the lesson reaches -- a runner a notice, a write or the clock wakes, its wake ended before it starts. */
const DECLARED: Readonly<Record<string, readonly [waits: readonly string[], why: string]>> = {
    'tools/sealed/agentInterference.test.ts': [['gathered Promise.all'], 'the values its lines read, gathered'],
    'tools/sealed/chatDeletion.test.ts': [['value deletion', 'value deletion', 'value write'], 'the turn\'s write and the deletion it holds, let go, and the deletion\'s answer'],
    'tools/sealed/clearMark.test.ts': [['value change'], 'a change, let go, the work\'s side of the hook'],
    'tools/sealed/documentVersions.test.ts': [['value older', 'value older', 'value released'], 'the hook\'s door, the work\'s side, and the older request, let go, and its end'],
    'tools/sealed/historyClear.test.ts': [['arrival world.h.log.until', 'value barrier', 'value read', 'value reading', 'value released'],
        'a read, the barrier\'s door, the barrier and a read, let go; a page\'s read on the server\'s log, its step woken'],
    'tools/sealed/identityAtOnce.test.ts': [['value h.shut', 'value ingested', 'value stepping'], 'the judge\'s door, the work\'s side, and the step and the ingest\'s answer, let go'],
    'tools/sealed/identityErasureStages.test.ts': [['gathered Promise.all', 'gathered Promise.race', 'value erasing', 'value erasing', 'value erasing', 'value erasing', 'value shut',
        'value stepping', 'value stepping', 'value stepping', 'value stepping', 'value stepping', 'value stepping'],
        'the steps and the erasure it holds, let go, and its passes; its doors, the work\'s side; two doors gathered, each raced'],
    'tools/sealed/identityList.test.ts': [['value listing'], 'a listing'],
    'tools/sealed/identityStep.test.ts': [['value stepping', 'value stepping'], 'the step, let go'],
    'tools/sealed/identityView.test.ts': [['value done', 'value opened', 'value published'], 'a transaction\'s door, the work\'s side, and the transaction and its generation'],
    'tools/sealed/pageClear.test.ts': [['value barrier', 'value reading', 'value released'], 'the barrier\'s door, the barrier and the page\'s read, let go'],
    'tools/sealed/private.test.ts': [['gathered Promise.all'], 'the values its amounts read, gathered'],
    'tools/sealed/profileWithholding.test.ts': [['value change', 'value change', 'value change', 'value waited', 'value waited'],
        'a wait that races its change already (lockWaits), and the change\'s and the wait\'s ends'],
    'tools/sealed/sealedIngest.test.ts': [['arrival onTheServer', 'gathered Promise.all', 'value again', 'value asked', 'value holder', 'value holding', 'value holding', 'value next',
        'value pending', 'value pending', 'value pending', 'value pending', 'value released', 'value spent', 'value spent'],
        'requests and a holder, let go, the holder\'s door and their answers; the statement a request left on the server, gone, once the request has '
            + 'answered; a pool\'s statements gathered'],
    'tools/sealed/sealedRender.test.ts': [['arrival world.h.log.until', 'gathered Promise.all', 'gathered Promise.all'],
        'a read on the server\'s log, never awaited, that moves the clock; the offices\' values gathered'],
    'tools/sealed/spaceDeletionWrites.test.ts': [['value deleting', 'value searching', 'value write'], 'the write and the deletion, let go, and the search in flight\'s answer'],
    'tools/sealed/testing/heldWorlds.ts': [['arrival noticesHeld', 'arrival noticesHeld', 'arrival place', 'arrival place', 'arrival place', 'arrival place',
        'arrival world.h.log.until', 'arrival world.h.relay.holdNextAnswer', 'gathered Promise.all', 'gathered Promise.all', 'value ended', 'value first', 'value first',
        'value held.opened', 'value phase', 'value reached', 'value second', 'value staged', 'value written'],
        'pages written, phases and stages ended; places a runner reaches once a notice, a write or the clock wakes it: answers held on the '
            + 'wire, places, notices held, a rearm on the server\'s log; connections and runners at rest, gathered'],
    'tools/sealed/testing/steps.ts': [['gathered Promise.race'], 'a gate raced with the lesson\'s signal'],
    'tools/sealed/testing/twoWorlds.ts': [['value gate', 'value held', 'value told'],
        'the relay\'s door; the step\'s staging, which a runner reaches once the stages have ended; an opening told'],
    'tools/sealed/testing/worker.ts': [['value back', 'value done'], 'a notice of its own come back through its listening, and its close'],
    'tools/sealed/turnErasure.test.ts': [['gathered Promise.all'], 'her facts\' passages, gathered'],
    'tools/sealed/turnRemember.test.ts': [['value erased', 'value share.done'], 'the erasure and the counter it holds, let go'],
    'tools/sealed/turnRoute.test.ts': [['gathered Promise.all', 'gathered Promise.all', 'gathered Promise.all', 'value both', 'value held'],
        'the turns\' door, and the counter\'s transaction, let go; requests and the offices\' values gathered'],
    'tools/sealed/twoWorlds.test.ts': [['arrival world.h.relay.holdNextAnswer', 'value claim', 'value snapshot.gone'],
        'a claim\'s answer held on the wire, which a runner reaches once the clock moves, and an older snapshot gone'],
    'tools/sealed/typesQuestion.test.ts': [['value closing', 'value deleting', 'value erasing', 'value firstSets', 'value held', 'value holding', 'value secondSets', 'value setting',
        'value thenSets'],
        'the transactions it holds, let go: a deletion\'s, a writer\'s rows\', a walk\'s and the state sets\''],
    'tools/sealed/worldSettled.test.ts': [['gathered Promise.all', 'value called'], 'a stage\'s door a runner reaches once a step is asked; two runners at rest, gathered'],
};

// @lesson -- red with a sealed lesson that waits for what it holds alone (tools/sealed/identityErasureStages.test.ts's doors, and a
// dozen holds of eight suites besides): the erasure or the slice that is to reach it ends first, and the lesson waits to its bound, 180 s,
// holding its suite; red with such a wait read past -- in parentheses, through an index, a promise's own catch, a branch of a choice --
// that the census counted not; and red with a declared wait swapped for another at the same count.
test('every wait of a sealed lesson for what it holds races the work that is to reach it; every other wait on what was made before it is declared, by module and by what it waits on', () => {
    assert.deepEqual(waitsOf(tree().files), Object.fromEntries(Object.entries(DECLARED).map(([path, [waits]]) => [path, [...waits].sort()])));
    // The controls: a door's arrival and holds awaited alone, in any form an expression gives them, planted, are each read by what they wait
    // on; the same raced, a call, a tag, a new promise and one outside the sealed suites are not. Each a module, as the suites are.
    const planted = new Map([
        ['tools/sealed/planted.test.ts', [
            'export {};', 'const erasing = runner.pass();', 'await archives.at;', 'await held;', 'assert.equal(await held, 1);', '(await claim)();', 'await snapshot?.gone;',
            'await held!;', 'const claim = world.h.relay!.holdNextAnswer(CLAIM);', 'await world.maskerTimer.whenArmed(1);', 'await world.h.log.until(read);',
            'const { first } = noticesHeld();', 'const at = place();', 'await Promise.all([first, at]);',
            'await (door.at);', 'await door[0];', 'await door[\'at\'];', 'await (ready ? held : other);', 'await older.catch(() => {});', 'await (held as Promise<void>);',
            'await Promise[\'race\']([held]);', 'await (world.maskerTimer).whenArmed(2);', 'await (held satisfies Promise<void>);', 'await (<Promise<void>>held);',
            'await this.held;', 'await (setup(), held);', 'await (held || other);', 'await (held && other);', 'await (held ?? other);', 'await held.then(() => 1);',
            'await held.finally(() => {});', 'await onTheServer(sql, text);', 'await Promise.allSettled([held]);', 'await Promise.any([held]);',
            'await reachedBy(held, world.h.log.until(read), \'a read its second\');', 'await other(world.h.log.until(read), erasing);',
            'await Promise.resolve(door.at);', 'await worldOf(t).maskerTimer.whenArmed(1);', 'await (await opened).h.log.until(read);', 'await worldOf(t)[\'maskerTimer\'].whenArmed(3);',
            'await worldOf(t)[(\'maskerTimer\')].whenArmed(4);', 'await worldOf(t).held;', 'await (await doors).door.at;', 'await doors()[0];',
        ].join('\n')],
        ['tools/sealed/raced.test.ts', [
            'export {};', 'await reachedBy(held, erasing, \'the archives\\\' door\');', 'await archives.reached(erasing, \'its door\');',
            'await reachedBy(world.h.log.until(read), erasing, \'a read\');', 'await reachedBy((world.maskerTimer.whenArmed(1)), pending, \'its timer\');',
            'function place() { return 1; }', 'await sql<Row[]>`SELECT 1`;', 'await new Promise((resolve) => setTimeout(resolve, 5));', 'await runner.pass();',
            'const tagged = place(tag.id);', 'await reachedBy(world.h.log.until(read)!, erasing, \'a read\');', 'await reachedBy(world.h.log.until(read) as Promise<void>, erasing, \'a read\');',
            'await reachedBy(world.h.log.until(read) satisfies Promise<void>, erasing, \'a read\');', 'await reachedBy(<Promise<void>>world.h.log.until(read), erasing, \'a read\');',
            'await Promise.resolve(1);', 'await Promise.resolve();',
        ].join('\n')],
        ['services/core/src/planted.test.ts', 'export {};\nawait held;\nawait world.maskerTimer.whenArmed(1);\n'],
    ]);
    assert.deepEqual(waitsOf(planted), { 'tools/sealed/planted.test.ts': [
        'arrival h.log.until', 'arrival maskerTimer.whenArmed', 'arrival maskerTimer.whenArmed', 'arrival maskerTimer.whenArmed', 'arrival noticesHeld',
        'value [0]', 'value door.at', 'value doors', 'value held', 'arrival onTheServer', 'arrival place', 'arrival world.h.log.until',
        'arrival world.h.log.until', 'arrival world.h.log.until',
        'arrival world.h.relay.holdNextAnswer', 'arrival world.maskerTimer.whenArmed', 'arrival world.maskerTimer.whenArmed', 'gathered Promise.all', 'gathered Promise.allSettled',
        'gathered Promise.any', 'gathered Promise.race', 'value archives.at', 'value claim', 'value door.at', 'value door.at', 'value door.at', 'value door[0]', 'value opened',
        ...Array.from({ length: 13 }, () => 'value held'), 'value older', 'value other', 'value other', 'value other', 'value other', 'value snapshot.gone', 'value this.held',
    ].sort() });
});
