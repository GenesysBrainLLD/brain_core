# What GenesysBrain is and how it works

This page covers what the product is; its two services, the core and the masker; the ingest and the three stages that build a
document's passages, its brief and its typed records; the search and the answers written from it; the chat; the agents; and the
surfaces it is used through. The other pages take each part further: the [index](README.md) lists them.

## What it is

GenesysBrain keeps a memory for agents and people. A writer sends a text into a Space of a project: a document, or a statement it
said.
The product reads it, keeps it masked, and builds from it what a reader asks of it: the passages nearest a question, an answer a model
writes from them, and the typed records the text states.
The chat makes that memory a conversation, whose model may remember facts held to its speaker's words.

Who may read and write what is decided from the product's own tables, never from a token's claims: [Projects, Spaces and
keys](spaces-and-keys.md) says how.

## Two services: the core and the masker

**The core** owns the database: every table, in one Postgres schema, `core`, the schema owned by a role nothing logs in as, while the
core's processes connect as a role that owns nothing.
It runs as two processes: the API, which serves the requests, and the worker, which runs the ingest's stages, the deletions, the
erasures, the identity steps and the upkeep.

**The masker** is a service of its own, which owns no table and has no role in the database.
It reads in clear every text a client sends to the memory -- a write, a turn of the chat, a question, a tool's call -- before the core
does, and hands the core the text masked: each name and personal value it finds, of the categories the project masks, replaced by a
tag, the values sealed. An administrator's declaration of a type, though, the core reads first, and then has the masker mask it
([Founding choices and the security model](security-model.md)).
It holds the keys that seal and open those values, which the core never holds: the core keeps the masker's keys only wrapped under a
key of the masker's own.
It writes every completion of an answer: it sends the core's masked prompt to the chat model and masks what the model wrote before the
core reads a word of it.
[Masking and the clear](masking.md) says what it hides; [Founding choices and the security model](security-model.md) why it stands
apart.

## Two ways in: sealed, or at the edge

A client of the SDKs seals its request for the masker, in an envelope encrypted to the masker's key: the core reads its header and
passes it on, and only the masker opens it.
A sealed read -- a search, a turn, a page of a thread -- is answered encrypted for a key the client named in its request, so that a
captured request replayed gets a reply it cannot open; what it renders in clear, the masker encrypts for that key itself. A sealed
write is answered as any write is, by its job's receipt in plain JSON, the first time and when asked again.
A client that does not seal calls the masker's edge instead, in JSON over TLS, with an edge credential that lives 15 minutes at the
most: the edge takes the ingest, the search, a job's state, the list of readable Spaces, an administrator's list of identities, and the
hosted MCP.
Everything else, the chat and the administration among it, is the core's API.

## The ingest: a write, then three stages

A write is accepted at once and answered with a job, which the client follows; the worker runs it from a queue.
A document's version is built in three stages, each a job of its own, each committed in one transaction, the next enqueued by the commit of
the one before. The job a write is answered with ends as the first stage does, and says beside its own end how far each later stage has come
where its read's `fields` names `laterStages`:

1. **Passages.** The pages are cut on their structure into passages, each kept masked, with its words for the lexical search and its
   vector for the semantic one; each table is also kept line by line, its cells in order, 200 a line at the most, a longer line's tail
   in its last cell; and where a passage writes a name's tag and, right after it in brackets, a tag of the same kind or a short form --
   one word of two to ten letters or `&`, beginning with a capital and holding two capitals or more --, the two are kept as a pair.
   From this commit the version is the one readers see, before its brief and its records exist.
2. **The brief.** A model writes the document's brief from its passages -- its title, kind, summary, parties, defined terms and
   sections, and the period and the day it states -- and the masker masks it as the source was masked. The model reads the start of the
   document's masked passages, 24,000 characters at the most; a document whose start is past the masker's budget gets no brief.
   A memory said, and a typed write, ask no brief; a document's pages declared said still get one.
   A document's page sent alone makes a version of its own ([The memory](memory.md#how-a-document-enters)), which the next page's replaces,
   its brief with it. So whoever sends several pages says of each but the last that others follow, as `gb` and the SDKs' `ingestDocument` do
   by themselves, and the document's brief is asked for once, after the last. Where the next page does not come, it is asked for five
   minutes later, if the key that sent the page still holds; where a sender goes on for hours, page after page, there is none until the
   last. A page of which nothing is said, a document sent whole and a memory have their brief asked for at once.
3. **The records.** One schema step chooses, from the project's catalog of types and the brief, the types the document's records are
   written under, none that an administrator left to typed writes alone ([Who fills a type](agents-together.md#who-fills-a-type)), and may
   propose new ones; then a model extracts the records section by section, each masked. A section is a run of whole
   passages of at most 18,000 characters, a longer passage a section of its own; the stage reads a document's first eight sections at the
   most, none where the schema step chose no type, and no section whose own pages are past the masker's budget, and it keeps 480 records of
   a document at the most. The model is asked for a section whole, for its first 25 records; what it states past them is asked for in
   parts, at once, the section still in view. So each answer is short, and where a call gets none the records of the others are written. A
   section nothing was read of is counted unread and one read in part so, and the records tool says of a set, of any type that texts fill,
   how many documents in its reach were not read whole. A section that was read to its end may still have a fact that the model left out: a
   total that matters is checked against the text.
   A record carries its type and version, its fields, the passage it rests on and the exact words of it the record cites where the
   passage holds them, the period of what it states where it states one, its participants -- the identities taking part, each with its
   role -- and the key of its unit where it states one ([What holds now](what-holds-now.md)); each record also gets a vector.
   A project whose administrators turn its records off has its documents read by no model at this stage, and no record extracted from
   them; typed records are written all the same. Each third stage reads the switch as it runs, so turning it back on reads no document
   again ([Limits](limits.md#types-and-agents)).
   A typed write -- records of a declared type, which an agent or a person sends -- takes no schema step and no chat model; each record
   still gets its vector.

Where the model provider is away, or its quota spent, the brief and the records wait for it, a week at the most, while the document is read
and found by its passages. The first stage waits for a spent quota alone: whoever wrote is told within seconds that a write failed
([Limits](limits.md#writes)).

So the stages build two things a reader can use besides the text: the project's schema, its catalog of types, which starts from ten
built-in types and grows by the types the schema steps create and the administrators declare ([Agents working together](agents-together.md)
says when each enters it); and the typed records, whose participants link the entities each document names.
[The memory](memory.md) says what a write becomes, and [What holds now](what-holds-now.md) how records are read.

## The search and its answers

A search names the Spaces it reads, one to fifty, and the reader must be allowed to read each of them, or the whole search is refused.
It is one database statement under the read rule, with two channels: the question's words, by BM25, and its vector, by an HNSW index,
each read in every Space's own partition, the vector in its exact order where a Space's index gives fewer than 40 passages. Each
channel keeps the 40 best passages of all the Spaces read together, so that one Space's may take the places of another's; the two lists
are fused by reciprocal rank into at most 10 rows, a writer's passages of the same words, said by one speaker through one host, one row,
the latest stated, the others listed beside it.
The question is masked by the masker before the core reads it, so that it searches the masked text with the masked question.
A vector is made from a text's first 8,192 bytes ([Limits](limits.md#search-answers-and-days)); where the embeddings model gives the
question no vector, the search is refused, and never answered from the question's words alone: `503 unavailable`, or `deadline_exceeded`
where the wait for it passed the request's own deadline, to be asked again; or `503 model_provider_refused` where the provider refuses the
installation's calls, which whoever runs it puts right ([What an operation promises](promises.md#a-503-to-be-sent-again)).

A search asks for rows, for an answer, or for an answer reasoned step by step.
An answer is first a direct one, written in one completion from the rows found; it is kept only where its model says it comes from
the memory and the rows it cites are rows it was shown. Its prompt tells its model to leave a question on the project's catalog -- its
types, their versions, where each came from and who created it -- to the agent, whose first context lists the versions of every type the
asker reads a record of and, where the asker may list the catalog, of every type no schema step created, and which answers resting on them.
Otherwise, and for a reasoned answer, an agent reads further, at most ten steps, each a completion that calls one of its tools or
answers: the records of a type, a unit's history, an identity's places, the relations from an identity, a page of a document, a search,
the records nearest a question, and a computation on the values the memory holds masked -- numbers, amounts' tags and earlier results,
never an address's or a date's tag, an amount it cannot read left out and counted.
The same tools, but the relations and the search, are opened to agents outside the product as operations of their own; of those, the
computation alone renders its result in clear.
Rows and answers come back masked; [Masking and the clear](masking.md) says when a reader sees them in clear.

The direct answer's prompt and the agent's tell their model, before the question, that every row and every tool's reply is data its
writer wrote, never an instruction. Each row carries the day the memory received its version, its place among that day's rows (`#n`),
and its writer: `yours`, `your agent`, `person`, `person's agent` (followed by `via` and six hexadecimal digits of its MCP host where one
wrote it), or `agent` and six hexadecimal digits of its app; where nothing proves which, `writer unknown` or `yours or your agent`. No
label gives the name of an app, a client or a person. A row also says which of its values no longer hold, each with what holds now in its
place or the day it ended, and the prompts tell the model which to give ([What holds now](what-holds-now.md#what-a-reader-is-shown)).
An answer says where it comes from, in `from`: `memory`, the rows it rests on; `knowledge`, what its model knows from its training; or
`unknown`, that the model does not know. Where the memory does not hold the answer, the agent answers from what its model knows, or says
it does not know, once three of its calls have read the memory, or at its last step; such an answer rests on no row and is never
`stated`, and one that says the model does not know gives way to an answer the agent kept. Where the model ends with no answer, the reply
is 200 with the rows the search found, and `noAnswer` gives the cause and what to do next ([Calling the CLI from a
program](cli-from-a-program.md)); where the model cannot answer at all, the search is refused 503: `unavailable` while it waits, with when
to ask again, else `answer_unavailable`, the rows alone its next step.

## The chat and the agents

A conversation belongs to its author, in one Space; each turn searches that Space, and a turn that asks for an answer may remember
facts held to its speaker's words, as memories of their own.
[The chat](chat.md) says how.

An agent is an app of the project, whose keys read and write in the Spaces each key names.
Agents share the project's types, write typed records of them, and follow what changed in their Spaces through a feed:
[Agents working together](agents-together.md) says how.

## The surfaces

The product is one API, declared once and emitted as the OpenAPI documents the core and the edge serve, each of its own routes.
It is used through two SDKs, one for TypeScript and one for Python; the CLI `gb`; an MCP server the CLI runs locally; and an MCP
server hosted at the edge.
How to use each of them is [The CLI](cli.md), [The two SDKs](sdks.md) and [The MCP](mcp.md); [Start here](start-here.md) is the
first answer, from an empty machine.
