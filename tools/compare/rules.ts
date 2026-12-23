// What each difference between two releases' public documents is worth: the policy of docs/architecture/releases.md, one line a
// difference, which the comparison (schemas.ts, documents.ts) finds and the gate (gate.ts) refuses or passes.
//
// A VERDICT IS THE CALLER'S, NOT THE SCHEMA'S. The same difference is worth one thing where the server takes the schema, in a request,
// and another where it answers it: a value more in a request is taken from whoever sends it, and in an answer it reaches a program that
// does not know it. So a schema's rules stand twice, under `request` and under `answer`.

/**
 * break       a program, or an SDK of ours, right by the last release's documents stops working: refused in every 1.x
 * grows       an answer holds what a program must ignore: refused in a 1.0.x. An SDK of 1.0.0, or its CLI, refuses it, but where the
 *             answer's schema left room for it, or no SDK reads it: there a client of somebody's own may
 * person      only a person can say what it does: refused until one accepts it (accepted.json)
 * adds        an addition no reader refuses: passes, told in the changelog
 * gone        a name never promised that goes: passes, told in the changelog
 * declared    an answer declared tighter, or a printed one declared otherwise, which sends nothing new: passes. An SDK of 1.0.1 or later
 *             holds an answer to its types, its required members and its texts' form alone, so it takes what an earlier server sends
 * unpromised  a name never promised that changes or comes: passes
 * words       what a person reads: passes
 * number      the documents' own number: passes
 */
export type Verdict = 'break' | 'grows' | 'person' | 'adds' | 'gone' | 'declared' | 'unpromised' | 'words' | 'number';

/** The verdicts whose change the changelog tells: with a refused one accepted, which says so too. */
export const TOLD: ReadonlySet<Verdict> = new Set(['adds', 'gone', 'grows', 'break', 'person']);

/** `taken`: of an answer that grows, that the SDKs of 1.0.0 take it, or that none of them reads it. */
type Rule = { readonly verdict: Verdict; readonly what: string; readonly whom?: string; readonly instead?: string; readonly taken?: true };

const CALLER = 'a program written on an earlier release, whose call is refused';
const READER = 'a program that reads it';
const OLD_SDK = 'an SDK, a CLI or an MCP server of 1.0.0 that reads it, which refuses the whole answer, after its write if it made one';
const NEW_SDK = 'an SDK made from this tree that reads it, which refuses the answer of a server of an earlier release';
const OWN_CLIENT = "a client of somebody's own that refuses what it does not know; no SDK of 1.0.0 refuses it";
const OWN_READER = "a script, or an agent's host, that refuses what it does not know";
const EVERY_SDK = 'every SDK, those made from this tree too: each refuses there whatever it does not know';
const OLD_CLI = 'whoever runs an earlier CLI, which prints it in clear as it prints every member it does not know';
const UNKNOWN = 'whoever a person finds, reading it';

const KEEP = 'keep it in every 1.x, say under Deprecated what to use, and remove it in 2.0, twelve months later at the least';
const TAKE = 'go on taking what was taken, with what is new beside it';
const ASKED = 'send it only to who asks for it with a new input, which a person then accepts in tools/compare/accepted.json, or hold it for a minor';
const OPTIONAL = 'leave it optional, with a default that does what is done today';
const UNREQUIRED = 'send it, and leave it out of the required members';
const ANOTHER = 'give it an operation or an input of its own';
const NUMBER = 'give it a number of its own beside the one there is, sent only to who asks for it';
const READ = 'read who meets it; if it breaks nobody, or has to go out all the same, accept it in tools/compare/accepted.json';

const breaks = (what: string, whom: string, instead: string): Rule => ({ verdict: 'break', what, whom, instead });
const grows = (what: string): Rule => ({ verdict: 'grows', what, whom: OLD_SDK, instead: ASKED });
const opens = (what: string, whom: string): Rule => ({ verdict: 'grows', what, whom, instead: ASKED, taken: true });
const person = (what: string): Rule => ({ verdict: 'person', what, whom: UNKNOWN, instead: READ });
const passes = (verdict: Verdict, what: string): Rule => ({ verdict, what });

export const RULES = {
    // ---- a schema the server takes
    'request.member.more': passes('adds', 'an optional member more in a request'),
    'request.member.more.open': person('a member more in a request that took members of any name: one sent under it may be refused, or read'),
    'request.member.more.required': breaks('a required member more in a request', CALLER, OPTIONAL),
    'request.member.less': breaks('a member less in a request', CALLER, KEEP),
    'request.member.required': breaks('a member of a request, optional before, is required', CALLER, OPTIONAL),
    'request.member.optional': passes('adds', 'a member of a request, required before, is optional'),
    'request.value.more': passes('adds', 'a value more in a request'),
    'request.value.less': breaks('a value less in a request', CALLER, KEEP),
    'request.values.open': passes('adds', 'a request takes any value where it took a closed list'),
    'request.values.closed': breaks('a request takes a closed list where it took any value', CALLER, TAKE),
    'request.type.more': passes('adds', 'a type more in a request'),
    'request.type.less': breaks('a type less in a request', CALLER, TAKE),
    'request.bound.wider': passes('adds', 'a wider bound in a request'),
    'request.bound.narrower': breaks('a narrower bound in a request', CALLER, TAKE),
    'request.text.free': passes('adds', "a text's form no longer asked of a request"),
    'request.text.asked': breaks("a text's form asked of a request, where any was taken", CALLER, TAKE),
    'request.text.other': person("another form of a request's text"),
    'request.default.other': breaks("another default of a request's member", 'a program that leaves the member out', 'keep the default, and give the new one a member or a value of its own'),
    'request.default.said': person("a default said of a request's member, where none was"),
    'request.form.more': passes('adds', 'a form more in a request'),
    'request.form.less': breaks('a form less in a request', CALLER, KEEP),
    'request.form.both': person('two forms of a request that nothing tells apart, of which one alone may hold: one of both at once may be refused'),
    'request.open': passes('adds', 'a request takes members of any name'),
    'request.closed': breaks('a request refuses members of another name, which it took', CALLER, TAKE),
    'request.repeats': passes('adds', "a request's list may repeat an item"),
    'request.distinct': breaks("a request's list may not repeat an item", CALLER, TAKE),
    // ---- a schema the server answers
    'answer.member.more': grows('a member more in an answer, its object declared closed'),
    'answer.member.more.open': opens('a member more in an answer, its object declared open', OWN_CLIENT),
    'answer.member.more.required': breaks('a member more in an answer, required', NEW_SDK, UNREQUIRED),
    'answer.secret.more': breaks('a secret more in an answer that exists', OLD_CLI, ANOTHER),
    'answer.member.less': breaks('a member less in an answer', READER, KEEP),
    'answer.member.optional': breaks('a member of an answer, always there before, may be absent', READER, 'go on sending it'),
    'answer.member.required': breaks('a member of an answer, optional before, is required', NEW_SDK, UNREQUIRED),
    'answer.value.more': grows('a value more in an answer'),
    'answer.value.more.open': opens('a value more in an answer, among those known of one that may be another', OWN_CLIENT),
    'answer.value.less': person('a value less in an answer, which a program may wait for'),
    'answer.values.open': grows('an answer holds any value where it held a closed list'),
    'answer.values.closed': passes('declared', 'an answer holds a closed list where it held any value'),
    'answer.state.end': breaks('an end more of a job', 'a program that waits for the ends it knows, and waits for ever', 'keep to the ends there are, and say the rest in the outcome'),
    'answer.state.more': person('a state more of a job, which is no end of it'),
    'answer.constant': breaks('another constant in an answer', 'a program that tells the answers apart by it', 'add a form of its own beside the one there is'),
    'answer.sentence': grows('other words in a sentence an answer holds as a constant'),
    'answer.type.more': breaks('a type more in an answer', READER, 'say it in a new member'),
    'answer.type.less': breaks('a type less in an answer', NEW_SDK, 'leave the type declared'),
    'answer.bound.wider': grows('a wider bound in an answer'),
    'answer.bound.narrower': passes('declared', 'a narrower bound in an answer'),
    'answer.text': person("another form of an answer's text"),
    'answer.form.more': grows('a form more in an answer'),
    'answer.form.more.open': opens('a form more in an answer, of which its schema refused nothing', OWN_CLIENT),
    'answer.form.other': breaks('a form more in an answer, without what every form had', READER, 'give the new form every member the others all hold'),
    'answer.form.less': person('a form less in an answer, which a program may wait for'),
    'answer.form.both': person('two forms of an answer that nothing tells apart, of which one alone might hold: one of both at once may be sent'),
    'answer.open': grows('an answer may hold members of any name'),
    'answer.closed': passes('declared', 'an answer holds no member of another name'),
    'answer.repeats': grows("an answer's list may repeat an item"),
    'answer.distinct': passes('declared', "an answer's list repeats no item"),
    // What an encrypted answer travels in is a format of the wire, whose readers take nothing beside what they know.
    'answer.envelope': breaks('a change of what an encrypted answer travels in', EVERY_SDK, NUMBER),
    // ---- what a command prints and a tool answers, whose reader holds no schema of the last release's, but for the CLI's own where it
    // prints an answer without its secret (documents.ts, ownReading)
    'output.more': opens('more in what a command prints or a tool answers', OWN_READER),
    'output.declared': passes('declared', 'what a command prints or a tool answers, declared otherwise'),
    // ---- either side
    'schema.deprecated': passes('adds', 'a member said deprecated, or no longer'),
    'schema.secret': person('a member of an answer, or of a request, becomes a secret or stops being one'),
    'schema.keyword': person('a part of a schema the comparison does not read'),
    // ---- an operation
    'operation.more': passes('adds', 'an operation more'),
    'operation.less': breaks('an operation less', CALLER, KEEP),
    'operation.moved': breaks('an operation under another method or path', CALLER, 'serve the old one too'),
    'operation.stable': passes('adds', 'an operation promised for the whole of 1.x'),
    'operation.preview': breaks('an operation promised before, marked preview', CALLER, 'leave it stable: preview is for a new operation alone'),
    'operation.deprecated': passes('adds', 'an operation said deprecated'),
    'operation.undeprecated': passes('adds', 'an operation no longer said deprecated'),
    'operation.requirement': person('another requirement of an operation'),
    'operation.window.longer': passes('adds', 'an idempotency key remembered longer'),
    'operation.window.shorter': breaks('an idempotency key forgotten sooner', 'a program that asks a write again late, and makes it twice', 'keep the window'),
    'operation.media.more': passes('adds', 'a media type more'),
    'operation.media.less': breaks('a media type less', CALLER, KEEP),
    'operation.fields.more': passes('adds', 'a name more ?fields takes'),
    'operation.fields.less': breaks('a name less ?fields takes', CALLER, KEEP),
    'operation.header.more': passes('adds', "a header more of an answer's"),
    'operation.header.less': breaks("a header less of an answer's", READER, KEEP),
    'operation.success.more': person('a success under another status'),
    'operation.success.less': breaks('a status of success less', READER, KEEP),
    // ---- a refusal
    'refusal.more': passes('adds', 'a refusal more'),
    'refusal.less': person('a refusal less, whose case is answered otherwise'),
    'refusal.unexplained.less': passes('adds', 'no more a failure of the server that says nothing'),
    'refusal.other': breaks("another status, action or retry of a refusal's code", 'a program that does what the code asked', 'give the case a code of its own'),
    // ---- the command line
    'command.more': passes('adds', 'a command more'),
    'command.less': breaks('a command less', 'a script that runs it', KEEP),
    'command.flag.more': passes('adds', 'a flag more'),
    'command.flag.less': breaks('a flag or an argument less', 'a script that gives it', KEEP),
    'command.flag.required': breaks('a flag or an argument a line must give, which it need not before', 'a script that leaves it out', OPTIONAL),
    'command.flag.optional': passes('adds', 'a flag or an argument a line may leave out, which it must give before'),
    'command.other': person('another reading of a command'),
    // ---- MCP
    'tool.more': passes('adds', 'a tool more'),
    'tool.less': breaks('a tool less', 'an agent told to use it', KEEP),
    'tool.protocol.more': passes('adds', "a revision more of MCP's protocol"),
    'tool.protocol.less': breaks("a revision less of MCP's protocol", 'a host that speaks no other', KEEP),
    'tool.other': person('another reading of a tool'),
    // ---- a document
    'document.other': person('a part of a document the comparison does not read'),
    'unpromised.more': passes('unpromised', 'a name never promised, new or changed'),
    'unpromised.less': passes('gone', 'a name never promised, gone'),
    words: passes('words', 'other words'),
    number: passes('number', "the document's own number"),
} as const satisfies Readonly<Record<string, Rule>>;

export type RuleId = keyof typeof RULES;

/** A difference found: its rule, where it stands, what it is of, the names the changelog may tell it by, and who meets it. */
export type Finding = {
    readonly rule: RuleId;
    /** The component and its member, or the operation, the command or the tool. */
    readonly place: string;
    /** The member, the value or the bound, where the place does not say it. */
    readonly detail: string;
    /** What the changelog tells it by, any one of them: its own names, or those of where it stands. */
    readonly names: readonly string[];
    /** The operations that take or answer it. */
    readonly operations: readonly string[];
    /** What answers.ts marks the answers by that a reader of the last release may refuse for it: the first, those that show it. */
    readonly marks: readonly string[];
};

export const verdictOf = (finding: Finding): Verdict => RULES[finding.rule].verdict;

/** Whether an SDK of the last release may refuse an answer for this: a break, a growth that no schema left room for, or what a person has to read. */
export const refusable = ({ rule }: Pick<Finding, 'rule'>): boolean => {
    const { verdict, taken }: Rule = RULES[rule];
    return verdict === 'break' || verdict === 'person' || (verdict === 'grows' && taken !== true);
};

/** A finding in one line: what the gate prints, and what an entry of accepted.json repeats. */
export const lineOf = ({ rule, place, detail }: Finding): string => `${place}: ${RULES[rule].what}${detail === '' ? '' : `: ${detail}`}`;
