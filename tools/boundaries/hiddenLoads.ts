// What a module loads by a name or a path a static walk of its imports cannot follow, read with TypeScript's parser: the
// loader law of the masker's closure and the core's (tools/boundaries.test.ts), and of the live identity provider's oracle
// (tools/idp/scope.test.ts), one copy of the reading for each closure that must hold nothing a walk cannot see.

import ts from 'typescript';

/**
 * What in a module loads code or a native module by a name or a path the cruise cannot follow -- getBuiltinModule, require, createRequire,
 * a loader registered or a binding opened, import() of no literal, eval, Function, `.constructor` read outside a comparison --, a token a
 * form, sorted, a module holding any refused by name. A reading of syntax: what it cannot read meets a masker no database grant reaches.
 */
export function hiddenLoads(file: string, text: string): string[] {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const found = new Set<string>();
    const literal = (n: ts.Node | undefined): boolean => n !== undefined && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n));
    // A loader method named after the Node API it is: the require a module handle hands back, a loader hook, a native load.
    const METHOD = new Map([['createRequire', 'createRequire'], ['require', 'require'], ['register', 'module.register'],
        ['registerHooks', 'module.register'], ['dlopen', 'process.dlopen'], ['binding', 'process.binding'], ['_linkedBinding', 'process.binding'],
        ['execve', 'process.execve'], ['_load', 'Module._load'], ['_compile', 'Module._compile'], ['_resolveFilename', 'Module._resolveFilename']]);
    /** Whether a node wraps an expression and hides nothing: parentheses, a cast, a satisfies, a non-null assertion. */
    const isWrapper = (n: ts.Node): n is ts.ParenthesizedExpression | ts.AsExpression | ts.SatisfiesExpression | ts.NonNullExpression | ts.TypeAssertion =>
        ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isSatisfiesExpression(n) || ts.isNonNullExpression(n) || ts.isTypeAssertionExpression(n);
    /** An expression with the parentheses, casts, satisfies and non-null assertions around it taken off. */
    const unwrapped = (n: ts.Expression): ts.Expression => {
        while (isWrapper(n)) n = n.expression;
        return n;
    };
    const keyText = (n: ts.Node): string | null => (literal(n) ? (n as ts.StringLiteral).text : null);
    /** What an expression may hold, each one unwrapped: itself; a comma's right side; each side of `??`, `||` and `&&`; each branch of `?:`. */
    const branches = (n: ts.Expression): ts.Expression[] => {
        const e = unwrapped(n);
        if (ts.isConditionalExpression(e)) return [...branches(e.whenTrue), ...branches(e.whenFalse)];
        if (!ts.isBinaryExpression(e)) return [e];
        const operator = e.operatorToken.kind;
        if (operator === ts.SyntaxKind.CommaToken) return branches(e.right);
        if (operator === ts.SyntaxKind.QuestionQuestionToken || operator === ts.SyntaxKind.BarBarToken || operator === ts.SyntaxKind.AmpersandAmpersandToken) return [...branches(e.left), ...branches(e.right)];
        return [e];
    };
    const GLOBAL_NAMES: readonly string[] = ['globalThis', 'global', 'self'];
    /** The global object, in any branch: by one of its names, or one of them read off the global object by dot or by a literal key. */
    const isGlobal = (n: ts.Expression): boolean => branches(n).some((e) => (ts.isIdentifier(e) && GLOBAL_NAMES.includes(e.text))
        || (ts.isPropertyAccessExpression(e) && GLOBAL_NAMES.includes(e.name.text) && isGlobal(e.expression))
        || (ts.isElementAccessExpression(e) && GLOBAL_NAMES.includes(keyText(e.argumentExpression) ?? '') && isGlobal(e.expression)));
    /** process, in any branch: by its name, or read off the global object by dot or by a literal key. */
    const isProcess = (n: ts.Expression): boolean => branches(n).some((e) => (ts.isIdentifier(e) && e.text === 'process')
        || (ts.isPropertyAccessExpression(e) && e.name.text === 'process' && isGlobal(e.expression))
        || (ts.isElementAccessExpression(e) && keyText(e.argumentExpression) === 'process' && isGlobal(e.expression)));
    /** process's module, by either of its names. */
    const isProcessModule = (n: ts.Expression | undefined): boolean => n !== undefined && ['process', 'node:process'].includes(keyText(n) ?? '');
    /** A loader of METHOD's, by its name. */
    const loaderNamed = (name: string): void => { if (METHOD.has(name)) found.add(METHOD.get(name)!); };
    /** The member a destructuring's element reads: its name, null for one decided at run time, undefined for a rest. */
    const memberOf = (element: ts.ObjectBindingPattern['elements'][number] | ts.ObjectLiteralElementLike): string | null | undefined => {
        if (ts.isSpreadAssignment(element) || (ts.isBindingElement(element) && element.dotDotDotToken !== undefined)) return undefined;
        if (ts.isShorthandPropertyAssignment(element)) return element.name.text;
        const key = ts.isBindingElement(element) ? element.propertyName ?? element.name : element.name;
        if (key === undefined || ts.isObjectBindingPattern(key) || ts.isArrayBindingPattern(key)) return undefined;
        if (ts.isComputedPropertyName(key)) return keyText(key.expression);
        return ts.isIdentifier(key) || ts.isPrivateIdentifier(key) || ts.isStringLiteral(key) || ts.isNoSubstitutionTemplateLiteral(key) || ts.isNumericLiteral(key) ? key.text : null;
    };
    /** What a destructuring is taken off: process, the global object, or anything else. */
    const offOf = (from: ts.Expression | undefined): 'process' | 'global' | 'other' => (from === undefined ? 'other' : isProcess(from) ? 'process' : isGlobal(from) ? 'global' : 'other');
    /**
     * What a destructuring at `whole` of `pattern` reads: a loader off process, by its name or by one decided at run time; process
     * off the global object, its own pattern then read as process's; constructor off anything.
     */
    const destructured = (pattern: ts.ObjectBindingPattern | ts.ObjectLiteralExpression, off: 'process' | 'global' | 'other', whole: ts.Node): void => {
        const elements: ReadonlyArray<ts.ObjectBindingPattern['elements'][number] | ts.ObjectLiteralElementLike> = ts.isObjectBindingPattern(pattern) ? pattern.elements : pattern.properties;
        for (const element of elements) {
            const member = memberOf(element);
            if (member === 'constructor') found.add(whole.getText(source));
            if (off === 'process') {
                if (member === null) found.add(whole.getText(source));
                else if (member !== undefined && METHOD.has(member)) found.add(METHOD.get(member)!);
            } else if (off === 'global' && member === 'process') {
                const inner = ts.isBindingElement(element) ? element.name : ts.isPropertyAssignment(element) ? unwrapped(element.initializer) : undefined;
                if (inner !== undefined && (ts.isObjectBindingPattern(inner) || ts.isObjectLiteralExpression(inner))) destructured(inner, 'process', whole);
            }
        }
    };
    /** A read of the member constructor, by dot or by a literal key. */
    const constructorRead = (n: ts.Node): n is ts.PropertyAccessExpression | ts.ElementAccessExpression => (ts.isPropertyAccessExpression(n) && n.name.text === 'constructor')
        || (ts.isElementAccessExpression(n) && keyText(n.argumentExpression) === 'constructor');
    /** The comparisons a read of .constructor may be an operand of: ===, !==, == and != alone -- not instanceof, a switch or a call's argument. */
    const EQUALITY = new Set([ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsToken]);
    /**
     * Whether a read of .constructor goes nowhere a Function could be called from or named under another name: the callee of a call or
     * a construction, which its own rule names; or, past the parentheses, casts, satisfies and non-null assertions around it -- which hide
     * nothing --, an operand of a comparison of EQUALITY's, of a typeof, or the object of its `.name` or of a member this law names.
     */
    const inert = (read: ts.Expression): boolean => {
        if ((ts.isCallExpression(read.parent) || ts.isNewExpression(read.parent)) && read.parent.expression === read) return true;
        let operand: ts.Expression = read;
        while (isWrapper(operand.parent)) operand = operand.parent;
        const parent = operand.parent;
        if (ts.isBinaryExpression(parent) && EQUALITY.has(parent.operatorToken.kind)) return true;
        if (ts.isTypeOfExpression(parent)) return true;
        return ts.isPropertyAccessExpression(parent) && parent.expression === operand && (parent.name.text === 'name' || METHOD.has(parent.name.text));
    };
    const visit = (node: ts.Node): void => {
        if (ts.isIdentifier(node)) {
            // getBuiltinModule, createRequire, eval and Function have no benign use in the masker's closure: an import
            // name, a property name or a call, each is the identifier, so each is refused wherever it stands.
            if (['getBuiltinModule', 'createRequire', 'eval', 'Function'].includes(node.text)) found.add(node.text);
        }
        if (ts.isCallExpression(node)) {
            if (node.expression.kind === ts.SyntaxKind.ImportKeyword && !literal(node.arguments[0])) {
                found.add(`import(${node.arguments[0]?.getText(source) ?? ''})`);
            }
            if (ts.isIdentifier(node.expression) && node.expression.text === 'require') found.add('require');
        }
        // A call or a construction through .constructor, named by itself; any other read of it that escapes, by its own text.
        if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && constructorRead(node.expression)) found.add(node.getText(source));
        else if (constructorRead(node) && !inert(node)) found.add(node.getText(source));
        // A destructuring: a declaration's, a parameter's or a nested element's pattern and its initializer, or an assignment's.
        if ((ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) && ts.isObjectBindingPattern(node.name)) {
            destructured(node.name, offOf(node.initializer), node);
        }
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isObjectLiteralExpression(unwrapped(node.left))) {
            destructured(unwrapped(node.left) as ts.ObjectLiteralExpression, offOf(node.right), node);
        }
        // A loader imported or re-exported by name from process's module -- the module system's own destructuring of process --,
        // renamed or by a string's name; and a re-export of all of it, which hands every loader by name to whatever imports from the
        // module that re-exports it. A type's import loads nothing.
        if (ts.isImportDeclaration(node) && isProcessModule(node.moduleSpecifier) && node.importClause?.isTypeOnly !== true) {
            const named = node.importClause?.namedBindings;
            if (named !== undefined && ts.isNamedImports(named)) for (const element of named.elements) if (!element.isTypeOnly) loaderNamed((element.propertyName ?? element.name).text);
        }
        if (ts.isExportDeclaration(node) && isProcessModule(node.moduleSpecifier) && !node.isTypeOnly) {
            const clause = node.exportClause;
            if (clause === undefined || ts.isNamespaceExport(clause)) found.add(node.getText(source));
            else for (const element of clause.elements) if (!element.isTypeOnly) loaderNamed((element.propertyName ?? element.name).text);
        }
        if (ts.isPropertyAccessExpression(node)) {
            const name = node.name.text;
            if (METHOD.has(name)) found.add(METHOD.get(name)!);
            else if (name === 'resolve' && ts.isMetaProperty(node.expression)) found.add('import.meta.resolve');
        }
        if (ts.isElementAccessExpression(node)) {
            // A member read by bracket. Of the global object or process, a non-literal key is a name decided at run time;
            // of any object, a literal key that names a loader (process['getBuiltinModule'], globalThis['eval'],
            // m['_load']) is the dot form in disguise, which neither the identifier scan nor the cruise's getBuiltinModule
            // detection reads. The object is read through its parentheses and casts.
            const key = node.argumentExpression;
            const global = isGlobal(node.expression) || isProcess(node.expression);
            const loader = ['eval', 'Function', 'getBuiltinModule', 'createRequire', 'require', ...METHOD.keys()];
            if ((global && !literal(key)) || (literal(key) && loader.includes((key as ts.StringLiteral).text))) found.add(node.getText(source));
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return [...found].sort();
}
