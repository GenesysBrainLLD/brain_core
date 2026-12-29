# The two SDKs

This page covers the TypeScript SDK and the Python SDK: installing each, the client and the credential it calls with, each operation's
call, what it returns and how it fails, what each takes of a later release, a reply in clear made readable, the pages of a list, a document
sent page by page, what neither does, and the operations of an account service. The two are twins: each holds the same 73 operations of the
core, the clients' table the surface's declaration emits, where [each operation's inputs and
answer](#what-each-operation-takes-and-answers) are found, and each holds to the clients' common vectors (`packages/sdk/vectors.json`);
neither calls the edge's operations, the sign-in's OAuth or the internal plane. An operation's inputs, its answer and its refusals are its
own ([What an operation promises](promises.md)); the SDK adds the sealing, the proofs, the retries and the checks below.

## Installing them

Each is a package, `genesysbrain`, among the files of [each release on GitHub](https://github.com/GenesysBrainLLD/brain_core/releases) from
1.0.2 on, and one command adds it to a program, with no clone. It is installed from its address there, or from the file fetched from that
address, and never by its name alone.

`RELEASE`, in the commands, is the release whose SDK the program takes, by its number alone, `1.0.2` for one. Each terminal is given it
first:

```sh
RELEASE=<the release>
```

It is the one the installation runs, or any other from 1.0.2 on; for an installation of 1.0.0 or 1.0.1, which have no packages, it is 1.0.2
or a later one. An earlier one than the installation's takes what the installation adds to an answer ([What a later release may
answer](#what-a-later-release-may-answer)), and a later one is refused only what came after the installation's: an operation, an input, or
a value or a longer text or list in one. The document an installation serves names its release, `info.version` at `/v1/openapi.json`, which
asks no credential, and `gb describe` prints it; 1.0.0's says `2026-10-25`.

**TypeScript**, on Node 24 or 26, in the program's folder, the one with its `package.json`, which `npm init -y` writes in a new one:

```sh
npm install "https://github.com/GenesysBrainLLD/brain_core/releases/download/v$RELEASE/genesysbrain-$RELEASE-typescript-sdk.tgz"
```

In a folder with no `package.json` and no `node_modules`, npm adds the package to the first folder above that has either; `npm init -y`
works with no internet too. The package is JavaScript with its types, for `import` and for `require`; it brings no other package, and
nothing of it runs as it is installed. A program in TypeScript wants TypeScript 5.8 or later, with `module` set to `nodenext` or
`moduleResolution` to `bundler`, and `@types/node` from 20.16.10 on, or from 22.7.1 on where it is a 22
(`npm install --save-dev @types/node`), since the SDK's types name some of Node's.

**Python**, on CPython 3.11 to 3.15, in the environment of the program:

```sh
pip install "https://github.com/GenesysBrainLLD/brain_core/releases/download/v$RELEASE/genesysbrain-$RELEASE-py3-none-any.whl"
```

In a project of uv's it is `uv add` before the same address. In a new folder inside another project uv too writes in the project outside: a
new one begins with `uv init --no-workspace`. A program imports `genesysbrain` and `genesysbrain_client`; the package depends on
`cryptography` alone, from 45.0.1 on: pip keeps the one of those versions that is there, and uv may take a later one, unless the project or
its lock holds it to one. From Python 3.13 on, Python refuses a private authority whose certificate says no key usage, and a server's
certificate that does not name its authority's key.

Where the environment has a `genesysbrain` from elsewhere, `pip uninstall genesysbrain` goes first: pip keeps the one that is there where
both have the same number, and from an address it does not say so. `pip freeze` prints the address that the one there came from, and none
for one installed by its name.

Each version of Node and of Python named here is kept to its own end of life; the oldest TypeScript, `@types/node` and `cryptography` may
rise in a minor release, whose notes say so. What is installed says its release itself:

```sh
node -p 'require("genesysbrain").RELEASE'
python -c 'import genesysbrain; print(genesysbrain.RELEASE)'
```

- **To go to a later release**, the same command with its number: the later package takes the place of the one that is there. npm and uv
  write the address in the program's own files, with the file's digest in their lock; of pip's, `pip freeze` prints both, on a line for the
  program's requirements.
- **With no internet**, the files are fetched by the first two lines where there is some, for Python on the same system and the same Python,
  and carried to the program's folder, where the others install them:

  ```sh
  curl -fLO "https://github.com/GenesysBrainLLD/brain_core/releases/download/v$RELEASE/genesysbrain-$RELEASE-typescript-sdk.tgz"
  pip download --dest sdk "https://github.com/GenesysBrainLLD/brain_core/releases/download/v$RELEASE/genesysbrain-$RELEASE-py3-none-any.whl"
  ```

  ```sh
  npm install --offline "./genesysbrain-$RELEASE-typescript-sdk.tgz"
  pip install --no-index --find-links sdk "sdk/genesysbrain-$RELEASE-py3-none-any.whl"
  ```
- **To check a file**: GitHub signs what each release holds, which nobody changes once it is out, and [its CLI](https://cli.github.com),
  signed in to GitHub (`gh auth login`), checks a file that was fetched against it:

  ```sh
  gh release verify-asset "v$RELEASE" "genesysbrain-$RELEASE-typescript-sdk.tgz" --repo GenesysBrainLLD/brain_core
  ```

  From 1.1.0 on, where and from which commit a package was made is signed too, by the run on GitHub that made it:

  ```sh
  gh attestation verify "genesysbrain-$RELEASE-typescript-sdk.tgz" --repo GenesysBrainLLD/brain_core
  ```
- **From a clone** of the repository, at a release's tag -- `git checkout v1.0.2` is release 1.0.2 --, each is used too, to the end of
  1.x. A TypeScript program imports `packages/sdk/src/index.ts` of the clone, whose packages are installed (`npm ci`), on
  Node 24, which runs it as it is. A Python one puts the clone's `packages/anchor/python` on its path (`sys.path`), in an environment made
  from that folder's lock:

  ```sh
  UV_PROJECT_ENVIRONMENT="$GB/sdk-python" "$GB/uv/uv" sync --frozen --python 3.11 --project "$GB/genesysbrain/packages/anchor/python"
  ```

  (`$GB` is the folder of [A local installation on a Mac](install-mac.md); on another machine, a clone and uv of yours.)

## The client

A client names the installation and the credential it calls with:
- **the endpoint**, the core's canonical origin, `https://host[:port]`, which every proof names;
- **the environment**, `prod`, `staging` or `dev`, and **the anchor**, the parsed JSON of the anchor file: before it seals a request the
  client verifies the masker's certificates with it, and refuses to seal where it has neither. It takes the anchor as it is made, once: a
  Mac installation's file changes at [each renewal of its certificates](install-mac.md#renewing-its-certificates), after which a program
  that was running is started again;
- **connect**, where the core is reached on this machine's loopback while the requests are signed for the endpoint -- a Mac installation's
  case --, `http://127.0.0.1:<port>`;
- **the credential**: an API key or a session, each with the client key it is bound to. A key comes from `gb --admin keys create --out
  <file>`, a session from `gb auth login --out <file>`: a file of lines `NAME=value`, at 0600 -- `GB_API_KEY` or `GB_SESSION`, and
  `GB_CLIENT_KEY`, the client key's PKCS#8 in base64. Neither SDK signs a person in: the provider's sign-in is the CLI's;
- **the anchor's state**, where it is kept: a client keeps the anchor's rollback state -- the highest floor each slot showed and every root
  seen revoked -- so that a certificate rolled back is refused, in its process's memory unless given a store, `anchorState` in TypeScript or
  `anchor_state` in Python, an object with `load` and `save`. With no store, a new process stands on the anchor's own floors alone; the CLI
  keeps it in its state folder, a file a profile. With a store, the client reads it before each verification and saves the merge of its
  state and the store's, so a store two processes share makes that merge in its save, atomically. The TypeScript client also takes
  `certificates`, a store of the masker's certificates the anchor admitted. A certificate's term is read at the machine's own clock: an
  answer's Date corrects only the clock the proofs are signed at. A Python store's `load` runs under its client's lock, so one whose
  `load` waits on a thread that asks the same client for the masker's certificates waits for ever; a save runs outside every lock of the
  client's. Clients of one process share their rereads of the masker's certificates, one each 60 seconds at the most, the interval read
  against the clock of the client that read last: clients given clocks of their own (`now`; the CLI's `GB_NOW`) may each fetch again where
  one clock fetches once.

The first three are what a CLI profile names, and the credential is apart. The examples below read the first three from the profile the
folder's manifest names, the CLI's default where it names none -- as the CLI does where neither `--profile` nor `GB_PROFILE` names one --;
and the key from such a file, which an administrator
makes in the folder of [Start here](start-here.md) -- an app, and its key writing and reading in the project's Space:

```sh
cd "$HOME/first"
gb --admin apps create agent-one --kind agent
mkdir -p -m 700 "$HOME/keys"
gb --admin keys create --app <appId> --spaces <spaceId> --operations ingest,search --out "$HOME/keys/agent-one.env"
```

## TypeScript

Each operation is a method of the client, named by its operationId, its inputs one object of their names in the declaration's spelling:
`client.search({ projectId, spaces, question, want })`. `client.call(operationId, input)` is the same call by name.

```ts
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { GenesysBrain, GenesysBrainError, importClientKeyPkcs8 } from 'genesysbrain';

// The installation, as the profile the folder's manifest names (else the CLI's default); and the key, as gb keys create --out wrote it.
const config = JSON.parse(readFileSync(join(process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config'), 'genesysbrain/config.json'), 'utf8'));
const manifest = JSON.parse(readFileSync('genesysbrain.json', 'utf8'));
const profile = config.profiles[manifest.profile ?? config.default];
const held = Object.fromEntries(readFileSync(process.env.GB_CREDENTIALS!, 'utf8').split('\n')
    .filter((line) => /^[A-Z_]+=/.test(line)).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));

const client = new GenesysBrain({
    endpoint: profile.endpoint,
    environment: profile.environment,
    anchor: JSON.parse(readFileSync(profile.anchor, 'utf8')),
    connect: profile.connect,
    credential: { kind: 'apiKey', bearer: held.GB_API_KEY!, clientKey: await importClientKeyPkcs8(held.GB_CLIENT_KEY!) },
});
const projectId = held.GB_PROJECT!;
const spaceId = process.argv[2]!;

const accepted = await client.ingestMemory({ projectId, spaceId, content: 'Ostrava Freight moved its depot to Harbour Road.' });
// Waited for while it is queued or running, to one of the states it ends in; in a state this program does not know, only while the answer
// asks for another read.
const ended = ['succeeded', 'refused', 'failed', 'abandoned'];
let asked = false;
const readJob = () => client.getJob({ projectId, jobId: accepted.jobId }, { answered: (_status, headers) => { asked = headers.has('retry-after'); } });
let job = await readJob();
while (job.state === 'queued' || job.state === 'running' || (asked && !ended.includes(job.state))) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    job = await readJob();
}
console.log('job', job.state, job.documentId, job.version);

const { data, answer } = await client.search({ projectId, spaces: [spaceId], question: 'Where is the depot of Ostrava Freight?', want: 'answer' });
if (answer && 'text' in answer) console.log('rows', data.length, 'answer', answer.stated, answer.text);

for await (const version of client.paginate('listTypes', { projectId })) console.log('type', version.name, version.version, version.origin);

try {
    await client.search({ projectId, spaces: ['space_000000000000000000000000'], question: 'Anything?' });
} catch (error) {
    if (!(error instanceof GenesysBrainError)) throw error;
    console.log('refused', error.status, error.code, error.action, error.retryable, error.nextStep);
}
```

Saved as `first.mts` in that folder, where the SDK is installed as above, it runs with the key's file and a Space of its write cone:

```sh
GB_CREDENTIALS="$HOME/keys/agent-one.env" node first.mts <spaceId>
```

## Python

The same methods in Python's spelling, `get_job` for getJob, each input a keyword of the same spelling, `project_id`, and
`client.call(operation_id, **inputs)` by name. Each answer is the declared JSON as dicts and lists.

```python
import json
import os
import sys
import time

from genesysbrain import Credential, GenesysBrain, GenesysBrainError, load_client_key_pkcs8

# The installation, as the profile the folder's manifest names (else the CLI's default); and the key, as gb keys create --out wrote it.
config_home = os.environ.get("XDG_CONFIG_HOME") or os.path.join(os.path.expanduser("~"), ".config")
with open(os.path.join(config_home, "genesysbrain", "config.json"), encoding="utf-8") as f:
    config = json.load(f)
with open("genesysbrain.json", encoding="utf-8") as f:
    manifest = json.load(f)
profile = config["profiles"][manifest.get("profile") or config["default"]]
with open(os.environ["GB_CREDENTIALS"], encoding="utf-8") as f:
    held = dict(line.split("=", 1) for line in f.read().splitlines() if line[:1].isupper() and "=" in line)
with open(profile["anchor"], encoding="utf-8") as f:
    anchor = json.load(f)

client = GenesysBrain(
    profile["endpoint"],
    environment=profile["environment"],
    anchor=anchor,
    connect=profile.get("connect"),
    credential=Credential("apiKey", held["GB_API_KEY"], load_client_key_pkcs8(held["GB_CLIENT_KEY"])),
)
project_id = held["GB_PROJECT"]
space_id = sys.argv[1]

accepted = client.ingest_memory(project_id=project_id, space_id=space_id, content="Ostrava Freight hired Lumo Vettel as its depot manager.")
# Waited for while it is queued or running, to one of the states it ends in; in a state this program does not know, only while the answer
# asks for another read.
ended = ("succeeded", "refused", "failed", "abandoned")
asked = []


def read_job():
    return client.get_job(project_id=project_id, job_id=accepted["jobId"], answered=lambda _status, headers: asked.append("retry-after" in headers))


job = read_job()
while job["state"] in ("queued", "running") or (asked[-1] and job["state"] not in ended):
    time.sleep(1)
    job = read_job()
print("job", job["state"], job["documentId"], job["version"])

found = client.search(project_id=project_id, spaces=[space_id], question="Who manages the depot?", want="answer")
print("rows", len(found["data"]), "answer", found["answer"].get("stated"), found["answer"].get("text"))

for version in client.paginate("listTypes", project_id=project_id):
    print("type", version["name"], version["version"], version["origin"])

try:
    client.search(project_id=project_id, spaces=["space_000000000000000000000000"], question="Anything?")
except GenesysBrainError as error:
    print("refused", error.status, error.code, error.action, error.retryable, error.next_step)
```

Saved as `first.py` in that folder, it runs on the environment the SDK is installed in. These lines make one there, with a `pip` of its own,
on the Python 3.11 that uv has or fetches. `$GB/uv/uv` is the uv of [A local installation on a Mac](install-mac.md); on another machine it
is a uv of yours, or the first line is `python3 -m venv .venv`, where that is Python 3.11 or later:

```sh
"$GB/uv/uv" run --no-project --python 3.11 python -m venv .venv
.venv/bin/pip install "https://github.com/GenesysBrainLLD/brain_core/releases/download/v$RELEASE/genesysbrain-$RELEASE-py3-none-any.whl"
GB_CREDENTIALS="$HOME/keys/agent-one.env" .venv/bin/python first.py <spaceId>
```

## What each operation takes and answers

Each package holds it by the operation's name: `OPERATIONS`, with each input -- its name in either language, whether it is required, what
it is -- and each answer's `schema`, under `responses`; and `SCHEMAS`, each schema those name. Where an answer comes encrypted, `schema` is
the envelope that the SDK opens, and what the call returns is `reply.plaintext` beside it, `SearchResult` for a search. A later release may
add to both: a program that reads them passes over what it does not know. TypeScript's types say it too, `Inputs['search']` and
`Outputs['search']`, and an editor shows them as a call is written. To read one, where the SDK is installed:

```sh
node -p 'JSON.stringify(require("genesysbrain").OPERATIONS.search, null, 2)'
python -c 'import genesysbrain, json; print(json.dumps(genesysbrain.OPERATIONS["search"], indent=2))'
```

## What a call does

- **Before the request**: the client refuses an input its operation does not take, one it requires that the call lacks, and a reply key,
  which it mints for each call itself; an input off its declared form -- a path's parameter, a header (an Idempotency-Key that is no
  lowercase UUIDv4 is `malformed_idempotency_key`), a sealed read's 1 to 50 Spaces, the members of a sealed payload (all of them, but in
  part for an ingest's, a search's and a turn's) and of a JSON body that names a Space, a closed list's `fields`, a key the client does not
  hold, a document's page beside an end user --, each refused `invalid_request` (a mark's `clear_refused`), with no status; and a body past
  its declared bound, `body_too_large`. The Python SDK also refuses a `float` where the declaration wants an integer, a whole one such as
  `540.0` among them, since `json` writes it with its point: `invalid_request`, naming the member by its place, never its value; pass an
  `int`. An ingest's `content` that copies no tag, with no `type` and no `records` beside it, is counted as the masker counts it, in UTF-16
  code units, a character outside the BMP counting two: past the masker's bound, 20,000, it is refused before it is sealed,
  `content_too_long` with no status, its detail naming its length and the bound. A text that copies a tag, and a typed write, are not
  counted here: the masker counts them once it has made them, and its refusal names neither number ([Limits](limits.md#writes)). A sealed
  operation's body is sealed for the masker, to its ingress key, once the anchor verified the certificates the core serves.
  Every request that takes a credential is signed with its client key; three take none -- the surface's description (`getSurface`), the
  masker's certificates (`getMaskerCertificates`), and the sign-in's exchange (`createSession`), which proves the new key its session is
  bound to.
- **Inputs as JSON**: each SDK sends an input only as JSON writes it as itself, and refuses any other value before any request,
  `invalid_request`, naming the member, never its value. The TypeScript SDK takes text, finite numbers, `true` and `false`, `null`, and
  arrays and plain objects of them; it refuses a `Date`, a `Map` or a `Set`, a typed array, an instance of a class, a `Secret`, an object
  holding a `toJSON`, a bigint, a number that is not finite, and a cycle. A date is written as its text. The Python SDK refuses a
  `datetime`, a `set`, `bytes`, a NaN or an infinity, a `Secret`, a cycle, and two keys that JSON writes as one name, such as `3` and `"3"`.
- **The speaker's zone**: both SDKs send it with each write and each turn, the machine's offset from UTC at the call, in whole minutes east
  of UTC, unless the caller gives one; the CLI and the local MCP send it through them, and `gb memories ingest` and `gb chat send` take
  another with `--zone`. The hosted MCP sends the zone its host gives, and none otherwise. A zone is an offset, never a zone's name: UTC+9
  is 540 and UTC-8 is -480, from -720 to 840; the SDKs refuse any other before any request, `invalid_request` naming `zone`, and a request
  that carries one is refused `400 zone_invalid`: nothing is written. So a statement said through an SDK, the CLI or the local MCP is dated
  in the machine's zone, not in UTC ([Limits](limits.md#search-answers-and-days)).
- **Where it sends**: neither SDK follows a redirect. A redirect comes back as the answer it is, and is refused (`unexpected_answer`, for a
  body that is no JSON object). The Python SDK takes no proxy from the environment (`HTTP_PROXY`, `HTTPS_PROXY`): its bytes go to the
  endpoint, or to `connect`, and nowhere else. Each client takes a transport of the program's own in place of its own: `fetch` in
  TypeScript, `transport` in Python.
- **What it mints**: where the operation requires an Idempotency-Key and the call gives none, the call mints one, the same for each of its
  tries; a write's memory id likewise; and a reply key for each call whose answer comes encrypted, its private half never leaving the
  call. So a second call is another write: a program that must send one write again, after a crash or a refused answer, gives its own
  Idempotency-Key and memory id and sends them again ([What an operation promises](promises.md)).
- **Sending again**: a read, a write under its Idempotency-Key, and a write its operation declares repeatable are sent again where the
  answer is `retryable` or none came, up to three times after the first unless the client's `retries` says otherwise, each after the
  answer's Retry-After -- 60 seconds at the most, a longer one ending the call -- or a wait from half a second to ten. Whatever `retries`
  says, and whatever the operation, a call is sent once more after a refusal of its clock -- `client_proof_stale`, or a sealed body's
  `envelope_expired` or `envelope_not_yet_valid` -- where the answer's Date is a second or more from the client's clock, the clock first
  set by it; and a sealed call once more after `ingress_key_rotated`, its certificates read again. A sealed call refused to be sealed again
  (`reseal`) is sealed and sent again within its `retries`. So `retries: 0`, or the CLI's `--no-retry`, turns off what `retries` counts,
  never the clock's or the certificates' one more send.
- **The answer** is held to what the operation's declared schema asks of one, whatever release wrote it ([What a later release may
  answer](#what-a-later-release-may-answer)): one that does not hold it is refused, `response_invalid`, and nothing of it is taken. An
  encrypted answer is opened with the call's reply key, and a reply the masker rendered in clear is held to its signature under the
  masker's reply-signing key. A member that carries a secret -- a new key's -- comes as a `Secret`, which prints `[redacted]`.
  A `Secret` gives up its value through `reveal()` alone, in both SDKs. In TypeScript, JSON, a string and a template print `[redacted]`,
  and Node's inspection prints `Secret [redacted]`; in Python, `repr` and `str` are redacted, and `json` and pickling refuse it. Once a
  value of 16 characters or more is wrapped, it is redacted from the client's refusals.
- **A refusal** is one class, `GenesysBrainError`: its `code`, `status`, `action`, `retryable`, `detail`, `requestId`, and `nextStep`
  (`request_id` and `next_step` in Python), the core's words, else its code's step, or its cause's, by the clients' tables. A refusal's
  body is read as the core's problem only where it is a JSON object holding what the declaration asks of a problem, with the answer's
  status in its `status`. The client's own refusals, before the request or of an answer it cannot take, carry a code of their own and no
  status: any other JSON object is `response_invalid`, not retryable, none of its members kept. A body that is no JSON object -- a front's
  HTML page, an empty body -- is read by its status alone, and these two refusals carry the answer's status: `unavailable`, retryable, for
  a 5xx, and `unexpected_answer` for any other status.
  `requestId` is read from an answer's `GB-Request-Id`, which no component of the product writes: it is none on every refusal, though some
  next steps ask to report it.
- **After an answer the client refuses, or none**, the core may have done what the call asked, and the refusal's next step says how to go
  on: a write's says so whichever of its tries it was, whatever the last one was refused with, and so it does where a try before the last
  met the core's `deadline_exceeded` or `unavailable`, which do not say whether the write was made: `unavailable` is what a turn of the chat
  asked in clear may meet once it is written ([A 503 to be sent again](promises.md#a-503-to-be-sent-again)). A read is asked again where
  the step says so; some say to report the refusal, or to take a client of the core's release. A write that takes an
  Idempotency-Key is sent again under the one it had, with the id it had, a memory's or a message's: it is then the same write ([A request
  sent twice](promises.md#a-request-sent-twice)). Where the call gave none, the client minted them, and no refusal carries them but a
  document's, in its stop: look first at what is there, since the same call made again is another write. No search finds a memory that still
  waits to be indexed, so one that is not found may be there all the same: look again later. Look first too where the write takes no key, as
  a deletion.

- **What a request says of its sender**: the SDK's name and its release, in the standard `User-Agent`, `genesysbrain-typescript/1.0.2` or
  `genesysbrain-python/1.0.2`; nothing of the system, the runtime or the person. It is outside every proof and signature, no answer turns
  on it, and the core keeps it on the request's own line, for whoever runs the installation; under a person's session, never beside an id
  that leads to that person ([the installation's guide](../../deploy/README.md), section 7). A transport of the program's own is handed it
  among the request's headers.

## What a later release may answer

A later release of 1.x may add to an answer: a member, a value to a list, a form to a union, a longer text or list, a greater number. An
SDK of 1.0.1 or later takes them all, and hands the program the answer as it came.

- **What it still holds an answer to** is what no 1.x release takes away: the type of each member, the members the schema requires, the form
  of each id, day and tag; and of a union, what every form of it requires. An answer that lacks one of these is refused,
  `response_invalid`. So of a union's forms -- a row an answer rests on (`restsOn`), for one -- a program that reads a member only some of
  them hold asks first whether it is there.
- **A refusal is read the same way.** A member more of one of its issues comes with the issue; a member more of the problem's own is left
  out of the error's `problem`; an action the SDK does not know is `none`, its code as the core sent it.
- **Give each choice on a value a default.** A program that branches on a job's `state`, a row's `writer`, a feed's `change` or a refusal's
  `action` meets, one day, a value it has no branch for: it says so and goes on, or stops there, by its own choice. TypeScript's types list
  the values of the SDK's own release, so a `switch` closed by `never` compiles, and still meets another value as it runs.
- **A client generated from the served document** (`GET /v1/openapi.json`) reads what the document says: exactly what its release answers,
  many of its objects closed (`additionalProperties: false`), its lists of values an `enum`. Where its generator makes readers that refuse
  the rest, tell the generator to ignore what they do not know -- members, values, forms --, or an addition to one of these stops the
  program.
- **An SDK of 1.0.0 may stop at an addition**: it takes a member more where the schema leaves its object open, and elsewhere, in most
  places, it refuses the whole answer, `response_invalid`, a write's among them, once the write is done. No 1.0.x release sends one. Before
  an installation goes to a release that does, 1.1.0 or later, bring each program's SDK, each person's CLI and each host's MCP server to
  1.0.1 or later: the core's lines say, for each key, the client and the release its requests named, or that they named none, as a client of
  1.0.0 names none ([the installation's guide](../../deploy/README.md), section 7).

## An account service

An installation may answer to an account service of its operator's: who belongs to an account, its projects, its plan, its usage. Such an
installation names the service's address in its description (`getSurface`, `x-gb-accounts`), and both SDKs call its operations as
`client.account`, by group and name; a base installation names none, and every call there is refused `account_service_none` with nothing
sent. The client takes the account token beside its credential, `accountToken` (`account_token` in Python): a person's access token issued
for the service's address (`client.account.address()`), a management key of the account, `gbm_...`, or a function that gives one, asked for
each request. In TypeScript, with the token in a file of the program's own, `account.token`:

```ts
const accountToken = () => readFileSync('account.token', 'utf8').trim();
const people = new GenesysBrain({ endpoint: profile.endpoint, accountToken });
const { items: accounts } = await people.account.accounts.list();
for (const { id: account } of accounts) {
    for await (const project of people.account.paginate('projects.list', { account })) console.log(project.name);
}
```

In Python the groups and names are in its spelling, and an input named as a keyword of the language ends with an underscore, `from_`:

```python
people = GenesysBrain(profile["endpoint"], account_token=account_token)
for account in people.account.accounts.list()["items"]:
    for project in people.account.paginate("projects.list", account=account["id"]):
        print(project["name"])
```

What differs from an operation of the core's:

- **Credentials**: the account token goes to the service alone, and a credential of the core's -- a key, a session -- never does: one given
  as the token is refused before any call, `credential_invalid`. The service's address is `https`, or `http` on the machine's own loopback;
  no redirect is followed.
- **The answer** is read for what the client uses, an object, a page's `items` and `next`, a secret, and not held to its schema: the service
  ships apart from the clients, and may add to what it says. The tables both SDKs hold (`ACCOUNT_OPERATIONS`) are of the document this
  repository pins, `packages/sdk/account-api.v1.json`.
- **What it says of its sender** is the same, the SDK's name and its release, or `gb`'s.
- **Sending again**: a read is sent again after no answer, a `429` or a `503`; a write after a `429` alone, since any other may have been done.
- **A refusal** is a `GenesysBrainError` with the service's own code; its `action` and `nextStep` are read from its status.

An account service may post its events to an address of the program's, each signed with the secret it gave for that address.
`verifyAccountWebhook(secret, header, body)` (`verify_account_webhook`) answers whether a message is the service's own: the request's
`gb-signature` header, and its body exactly as it arrived, checked before it is parsed. It calls nothing. The header is
`t=<unix seconds>,v1=<hex>`, an HMAC-SHA256 under the secret over the time, a dot and the body; while the secret is rotated it carries a
`v1` of each, and one that matches is enough. A time further than 300 seconds from the machine's clock is refused
(`toleranceSeconds`, `tolerance_seconds`), so that an old message sent again proves nothing.

## A reply in clear

A search, a chat's turn, a conversation's history, an administrator's list of identities, a page of a document, the records of a
type, a unit's history and a computation can be asked in clear: `consent: { mode: 'clear' }` (`consent={"mode": "clear"}` in Python). Each text stays masked, and its values come beside it,
`values`: each tag with its value, or with the reason it stays a tag ([Masking and the clear](masking.md#who-may-see-what-in-clear)).
A tool's `values` stand once for the whole reply, beside its rows. `toolEntity` and `toolRecordSearch` answer masked, even asked in clear.

- `shownText(text, values)` (`shown_text`) is what a person reads: each tag that has a value replaced by it, a tag that no result holds
  (`not_held`) followed by "(not available in this search)", and every other tag as it stands.
- `render(text, received)` (`render`) gives the values of a text of the program's own -- a value a tool answered masked, or a text
  it wrote -- from the results it already received in clear, with no request: each tag with the first value one of them carries, else the
  first reason one of them gives, else `not_held`.

[Agents working together](agents-together.md) shows both on a search and a records tool's value.

## Pages, documents, and what neither does

- **A list** that answers a page, `{ data, nextCursor }`, is walked by `paginate(operationId, input)`, every page, an item at a time; an
  operation whose answer is no page is refused there, `invalid_request` -- `listSpaces`, whose one answer holds every Space in `data`,
  among them ([What an operation promises](promises.md#bounds-and-the-pages-of-a-list)). A page of `listConversations` can be empty with
  another after it ([Finding a conversation again](chat.md#finding-a-conversation-again)): the walk goes on to the null `nextCursor`.
- **A document** of several pages is `ingestDocument` (`ingest_document`): its pages' texts, each a sealed write under its own memory id and
  Idempotency-Key. Given `whole: true` (`whole=True`), the pages given are one version of the document, and once every page of it has come,
  its first stage retires the writer's pages its list leaves out: a document sent whole is sent with all its pages, and an update of some
  pages alone is sent without `whole`. Without it, each page is sent alone, supersedes its own page alone, and becomes a version of its own,
  with its own brief ([The memory](memory.md)). Where a page stops it -- a refusal that lasts, or its attempts spent --, the refusal's
  `document` says where, and given back as `resume` the pages admitted are not sent again. A stop the SDKs hand back holds whole numbers;
  one written by hand with a page `2.0` is refused by the Python SDK as no whole number and taken by the TypeScript SDK as page 2.
  A page sent alone while a version of the document is open is refused, `409 version_open`, naming that version in `openVersion`. Given
  back as `closes` (`closes=` in Python), with the pages sent alone, the first page closes that version with the pages it holds, and is
  admitted. `closes` is given only with pages sent alone, never with `whole` or a `version`. A page that names another version than the
  open one is refused `409 version_open` again; one that names a version when none is open is admitted.
- **No operation streams its answer**: each answers once, and what takes longer is a job, followed by `getJob`, or a feed, polled by its
  cursor (`readChanges`), which a restore of the installation makes read again from the start ([What an operation
  promises](promises.md#after-a-restore)).

A document of three pages sent whole, then its second page changed and sent alone: the second call names the document by the `sourceDoc`
the first answered, and the page by its `number`, and the document keeps its other two pages. With the client, `projectId` and `spaceId`
of [TypeScript](#typescript):

```ts
const sent = await client.ingestDocument({
    projectId, spaceId, whole: true,
    pages: ['Ostrava Freight leases its depot on Harbour Road.', 'The lease runs five years.', 'The rent is reviewed each spring.'],
});
console.log('version', sent.version?.id, sent.version?.pages, 'jobs', sent.pages.map((page) => page.jobId));

const changed = await client.ingestDocument({
    projectId, spaceId, sourceDoc: sent.sourceDoc, pages: [{ content: 'The lease runs seven years.', number: 2 }],
});
console.log('page', changed.pages[0]?.number, 'job', changed.pages[0]?.jobId);
```

And with those of [Python](#python), the page given its number as a `DocumentPage` of `genesysbrain_client`, which the same package holds:

```python
from genesysbrain_client import DocumentPage

sent = client.ingest_document(
    project_id=project_id, space_id=space_id, whole=True,
    pages=["Ostrava Freight leases its depot on Harbour Road.", "The lease runs five years.", "The rent is reviewed each spring."],
)
print("version", sent.version.id, sent.version.pages, "jobs", [page.job_id for page in sent.pages])

changed = client.ingest_document(
    project_id=project_id, space_id=space_id, source_doc=sent.source_doc, pages=[DocumentPage("The lease runs seven years.", number=2)],
)
print("page", changed.pages[0].number, "job", changed.pages[0].job_id)
```
