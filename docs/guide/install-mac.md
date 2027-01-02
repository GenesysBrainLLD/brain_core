# A local installation on a Mac

This page covers installing GenesysBrain on one Mac, without containers: the 90 days its certificates last; what the Mac needs; what to
install and how -- Node, a Postgres with what the schema needs, the masker's two Python runtimes and their models' weights; how the
installation is configured, given a model provider's key, started, stopped, given new certificates, upgraded and removed; and what such an
installation does not do that a server does. The installation for organisations and commercial customers, on a Linux host with an NVIDIA
GPU, is [`deploy/README.md`](../../deploy/README.md). What the licence allows an installation of this kind is said by
[`LICENSE.md`](../../LICENSE.md), in its sections [Personal Use](../../LICENSE.md#personal-use) and
[Evaluation](../../LICENSE.md#evaluation) among the others.

## What it is

A local installation runs the product's processes on the Mac itself, started by the repository's `./tools/up`: the core's API and its
worker, the masker with its edge, and the masker's two model runtimes -- the NER, which reads names and personal values, and the identity
judge, which says whether two names are one -- on a Postgres server of the Mac's own. It runs in the foreground of a terminal and keeps
what it holds in a folder and in a database of that folder's own, which the next start finds.

## Its certificates last 90 days

An installation's first start makes the masker's keys in its folder, TEST material, and certifies them for 90 days from that moment, under a
TEST root whose private key is not kept (`services/masker/src/custody/testing/provision.ts`). The masker checks its certificates every 60
seconds: at its first check once the 90 days have ended it stops, and `./tools/up` stops every process of the installation with it. No start
succeeds after, until the same keys are certified again. Nothing is lost by it: the documents, and all that is built of them, stay in the
database, and the keys that open what it holds stay in the folder's `material`.

**One command certifies those keys again, for 90 days from the day you run it**, before their end or after it, as many times as you like:
[Renewing its certificates](#renewing-its-certificates), in section 8. Each start says the day they end and the command. From two weeks
before, it warns of it, at each start and, while the product is on, once a day in its terminal.

**An installation of 1.0.0 or 1.0.1** says no day, and has no such command. This prints when its certificates end, 90 days after its first
start or, where a later release has renewed them, after that:

```sh
. "$HOME/genesysbrain/env.sh"
node -p 'new Date(JSON.parse(Buffer.from(JSON.parse(fs.readFileSync(process.argv[1])).certificates[0].split(".")[0], "base64url")).exp * 1000).toUTCString()' \
  "$GB/up/material/masker/test-secrets.json"
```

From then on each start ends with `up: masker ended as it started: exit 1`, the masker's refusal, `masker_key_uncertified`, a few lines
above. [Upgrade it](#11-upgrading), before that day or after it, then renew its certificates. One that went back to those releases from a
later one has a block at the end of [Going back](#going-back).

Never remove the folder's `material`, nor give its database another folder's: those keys alone open what the database holds wrapped
(`services/masker/src/custody/gbwrap.ts`). A start that does not find one it needs refuses, naming it, and makes none in its place: put
`material` back from the latest copy of the folder, then make the core's ticket key anew, by the block [Going back](#going-back) has for it,
which costs whoever follows the feed one refusal. **On 1.0.0 and 1.0.1, a start that finds no `material` makes new keys and comes up**: they
open nothing of what was there, and what is written then opens under them alone. There, put `material` back before any start. A new folder
is a new installation, with new keys and a database of its own, and nothing of the old one's. What personal use and evaluation allow is
[`LICENSE.md`](../../LICENSE.md)'s.

## What the Mac needs

- **Apple silicon and macOS 14 or later.** The judge's runtime runs on mlx's Metal backend, whose lock holds mlx for macOS on arm64 alone
  (`services/masker/judge-runtime/uv.lock`), its wheels from macOS 14, as the NER's lock's torch's are
  (`services/masker/ner-runtime/uv.lock`). An Intel Mac has no mlx.
- **Memory**: the installation's processes held 5.7 to 6.1 GiB resident at rest, and 6.3 GiB at most through a minute of writes and a
  question -- the judge 2.7 GiB, the NER 1.8 to 1.9 GiB, the product's Node processes 0.9 to 1.5 GiB, Postgres 0.15 to 0.27 GiB --,
  measured on a Mac of 24 GiB, beside what the system holds. No Mac with less memory was tried.
- **Disk**: 6.0 GiB in the installation's folder -- the weights 4.0 GiB, the runtimes' environments 1.1 GiB, Node, the clone and its
  packages, Postgres and the downloads --, and 1.1 GiB of uv's cache and of the Python it fetches in the home folder; then what the
  database holds of your documents.
- **Xcode's command line tools**, for `git`, `make` and the C compiler the builds below use: `xcode-select -p` prints their folder where
  they are installed, and `xcode-select --install` installs them; `git`, `make` and `cc` stand in `/usr/bin` either way, asking for
  them. `curl`, `shasum` and `tar` are macOS's own, in `/usr/bin`: `command -v curl shasum tar` prints where each is, and a tool it leaves
  out is to be installed before anything below.
- **The network**, to download what follows, and to reach the model provider once the installation runs.
- **A judge that answers its longest pass well within the identity step's call.** A slice of the identity step starts no pass past 8
  seconds of the judge's time, and its call to the masker ends 19 seconds after it starts (`services/core/src/worker/identityRunner.ts`);
  a proposer's question may fill the judge runtime's bound of 24,000 units, and such a long question is asked first in the next slice. On a
  Mac where one such pass, with the masker's reading before it, outlasts the 19 seconds, that slice fails at every retry and keeps none of
  its rows, and the project's step publishes nothing.

## 1. The installation's folder

Everything below goes into one folder, which this page calls `$GB`. Another folder of yours works the same where its absolute path holds
no single quote, which section 6 writes it between, nor a `#`, which ends a value in the settings of section 7
(`services/core/src/process/names.ts`), and is short enough for the runtimes' sockets: `./tools/up` refuses a folder whose
`$GB/up/judge/s` passes 103 bytes (`tools/product/up.ts`). Every block of this page runs in the same terminal, one after the other, unless
it says otherwise; a line that fails, a download whose SHA-256 does not match above all, is where you stop, and nothing after it is run.

```sh
export GB="$HOME/genesysbrain"
mkdir -p "$GB/downloads"
```

## 2. Node 24

The repository runs its TypeScript on Node 24, which needs no build step. Node's own build for Apple silicon, held to its SHA-256:

```sh
cd "$GB/downloads"
curl -fsSLO https://nodejs.org/dist/v24.24.0/node-v24.24.0-darwin-arm64.tar.xz
echo "b44dda7ea8b483f634fc68905757ce3f75f20a52467d748a12dfc364eb605960  node-v24.24.0-darwin-arm64.tar.xz" | shasum -a 256 -c -
mkdir -p "$GB/node" && tar -xJf node-v24.24.0-darwin-arm64.tar.xz -C "$GB/node" --strip-components 1
export PATH="$GB/node/bin:$PATH"
node --version
```

The core's processes and the masker's read Unicode 17.0, and check the runtime as they load: a process ends at its start, before it
writes any line, with `UnicodeRuntimeRefused` on its standard error, where its Node reports a Unicode older than 17.0, or a later one
that reads a character of 17.0 otherwise (`packages/gbtag/src/unicode.ts`). Node 24.24.0 passes it; another Node may not.

## 3. The repository

A clone of the repository, from the address it is published at, checked out at the release to install, by its tag -- `v1.0.3` is release
1.0.3 --, and its packages from its lock:

```sh
cd "$GB"
git clone <the repository's address> genesysbrain
cd genesysbrain
git checkout <the release's tag>
npm ci --no-audit --no-fund
```

## 4. Postgres 17, with pgvector and pg_textsearch

The schema asks for Postgres 17 with pgvector, 0.8.0 or later, and pg_textsearch 1.7.0 or later, whose library the server preloads
(`services/core/db/ddl.sql`). This page builds all three from their sources, each held to its SHA-256: Postgres from postgresql.org,
pgvector from its release's archive, and pg_textsearch by the repository's own script, which pins its archive (`tools/db/textsearch.sh`).

A server of yours instead serves as well, with those three and a superuser that signs in with a password: skip this section's two blocks,
and give section 6's `DATABASE_URL` that server's address instead, its `psql` on the `PATH`. The first start refuses an older pg_textsearch,
and checks neither pgvector's version nor who made the schema `extensions`: where the database holds pgvector there already, it is kept
whatever its version, and an `extensions` another role made is taken as it is, its owner able to drop pgvector and every vector column with
it. Give the installation a database that holds neither, or pgvector 0.8.0 or later in an `extensions` that pgvector's owner owns. The first
start creates that database from the server's default template, `template1`: the template must be UTF8 and hold pgvector and pg_textsearch
in no schema but `extensions`, or the first start stops at the schema with `ddl.sql`'s message, which names where each is and where it
belongs, and changes nothing. And an erasure's upkeep waits only for the transactions of the product's own database: a transaction of
another database on that server, open from before the erasure, can keep the old vector of a passage the erasure rewrote, and its entry in
the Space's index, until a later vacuum. Give the product a server of its own, or keep the other databases' transactions short.

A server of yours that runs in a container has 64 MB of shared memory unless it is given more, which searches among the words just written
in many Spaces can use up: the server then refuses a search, or ends every connection and starts again. Give it 512 MiB, as `shm_size`
does in `tools/db/compose.yml`, and `pg_textsearch.memory_limit=32MB` among its settings.

```sh
cd "$GB/downloads"
curl -fsSLO https://ftp.postgresql.org/pub/source/v17.12/postgresql-17.12.tar.bz2
echo "9cf136a703d8ee2f83465c43be4e9e8e7930c82b0bfba13be7e2537be769ac55  postgresql-17.12.tar.bz2" | shasum -a 256 -c -
tar -xjf postgresql-17.12.tar.bz2 && cd postgresql-17.12
./configure --prefix="$GB/postgres" --without-icu --without-readline > "$GB/downloads/postgres-configure.log"
make -j "$(sysctl -n hw.ncpu)" > "$GB/downloads/postgres-make.log" && make install > "$GB/downloads/postgres-install.log"
cd "$GB/downloads"
curl -fsSL -o pgvector-0.8.7.tar.gz https://github.com/pgvector/pgvector/archive/refs/tags/v0.8.7.tar.gz
echo "cac0b10c360f05b2d521200105ba3697e773d4cd3731f5a915a7e37ebe0bea85  pgvector-0.8.7.tar.gz" | shasum -a 256 -c -
rm -rf pgvector-0.8.7 && tar -xzf pgvector-0.8.7.tar.gz && cd pgvector-0.8.7
make PG_CONFIG="$GB/postgres/bin/pg_config" > "$GB/downloads/pgvector-make.log" && make install PG_CONFIG="$GB/postgres/bin/pg_config"
cd "$GB/genesysbrain" && sh tools/db/textsearch.sh prefix "$GB/postgres/bin/pg_config"
```

Then the server's data, its superuser `postgres` signing in with a password of its own, the settings the product's database is run with
(`deploy/kubernetes/database.yaml`), but for the one that a container's shared memory asks, and the library preloaded, listening on this
Mac's loopback alone, on a port of its own -- 55432 here, any free one works the same:

```sh
(umask 077 && head -c 24 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n' > "$GB/postgres-password")
"$GB/postgres/bin/initdb" -D "$GB/postgres-data" -U postgres --pwfile="$GB/postgres-password" --auth=scram-sha-256 \
  --encoding=UTF8 --locale=en_US.UTF-8 > "$GB/downloads/initdb.log"
cat >> "$GB/postgres-data/postgresql.conf" <<'EOF'
listen_addresses = '127.0.0.1'
port = 55432
unix_socket_directories = ''
shared_preload_libraries = 'pg_textsearch'
max_connections = 200
max_locks_per_transaction = 256
EOF
"$GB/postgres/bin/pg_ctl" -D "$GB/postgres-data" -l "$GB/postgres.log" -w start
```

## 5. The masker's two runtimes

Each runtime is a Python 3.11 environment made from its lock by uv, and its model's weights, fetched at the revision its manifest pins and
each file checked against the size and the SHA-256 the manifest gives (`services/masker/ner-runtime/model.json`,
`services/masker/judge-runtime/model.json`): the NER's 1.2 GB, which runs on the CPU, and the judge's 3 GB, which runs on the Mac's GPU.
uv itself, held to its SHA-256, fetches a Python 3.11 where the Mac has none:

```sh
cd "$GB/downloads"
curl -fsSLO https://github.com/astral-sh/uv/releases/download/0.14.0/uv-aarch64-apple-darwin.tar.gz
echo "9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1  uv-aarch64-apple-darwin.tar.gz" | shasum -a 256 -c -
mkdir -p "$GB/uv" && tar -xzf uv-aarch64-apple-darwin.tar.gz -C "$GB/uv" --strip-components 1
cd "$GB/genesysbrain"
UV_PROJECT_ENVIRONMENT="$GB/ner/venv" "$GB/uv/uv" sync --frozen --python 3.11 --project services/masker/ner-runtime
UV_PROJECT_ENVIRONMENT="$GB/judge/venv" "$GB/uv/uv" sync --frozen --python 3.11 --project services/masker/judge-runtime
./tools/node tools/gold/weights.ts fetch "$GB/ner/weights"
./tools/node tools/gold/weights.ts fetch "$GB/judge/weights" services/masker/judge-runtime/model.json
```

## 6. The installation's environment

What the start and the CLI read, written once to a file that every new terminal reads with `. "$HOME/genesysbrain/env.sh"` (your folder's
`env.sh` where you chose another):

```sh
{ printf "export GB='%s'\n" "$GB"; cat <<'EOF'
export PATH="$GB/node/bin:$GB/postgres/bin:$GB/genesysbrain/apps/cli/bin:$PATH"
export DATABASE_URL="postgresql://postgres:$(cat "$GB/postgres-password")@127.0.0.1:55432/postgres"
export GB_NER_PYTHON="$GB/ner/venv/bin/python" GB_NER_WEIGHTS="$GB/ner/weights"
export GB_JUDGE_PYTHON="$GB/judge/venv/bin/python" GB_JUDGE_WEIGHTS="$GB/judge/weights"
EOF
} > "$GB/env.sh"
. "$GB/env.sh"
```

`DATABASE_URL` names the server and its superuser, whose password the start derives the core's own role's from; `GB_NER_*` and
`GB_JUDGE_*` name each runtime's interpreter and weights (`tools/product/up.ts`).

## 7. The model provider's key

The ingest's stages and the vectors are called from the core, the answers of a search and of a turn from the masker, each at OpenAI's API
or at a gateway compatible with it (`.env.example`, "The models"). The installation reads the key from a file of one line, the user's
alone, and the models from a settings file, also the user's alone: the start refuses either where it is a link or another user may read
it. Make the key's file private before the key goes in, `(umask 077 && touch "$GB/openai-key")`, then write the key alone in it, with an
editor or from the clipboard, never in a command the shell keeps in its history; then the settings, which name the models:

```sh
(umask 077 && cat > "$GB/settings.env" <<EOF
OPENAI_API_KEY_FILE=$GB/openai-key
GENESYSBRAIN_MODEL_EXTRACTION=gpt-6.1-terra
GENESYSBRAIN_MODEL_BRIEF=gpt-6.2-sol
GENESYSBRAIN_MODEL_SCHEMA=gpt-6.2-sol
GENESYSBRAIN_MODEL_ANSWER=gpt-6.2-sol
GENESYSBRAIN_MODEL_REASON=gpt-6.2-sol
GENESYSBRAIN_EMBEDDING_MODEL=text-embedding-3-large
GENESYSBRAIN_EMBEDDING_DIMENSIONS=1536
EOF
)
```

A gateway compatible with OpenAI's API takes `OPENAI_BASE_URL=` its address beside them. The start reads this file into its environment
without replacing a variable the terminal already holds (`services/core/src/process/names.ts`): a model's, a gateway's or an identity
provider's setting exported in that terminal is the one it runs on. Start it from a terminal that has read `env.sh` alone, where `env | grep
-E '^(GENESYSBRAIN_|OPENAI_)'` prints nothing. Where neither the file nor the environment gives any of the models' settings a value, the
key's file and `OPENAI_BASE_URL` among them, the start runs a double of the models instead, which reaches no provider
(`tools/product/testing/modelAnswers.ts`): it shows the steps of a write, a search and a turn of the chat, not what a model makes of your
documents. Its answers begin `TEST A double answers, not a model`, and give the passage nearest to the question in words; of each section of
a document it writes the same invented event, followed by the section's own words, and a record for each person named there. Where some of
those settings have a value and the others not, the API refuses to start, naming the setting it lacks -- or the masker, once the runtimes
have loaded, for the answer's and the reasoning's models. A folder whose documents a double embedded is not one to name your models in:
start your models in a folder of their own.

Each attempt of a model call has its own budget where the call gives none: `GENESYSBRAIN_MODEL_TIMEOUT_MS`, 60,000 unless set, and
`GENESYSBRAIN_EMBEDDING_TIMEOUT_MS`, 30,000 unless set, each a whole number of milliseconds from 1,000 to 2,147,483,647; the call for a
document's brief or for the types of its records takes instead what is left of its job's 10 minutes, where that is longer, and one for its
records, all made in the first eight and a half of them, two thirds of what is left of those. Every call to the provider, from the core or
the masker, makes at most `GENESYSBRAIN_MODEL_ATTEMPTS` attempts, 2 unless set, from 1 to 5. An empty or absent setting takes its default; a
value that is not a whole number, or is past its bounds, refuses the start and names the setting (`not_a_whole_number`, `out_of_range`). A
call is tried again only after a timeout, a dropped connection, an answer it cannot read, or a `408`, a `429` or a `5xx`, once the answer's
`retry-after` or a backoff under 2 seconds has passed; a `retry-after` past 30 seconds ends the call. A `401`, a `403` or a redirect is a
fault of the configuration, a `402` or a spent quota puts the work off, and another `4xx` is a refusal: none of them is tried again. Where
the provider is away -- or your Mac off the network --, a document's brief and records wait for it as for a quota, and go on by themselves;
a write sent meanwhile fails at its first stage, and is sent again ([Limits](limits.md#writes)). Node's fetch ends any call whose answer has
not begun within 300 seconds, whatever its budget, and the call goes again as its next attempt: a provider or a gateway slower than that to
begin an answer may be paid for answers the product never reads. A document's records, the longest answers, are asked for 25 at a time at
the most, which takes one to two minutes at 90 tokens a second; such a call cut all the same is not sent again: its text is, in smaller
parts, down to one line or one sentence.

Each process that calls a model -- the core's two and the masker -- sends the provider's prompt-cache fields unless
`GENESYSBRAIN_MODEL_CACHE_BREAKPOINTS` is `off`: a prompt in parts with breakpoints, the cache's explicit mode, and an opaque key for each
project. A refusal whose `param` names one of those fields the call carried sends the same text once more as one string, and from then
on that process sends that model none of the fields; any other refusal fails the call, every time. So a gateway that refuses a message's
parts whole, or refuses with no `param`, needs the setting `off`.

**Where the provider refuses the key**, what the key may do, your account or the address, the start goes on, and the refusal comes at the
first call. A search, a turn of the chat and an agent's `record_search` are answered `503 model_provider_refused`, whose next step is to
stop and tell whoever runs the installation -- here, you --, and `gb` exits with 4. A write is accepted and its job fails, its
`outcome.failure` `ModelCallMisconfigured` or `ModelCallStopped`, its `outcome.code` the provider's own, where it gave one. Why is on the
start's terminal, never in a search's answer: on the line that begins with `api` and says `http_answered`, or, of a write's job, with
`worker` and says `job_attempt_ended`, in `outcome.provider`, the provider's `status` -- a 401 is about the key; a 403 about what the key
may do, the account, or the region the call leaves from; a 3xx about the address -- and its `code`, such as `invalid_api_key`, `unlisted`
where it is one the product does not know, missing where the provider gave none the line can hold. Where the provider refuses the answers'
model alone, only what asks for an answer is refused, `503 answer_unavailable`, and the rows alone (`--want rows`) are still given; the
command below then names that model, and why. Put it right: the key in `$GB/openai-key`, the address, `OPENAI_BASE_URL`, in
`$GB/settings.env`. The product reads both as it starts, so stop it with Ctrl-C, wait for its command to end, and give the start's line
again ([Starting and stopping](#8-starting-and-stopping)). Before that, this says whether the provider answers, model by model, by a paid
call of each kind on an invented text; one that has to be tried again may be paid for again:

```sh
. "$HOME/genesysbrain/env.sh"
cd "$GB/genesysbrain" && ./tools/models first-call --settings "$GB/settings.env"
```

A write whose job failed so is sent again after it, under a new Idempotency-Key: under the same one the failed job is given back. Every
cause those lines may hold is in [the installation's guide](../../deploy/README.md#7-what-the-processes-ask-of-the-deployment), "Why the
provider refused".

## 8. Starting and stopping

In a terminal of its own, which it holds:

```sh
. "$HOME/genesysbrain/env.sh"
cd "$GB/genesysbrain" && ./tools/up "$GB/up" --settings "$GB/settings.env"
```

Its first run makes the folder `$GB/up`, the TEST keys and certificates of the masker in it, and a database of the folder's own on the
server `DATABASE_URL` names, its schema made; a later run finds them. It says which database it is on, and whether the identity provider
and the models are yours or its doubles -- the identity provider is its double here, where no setting names yours --, then each process as
it comes up: the API, the two runtimes, which load their weights, the masker with its edge, the worker. Last, it prints the line of the
CLI's profile for this installation, the file that holds the subject and the password of the person who signs in, the edge's address, and
until when the masker's certificates hold, with the command that renews them.

Each process's lines go out on that terminal, behind its name. Every answer names its request, and `gb` prints the id of one that is
refused, `req_` and 24 digits: the line of that request holds those digits, behind `api` where the core answered and behind `masker` where
the edge did ([What the processes ask of the deployment](../../deploy/README.md#7-what-the-processes-ask-of-the-deployment)).

**Ctrl-C** in its terminal stops it all: the API and the worker first, then the masker, then the runtimes, each given its time to end, and
what is left 90 seconds after is killed (`tools/product/up.ts`); wait for the command to end before you stop the server. So does the
terminal's end, however it comes. A run killed outright can leave its processes: the next start refuses until they are gone, `a run of the
folder was killed, and processes it named are there still: …`, and says how to tell which are this folder's, as it does of a run that is
still on, `the folder is another run's, process …`. The same command starts it again, on the same folder and the same database.

A start that cannot go on ends with one last line, `up: …`, which says why and what to do: of a file of the folder it may not read, as after
a start under `sudo`, the file and the command that opens it; of a disk with no room, to make some. The folder is left as it was, and the
same command starts it once that is done.

The server itself stops with `pg_ctl -D "$GB/postgres-data" stop`, and starts again with `pg_ctl -D "$GB/postgres-data" -l
"$GB/postgres.log" -w start` before the next start of the product.

### Renewing its certificates

Each start prints until when the masker's certificates hold, `up: the masker's certificates hold until …`. From two weeks before, it prints
a warning instead, `up: WARNING: the masker's certificates end on …`, and a product that is on prints it again once a day. Within a minute
of that moment the masker stops, what it is answering given its time, and the rest of the product after it, as by Ctrl-C; a request that had
still to ask the masker is refused. The last line is `up: masker ended: …`, and each start after is refused, `up: the masker's certificates
ended on …`. Before that day or after it, with the product stopped (Ctrl-C) and the server running, as for any start, this certifies the
masker's keys for 90 days from now, then starts the product:

```sh
. "$HOME/genesysbrain/env.sh"
cd "$GB/genesysbrain" && ./tools/renew-certificates "$GB/up" && ./tools/up "$GB/up" --settings "$GB/settings.env"
```

The keys stay the same, and so does all that the folder and its database hold. Three files of `$GB/up/material` change: the certificates, in
the masker's file and in the core's, and the anchor the clients verify them with, `masker/test-anchor.json`. Each is written beside the one
there, and none takes its place before all three are whole. Where the command is cut short, by a full disk or by the power, nothing is
lost: run it again.

After a renewal, once the product is on, by who reads the anchor:

- **`gb`, and the local MCP server**, one that a host keeps running too: nothing to do. They read the file again at each command, and at
  each call of a tool.
- **A copy of the anchor**, on this Mac or elsewhere: replace it first, with the file as it is now. A program that starts on the old one is
  refused, by the codes below: at once, or, where it keeps the certificates in a store, as the TypeScript client may, once those have ended.
- **A program of yours on one of the SDKs** that was running: then start it again, so that it reads the file and makes its client anew.
  Until then, a client that has not read the masker's certificates yet is refused at its first call that needs them: a sealed one,
  `anchor_root_unknown`, before it is sent; `listIdentities` in clear, which seals nothing, `reply_signing_key_unknown`. One that has read
  them goes on until they end; its replies in clear are then refused, `reply_signing_key_unknown`. A program that starts on the anchor as it
  is now goes on by itself, with the stores it keeps.

**Where a reply was refused, `reply_signing_key_unknown`, the core has done what the call asked**: a `sendMessage` so refused may have
written its turn, and asked anew would write it a second time. So read the anchor's file again, make the client anew, and look at what is
there, as the conversation's messages for a turn; then send again only the same request, under the Idempotency-Key and the message's id it
had, which answers its first outcome and writes nothing more. A call that gave neither had those its client minted, which the refusal holds
in `write` ([The two SDKs](sdks.md#what-a-call-does)): made again without them, it is another request.

## 9. Signing in

In another terminal, the CLI's profile by the line the start printed, then the sign-in, which opens the browser at the identity provider's
double: its subject is `person`, its password the one in `$GB/up/material/provider/person.json`.

```sh
. "$HOME/genesysbrain/env.sh"
<the gb profile add line the start printed>
gb auth login
```

The CLI keeps the session in the login keychain, or in a keychain of its own where `--keychain <file>` is added to the line the start
printed; and its profiles and its state in the folders [The CLI](cli.md#profiles) names. It gives each run of the keychain's tool 5 seconds,
or two where the local MCP server's list of tools reads a key, too few for a dialog that asks to unlock the keychain: unlock a locked
keychain before the command (`security unlock-keychain`, its file named for a keychain of its own). What a command past them answers, and
how a sign-in so refused recovers, [The CLI](cli.md#signing-in-and-the-administrators-session) says.

Where the settings name an identity provider of yours, the line the start prints holds `<the CLI's client at the provider>` for
`--client-id`: put the id of the CLI's client at your provider in its place before you run it. `gb profile add` refuses those words, and any
between `<` and `>`; any other text it takes, and with an id that is not the client's the sign-in fails at the provider. That client is a
public one, and takes the CLI's loopback redirect, `http://127.0.0.1:<port>/callback`, on any port: `gb auth login` and `gb --admin` each
open a port of 127.0.0.1 for one sign-in, in the system's browser, with PKCE (S256) and the scope `openid`, and the ID token must name its
issuer and its subject (`apps/cli/src/auth/authClient.ts`).

## 10. A first answer

A project and its Space, a document, and a question in a chat, each command printing the ids the next one takes ([Start
here](start-here.md) says each step whole):

```sh
mkdir -p "$HOME/hello" && cd "$HOME/hello"
gb --admin projects create hello
gb --admin spaces create notes --project <projectId>
gb init --project <projectId> --space <spaceId>
gb memories ingest --content 'Zorabel Nuvvik signed the lease of the Harbour Road depot for Ostrava Freight.' --wait
gb chat new
echo 'Who signed the lease of the Harbour Road depot?' | gb chat send --conversation-id <conversationId> --file - --want answer
```

The turn's reply holds the rows it read and the model's `answer`, masked; what a reply holds, and how its clear is asked, is [Start
here](start-here.md)'s, sections 5 and 6. On your models, with no call sent again, this document costs three calls of the chat models --
its brief, its schema step, its records -- and two requests of vectors where its schema step chooses a type and its records step writes
records, one where it writes none, and two calls and one request where the schema step chooses no type; and the question one of each where
the answer is direct. A request of vectors may carry several texts; a call sent again, a stage run again and an agent that reads further
cost more.

## 11. Upgrading

Stop the product (Ctrl-C). Before the clone changes release, keep a copy to go back to, made with the product and the server stopped, in a
folder named after the release it belongs to, by its tag: the folder `$GB/up` and the server's data, neither of any use without the other,
copied, and the Node and the Postgres they run on, moved there, so that the new release's go into folders of their own.

The block stops the server, where it runs, and goes on only once `pg_ctl status` ends 3: none runs on that data. Where the server does not
stop, `pg_ctl` says so, and nothing is copied nor moved: find what holds it, and run the block again. A fetch that fails, or a tag it does
not find, stops the block before `$B` is made. Where `git checkout` alone fails, as on a file you changed in the clone, all before it is
done: settle what git names, and run `git -C "$GB/genesysbrain" checkout <the new release's tag>` alone.

Where git names a file of its own, in `.git`, or files of the clone that you never changed, here or in a block below, a checkout was cut
short, as by the power, by a full disk or by a folder you may not write in, and the clone may hold files of both releases, even where git
went on to say where `HEAD` is. Put the cause right first, as by making room. With no other git at work there, this then takes git's locks
away and puts back the files of the release the clone is at; what differed, a change of yours too, git keeps in its stash. Then do what the
page says of that block:

```sh
. "$HOME/genesysbrain/env.sh"
find "$GB/genesysbrain/.git" -name '*.lock' -delete && git -C "$GB/genesysbrain" stash push --include-untracked
```

A file you had changed comes back from there by `git -C "$GB/genesysbrain" checkout 'stash@{0}' -- <file>`. Where the block fails too, as
where the power left git's own files torn, make the clone again, for it holds nothing of the installation: move it away, by `mv
"$GB/genesysbrain" "$GB/genesysbrain-torn"`, and run [section 3](#3-the-repository)'s block with the tag of the release it was at, as `git
-C "$GB/genesysbrain-torn" describe --tags` says it.

Run again, or run where an earlier upgrade from the same release left its folders, the block stops before it moves anything: `mkdir` says
that `$B` is there, `ls` names the folder that a way back set aside, or `pg_ctl` is not found. `ls "$GB" "$B"` then tells which it is:

- **No `node` in `$B`**: a copy cut short, as by a full disk, and all it was made of is still in use. Take it away, `rm -rf "$B"`, make
  room, and run the block again.
- **`node` in `$B`, and none in `$GB`**: this upgrade's own copy, and whole. Do not run the block again, nor give `$B` another name:
  `mv "$GB/postgres" "$B/"` where that one is still in `$GB`, then settle what git names and run
  `git -C "$GB/genesysbrain" checkout <the new release's tag>` alone.
- **`node` in both**: an earlier upgrade's copy. Give it another name, one that says when, `mv "$B" "$B-$(date +%Y%m%d%H%M%S)"`; and one to
  the folder set aside too, where there is one, `mv "$AFTER" "$AFTER-$(date +%Y%m%d%H%M%S)"`. Then run the block again.

```sh
. "$HOME/genesysbrain/env.sh"
B="$GB/before-$(git -C "$GB/genesysbrain" describe --tags --always --abbrev=12 --match 'v[0-9]*.[0-9]*.[0-9]*')"; NEW=<the new release's tag>
AFTER="$GB/after-${B##*/before-}"
pg_ctl -D "$GB/postgres-data" stop
pg_ctl -D "$GB/postgres-data" status > /dev/null; [ $? -eq 3 ] &&
  cd "$GB/genesysbrain" && git fetch --tags && git rev-parse --verify "$NEW^{commit}" && ! ls -d "$AFTER" 2> /dev/null &&
  mkdir "$B" && cp -Rp "$GB/up" "$GB/postgres-data" "$B/" && mv "$GB/node" "$GB/postgres" "$B/" &&
  WAS="$(git status --porcelain -uno)" && git checkout "$NEW" && [ "$(git status --porcelain -uno)" = "$WAS" ]
```

On a server of yours leave out the lines of this section that name `pg_ctl`, and have that server's `pg_dump` and `pg_restore` on the `PATH`
beside its `psql`. These three lines take the place of the one that begins with `mkdir`: the copy of the database is a file of `$B` that you
alone can read, read to its end as soon as it is made.

```sh
  DB="$(cat "$GB/up/database")" && [ -n "$DB" ] && mkdir "$B" && cp -Rp "$GB/up" "$B/" &&
  (umask 077 && pg_dump -Fc -d "${DATABASE_URL%/*}/$DB" -f "$B/database") &&
  pg_restore -f /dev/null "$B/database" && mv "$GB/node" "$B/" &&
```

The folder's file `database` names the database to copy. Where it cannot be read or is empty, the block stops before `$B` is made, and
nothing is copied, moved or checked out: without a name, `pg_dump` would copy the server's default database in its place. Put the name back
from the address in the file beside it, by this line, which prints it, and run the block again. Start nothing before: 1.0.0 and 1.0.1 come
up on a new and empty database where that file is not there.

```sh
(umask 077 && DB="$(cat "$GB/up/database-url")" && DB="${DB##*/}" && [ -n "$DB" ] && printf '%s\n' "$DB" > "$GB/up/database.making" &&
  mv -f "$GB/up/database.making" "$GB/up/database" && printf '%s\n' "$DB")
```

Where it prints none, since that file is lost or empty too, `psql "$DATABASE_URL" -c '\l'` lists the server's databases: the installation's
is named `genesysbrain_up_` and sixteen letters or digits, unless you gave it a name of its own. Write that name in `$GB/up/database`.

Once it has ended, this block is not run again for the same upgrade, unless you have gone back, as below: where a later step fails, run that
step's own block again. Run twice, it would name `$B` after the new release and move the new Postgres there, and `$B` would no longer say
which one came before, which a step below asks. In a new terminal, read `env.sh` and set `B` to the `$GB/before-` folder this block made.

Then two blocks of this page as the new release holds it, `docs/guide/install-mac.md` in the clone: [section 2](#2-node-24)'s, which puts the
Node it names in place, and [section 4](#4-postgres-17-with-pgvector-and-pg_textsearch)'s first, which builds the Postgres it names, with
pgvector and pg_textsearch, libraries in C, built again for it. The server's data stays where it is: a Postgres 17 opens what another 17
wrote. On a server of yours leave section 4's block out: note what `SHOW server_version` answers, then bring that server to the Postgres the
page names by its own means, both extensions built again for it, pg_textsearch at the version that `tools/db/textsearch.sh` names in the
clone, and start it again. On an older one the product's start stops, `the server runs pg_textsearch <its version>`, and changes nothing.
Then the server and the packages:

```sh
{ pg_ctl -D "$GB/postgres-data" status > /dev/null || pg_ctl -D "$GB/postgres-data" -l "$GB/postgres.log" -w start; } &&
  cd "$GB/genesysbrain" && npm ci --no-audit --no-fund
```

Where the server does not start, `$GB/postgres.log` says why, and the packages are not touched. Where `npm` stops, as without the network,
what it leaves of them is not whole. Either way the clone, the folder and the database stay as they are: put right what it said, and run
the block again, to its end, before any start.

And [section 5](#5-the-maskers-two-runtimes)'s block, again as the new release holds it: it puts in place the uv it names, and brings the
two runtimes to the new release's locks and weights, a file of the weights kept where it is still right.

Where the Postgres before was older than 17.12, as `"$B/postgres/bin/postgres" --version` says, or what you noted of a server of yours,
rebuild the database's GIN indexes, once, before the product starts: those releases could lose a row from such an index, or lead it to
another row, as they cleaned it, which nothing shows, and by these indexes the product finds, among other things, the rows that a person's
erasure rewrites. The start takes up an erasure not yet ended, and over an index that lacks a row the erasure can end with that row as it
was. 17.12's notes ask nothing else of a database that ran on 17.11 and whose indexes no one but the product has rebuilt: no dump and
restore, no other index; their warning on incremental backups is not for the copy above, which is whole. Where a server of yours ran on an
older one, read the notes of the releases between too.

```sh
DB="$(cat "$GB/up/database")" && [ -n "$DB" ] && psql "${DATABASE_URL%/*}/$DB" -v ON_ERROR_STOP=1 <<'EOF'
SELECT format('REINDEX INDEX %s', i.indexrelid::regclass) FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_am a ON a.oid = c.relam WHERE a.amname = 'gin' \gexec
EOF
```

It prints `REINDEX` for each index it has rebuilt. Where the folder's file `database` cannot be read or is empty, it prints none and rebuilds
none: put the name back by the line above that writes it from the address, and run the block again. Run it again, too, wherever it stopped:
an index it had not ended is as it was.

Then the start, as in [section 8](#8-starting-and-stopping):

```sh
cd "$GB/genesysbrain" && ./tools/up "$GB/up" --settings "$GB/settings.env"
```

It brings the folder's database to the new release's schema, its rows kept, where the new release's steps lead from the schema it holds
(`services/core/src/process/schema.ts`); where none does, it refuses before any write, `the database <name> holds a schema no step of this
tree leads from: give another folder`, and you go back, as below. Do not follow its last words: a new folder is a new installation, and the
documents stay in the old one's database.

From 1.0.2 or older, this first start also rebuilds every Space's index of words, by itself: it takes some six seconds longer for every
100,000 passages, and nothing answers meanwhile. Cut short, it is undone whole or done whole: start again either way. On a server of yours,
an index or a view of your own that uses pg_textsearch stops it, `cannot drop extension pg_textsearch because other objects depend on it`,
nothing changed: drop yours, start, and make it again once the product is up. And it waits for a transaction open elsewhere that has read the
product's tables, as in a `psql` of yours.

From any 1.0.x in which a person was erased, or a project or an end user deleted, the product then rebuilds, once and by itself, the indexes
that may still hold an identifier of theirs. No read and no write waits for it, and the making of a Space waits for the index under way: on
ten million rows it takes some half a minute an index, and, for as long as it lasts, one and a half times as much free disk as the largest of
them.

An upgrade leaves the masker's certificates as they are. Where they have ended, the start says so and nothing comes up: [renew
them](#renewing-its-certificates), and the same block starts the product. A renewal is no part of an upgrade otherwise: make it once this
one has ended, with a start that comes up.

### Going back

Going back puts the copy in the place of what the newer release left, and the clone at the release the copy names. It costs you, each time:

- **What was written after the copy**: the older release starts without it. What was deleted, erased or revoked after the copy is back: ask
  each again, from your own record of them. Whoever signed in after the copy signs in again.
- **A renewal made after the copy, or in the copy itself**: the masker's certificates, and their anchor, are those of the copy, for as long
  as they hold. Each copy of the anchor is replaced, then each program on an SDK that was running is started again, as after [a
  renewal](#renewing-its-certificates).
- **One refusal to whoever follows the feed**, `400 invalid_request`, its issue `invalid_cursor`: they read its changes again from the
  start, since the core's ticket key is made anew. Under the old key, a follower that had read past the copy would miss, in silence, what is
  written next. The new key refuses once the edge's tickets in flight too, which are asked again. What else it changes is the hosted MCP's,
  which a Mac has not ([the server's guide](../../deploy/README.md), section 4, "The ticket key").

What the newer release left is kept, in a folder named `$GB/after-` and the copy's tag and, on a server of yours, in a database named the
same way: from then on it alone holds what was written after the copy, and it goes last of all, when you say so.

A copy that was made long ago may hold certificates that have ended, or soon will, on which the older release does not start; and 1.0.0 and
1.0.1 have no command to renew them. So first, while the clone is still at the newer release, renew them in the copy itself, whose keys and
documents stay as they are:

```sh
. "$HOME/genesysbrain/env.sh"
cd "$GB/genesysbrain" && SAID="$(./tools/renew-certificates "$GB/before-<the release before>/up")" && printf '%s\n' "$SAID" | sed -n 1p
```

It prints until when they now hold, and leaves out the rest of what the command says: what it says of the anchor holds once you have gone
back, as above; and never start the product on a copy where it is, since it names the database in use. Where it prints no such day,
it says why, and the copy holds what it held: put that right, and run the block again before you go back.

Follow this page to its end as the newer release holds it, though the clone goes back: `git show <the newer release's
tag>:docs/guide/install-mac.md`. Stop the product, then run this block, which sets the names the next ones use, `B` being the folder the
upgrade's block made; each new terminal needs it again. `exchange <one> <other>` puts in use those of the four folders, `up`, the server's
data, Node and Postgres, that `<one>` holds, and moves what was in use into `<other>`. It moves nothing unless `pg_ctl status` says that no
server runs on that data, or the data is not there, as where a run was cut short; and run again it goes on from where it stopped. `clone_at
<tag>` puts the clone at a release; where git could not write a file, or the clone is there already and files of it differ, as a checkout
cut short leaves them, it names them and stops:

```sh
. "$HOME/genesysbrain/env.sh"
B="$GB/before-<the release before>"; TAG="${B##*/before-}"; AFTER="$GB/after-$TAG"
exchange() {
  [ ! -e "$GB/postgres-data" ] || { "$B/postgres/bin/pg_ctl" -D "$GB/postgres-data" status; [ $? -eq 3 ]; } || return 1
  for one in up postgres-data node postgres; do
    if [ -e "$1/$one" ]; then
      { [ ! -e "$GB/$one" ] || mv "$GB/$one" "$2/"; } && mv "$1/$one" "$GB/" || return
    fi
  done
}
clone_at() (
  cd "$GB/genesysbrain" && WAS="$(git status --porcelain -uno)" || exit
  { git diff-tree --quiet HEAD "$1" && [ -n "$WAS" ]; } ||
    { git checkout "$1" && [ "$(git status --porcelain -uno)" = "$WAS" ] && exit; }
  git status --porcelain -uno; exit 1
)
```

Then this block goes back, where the server is this page's own: on one of yours it does nothing, and the two blocks after it take its place.
It copies `$B`, which you keep for as long as `$AFTER` is there, before it touches anything in use; the exchange after it takes no room:

```sh
"$B/postgres/bin/pg_ctl" -D "$GB/postgres-data" stop
[ -d "$B/postgres-data" ] && mkdir "$AFTER" && cp -Rp "$B" "$AFTER/copy" &&
  exchange "$AFTER/copy" "$AFTER" && clone_at "$TAG" && rm -rf "$AFTER/copy"
```

On a server of yours, back to 1.0.2 or older, first bring its pg_textsearch to 1.5.1, the version those releases name, by its own means or by
the script of theirs, which `git -C "$GB/genesysbrain" show v1.0.2:tools/db/textsearch.sh` prints, and start it again: on the newer one
`pg_restore` stops, `permission denied to create "pg_catalog.bm25field"`. While the older one runs, nothing can write or search in the newer
release's database, set aside: it opens again under the newer one, which you put back before you go forward again.

Then run the names above without the line of `pg_ctl`, then this, in each new terminal too. `restore` gives the database in use another
name, `$DB-after-$TAG`, and puts the copy's in its place; run again after it was cut short, it names what it had put back `$DB-part-` and
the moment, and puts the copy back anew. It drops none. `PGOPTIONS` has the server make each index of the copy with one process, in at most
1 GB of memory of its own. Left to itself, it makes a large Space's with several, for which it needs nearly 64 MB of shared memory, all that
a Postgres in a container has unless told otherwise, and processes that it cannot start where those it may have are all taken. The last line
prints the name of the database, `$DB`. Where it prints none, nothing has changed, and `$B/up/database` cannot be read or is empty: put the
name back by the upgrade's line for it, `$B/up` in the place of `$GB/up`, and run this again before you go on:

```sh
restore() {
  [ -e "$AFTER/copy/database" ] || return 0
  psql "$DATABASE_URL" -X -v ON_ERROR_STOP=1 -v db="$DB" -v after="$DB-after-$TAG" -v part="$DB-part-$(date +%Y%m%d%H%M%S)" <<'EOF' &&
SELECT EXISTS (SELECT FROM pg_database WHERE datname = :'db') AS there,
  CASE WHEN EXISTS (SELECT FROM pg_database WHERE datname = :'after') THEN :'part' ELSE :'after' END AS aside \gset
\if :there
ALTER DATABASE :"db" RENAME TO :"aside";
\endif
EOF
    PGOPTIONS='-c max_parallel_maintenance_workers=0 -c maintenance_work_mem=1GB' \
      pg_restore --create --exit-on-error -d "$DATABASE_URL" "$AFTER/copy/database" &&
    psql "${DATABASE_URL%/*}/$DB" -X -v ON_ERROR_STOP=1 -c ANALYZE && rm "$AFTER/copy/database"
}
DB="$(cat "$B/up/database")" && [ -n "$DB" ] && printf '%s\n' "$DB"
```

Then this block goes back. Before it touches anything in use it reads the copy of the database to its end, and that it is of `$DB`, on the
line `dbname:` it prints:

```sh
mkdir "$AFTER" && [ "$(psql "$DATABASE_URL" -XAtc "SELECT count(*) FROM pg_database WHERE datname = '${DB:?}-after-$TAG'")" = 0 ] &&
  cp -Rp "$B" "$AFTER/copy" && pg_restore -f /dev/null "$AFTER/copy/database" &&
  pg_restore -l "$AFTER/copy/database" | grep -x ";  *dbname: $DB" &&
  exchange "$AFTER/copy" "$AFTER" && restore && clone_at "$TAG" && rm -rf "$AFTER/copy"
```

Wherever it stops, on either server, run `ls "$AFTER"`, and do what the line below that matches it says. This takes the folder away:
`rm -rf "$AFTER/copy" "$AFTER/.DS_Store" && rmdir "$AFTER"`. The copy goes with it, and what the Finder may have left there; it stops where
the folder holds anything else. Not to go back after all, start the server and the product as in section 8 where that line says that nothing
has changed; elsewhere, go forward again by the second way below.

- **No such folder, or nothing in it**: nothing has changed. Put right what the block said, take the folder away where there is one, and run
  the block again. On a server of yours, where it said nothing, an earlier way back left a database named `$DB-after-$TAG`: give it another
  name first, `psql "$DATABASE_URL" -c "ALTER DATABASE \"$DB-after-$TAG\" RENAME TO \"$DB-after-$TAG-$(date +%Y%m%d%H%M%S)\""`.
- **`copy` alone**: nothing has changed, and `copy` is a copy of `$B`, cut short perhaps, as by a full disk. Take the folder away in either
  case, then make room, or end what keeps the server running or `pg_ctl` from telling that none runs, and run the block again. On a server
  of yours, a copy that `pg_restore` cannot read, or that is of another database, as 1.0.1's upgrade made it where it could not read the
  name, leads nowhere: start the product as it is.
- **`copy` and more**: the copy was whole, and the exchange had begun. Of the four folders, those beside `copy` are the newer release's, and
  those still in it the older one's, yet to be put in use. Do not start the product. Put right what the block said, as of a file you changed
  in the clone, of what a checkout cut short left, by the block above for it, or, on a server of yours, of who is connected to the database,
  and run its last line again.
- **No `copy`**: the way back went to its end, and the folder holds all that the newer release left, and may be the only one that does. Do
  not run the block again: go on below.

The older release then needs what the newer one did: the server and the packages, by the upgrade's block for them, and section 5's block as
the clone now holds it. Last, before the product's start, the core's ticket key, which the start would keep as it finds it in the folder. It
is made only where the last line says `the ticket key is made`; run it again until it does:

```sh
. "$HOME/genesysbrain/env.sh"
(cd "$GB/up/material/core" && umask 077 && head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n' > ticket-key &&
  [ "$(wc -c < ticket-key)" -eq 43 ]) && echo 'the ticket key is made'
```

Then the start, as in section 8. Once the older release answers, and nobody wants any more what was written after the copy, `rm -rf
"$AFTER"`. On a server of yours drop `$DB-after-$TAG` then too, by section 12's line that drops one, and at any time what has `-part-` in
its name; `psql "$DATABASE_URL" -c '\l'` lists them. Until then they go on holding what you delete from the installation.

**Back on 1.0.0 or 1.0.1**, which say no day and have no command, the certificates end all the same. Before that day or after it, with the
product stopped, this renews them by the newer release's command, run from a clone of that release made for it, `$GB/renewing`, and then
taken away. The clone in use stays at the older release with its packages, and the database is not asked:

```sh
. "$HOME/genesysbrain/env.sh"
rm -rf "${GB:?}/renewing" && git clone --branch <the newer release's tag> "$GB/genesysbrain" "$GB/renewing" &&
  (cd "$GB/renewing" && npm ci --no-audit --no-fund && ./tools/renew-certificates "$GB/up") && rm -rf "$GB/renewing"
```

Wherever it stops, the installation starts as it did before or, where they were renewed by then, on the new certificates. Put right what the
block said, and run it again: it takes away first what an earlier run left of `$GB/renewing`, as `rm -rf "$GB/renewing"` does where you
leave it at that. Then the start, as in section 8.

### Forward again

There are two ways, and they lead to different data:

- **The upgrade made again**, on what is in use now: this section from its start, which has `$B` and `$AFTER` take other names. What was
  written on the newer release before you went back is not in it, and stays set aside.
- **What the newer release left, put back in use**, with its Node, its Postgres and its commit. It is also how to give up going back, from a
  stop of its block or from any step after it. What was written on the older release since is not in it, and goes into a folder named
  `$GB/since-` and the moment, one for each run of the block, yours to remove once nobody wants it. What was deleted, erased or revoked
  there since is back: ask each again. And whoever has followed the feed there since is refused once more.

The second way, with the product stopped and the names above read, has ended once there is no `$AFTER`. Where it stops before that, put
right what it said and run it again, to its end, before anything else: it goes on from where it stopped. On a server of yours this block
does nothing, and the one after it takes its place:

```sh
"$B/postgres/bin/pg_ctl" -D "$GB/postgres-data" stop
SINCE="$GB/since-$(date +%Y%m%d%H%M%S)"; [ -d "$AFTER" ] && [ -d "$B/postgres-data" ] && mkdir "$SINCE" &&
  exchange "$AFTER" "$SINCE" && clone_at <the newer release's tag> &&
  rm -rf "$AFTER/copy" "$AFTER/.DS_Store" && rmdir "$AFTER"
```

On a server of yours, it gives the database in use the folder's name after its own, `-since-` and the moment, to be dropped when the folder
goes; and to the one set aside its own name again:

```sh
SINCE="$GB/since-$(date +%Y%m%d%H%M%S)"; [ -d "$AFTER" ] && [ -n "${DB:?}" ] && mkdir "$SINCE" &&
  psql "$DATABASE_URL" -X1 -v ON_ERROR_STOP=1 -v db="$DB" -v after="$DB-after-$TAG" -v since="$DB-${SINCE##*/}" -f - <<'EOF' &&
SELECT EXISTS (SELECT FROM pg_database WHERE datname = :'db') AS there,
  EXISTS (SELECT FROM pg_database WHERE datname = :'after') AS aside \gset
\if :aside
\if :there
ALTER DATABASE :"db" RENAME TO :"since";
\endif
ALTER DATABASE :"after" RENAME TO :"db";
\endif
EOF
  exchange "$AFTER" "$SINCE" && clone_at <the newer release's tag> &&
  rm -rf "$AFTER/copy" "$AFTER/.DS_Store" && rmdir "$AFTER"
```

Then the server and the packages, by the upgrade's block for them, section 5's block as the clone now holds it, and the start. The ticket
key came back with `up`, and is not made anew; so did the newer release's certificates and their anchor, for which each copy of the anchor
is replaced, then each program on an SDK that was running started again. Where the upgrade had stopped before its own Node or Postgres was
in place, the older release's is in use still: move that folder into the `since-` one, and go on with the upgrade from the block that puts
it in place.

## 12. Removing it

Stop the product (Ctrl-C). On this page's own server, which only this installation uses, stop the server and remove the folder, which
holds the server's data and every folder of the product's:

```sh
. "$HOME/genesysbrain/env.sh"
pg_ctl -D "$GB/postgres-data" stop
rm -rf "$GB"
```

Where the server is one of yours instead, kept, take off it this installation's databases alone, by their names: the folder's file
`database` holds the one in use, and each start printed it, `the database <name> on <host>:<port>`; one that section 11 set aside has that
name, followed by `-after-`, `-since-` or `-part-`. Check each against the installation you mean -- the server and the port `DATABASE_URL`
names, and the server's list of its databases -- then drop it by the last line, run once for each, the name given once and quoted as an
identifier, psql stopping at the first error:

```sh
. "$HOME/genesysbrain/env.sh"
cat "$GB/up/database"
psql "$DATABASE_URL" -c '\l'
printf '%s\n' 'DROP DATABASE :"db";' | psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -v db='<the database to drop>'
```

The core's two roles, `svc_core` and `svc_core_owner`, are every installation's on that server, and stay while another database there
holds anything of theirs: the first line lists those databases, and the server refuses to drop a role one of them still holds, which stops
the second. Then the folder goes, `rm -rf "$GB"`, which holds none of the server's data here.

```sh
psql "$DATABASE_URL" -c "SELECT DISTINCT d.datname FROM pg_catalog.pg_shdepend s JOIN pg_catalog.pg_database d ON d.oid = s.dbid WHERE s.refobjid IN (SELECT oid FROM pg_catalog.pg_roles WHERE rolname IN ('svc_core', 'svc_core_owner'))"
printf '%s\n' 'DROP ROLE svc_core;' 'DROP ROLE svc_core_owner;' | psql "$DATABASE_URL" -v ON_ERROR_STOP=1
```

The CLI's configuration, `${XDG_CONFIG_HOME:-$HOME/.config}/genesysbrain`, holds every profile of the CLI's, this installation's among
them, and its state, `${XDG_STATE_HOME:-$HOME/.local/state}/genesysbrain`, what it keeps for each: where no other installation is used,
both go with `rm -rf`. The sessions and keys the CLI kept in the login keychain are its items of the service `genesysbrain`, which
Keychain Access lists; a keychain of its own, made with `--keychain`, and each file `--out` wrote stay where they are, yours to remove.
uv's cache and the Python it fetched stay in `~/.cache/uv` and `~/.local/share/uv`, which another use of uv on the Mac may share.

## What it does not do that a server does

- **Its keys are TEST keys, whose certificates you renew every 90 days.** The masker's keys and their certificates are TEST material, made
  by the folder's first run ([Its certificates last 90 days](#its-certificates-last-90-days)); a server's come from its owner's ceremony
  ([`deploy/README.md`](../../deploy/README.md), section 4).
- **One person signs in**, the identity provider's double's `person`, unless the settings name an identity provider of yours by the core's
  `GENESYSBRAIN_OIDC_*` settings (`.env.example`), whose people then sign in. Apps, their keys and their end users are made as on any
  installation. A person is the provider's `sub` claim, kept byte for byte as the account's key, whichever provider issued it: what is made
  under the double belongs to the subject `person`, a right it gives another subject is that subject's, and each stays with its subject
  when another provider is named. There a `sub` never used signs in as a new account that owns and belongs to nothing, and one used
  before -- `person`, or a subject `person` added to a project or a Space under the double, removed since or not -- signs in to its
  account, with all it holds and the rows it kept its own, which are its again once it is added back where they are
  ([Spaces](spaces-and-keys.md#spaces)), whoever it names now: give those subjects at your provider to no one but whoever is to keep
  them. A `sub` that holds a NUL or an unpaired surrogate, or passes 2,048 bytes, signs no one in (`subject_not_storable`). A sign-in
  the core refuses is answered `401 unauthorized`, and the answer says nothing more: the reason is on the core's `http_answered` line for
  the operation `createSession`, as `outcome.reason` -- `issuer_mismatch`, `audience_mismatch` or `expired`, say, each naming what of the
  token or of the provider failed --, which the start's terminal prints behind `api` ([`deploy/README.md`](../../deploy/README.md) says
  the provider's settings). `GENESYSBRAIN_OIDC_CLOCK_SKEW_SECONDS` is 0 unless set, so keep the Mac's clock and the provider's in step: a
  clock behind the provider's refuses fresh tokens.
- **No TLS before the core, and no host name.** The core serves its public plane in plain HTTP on a port of the Mac's loopback; a client
  signs its requests for the origin `https://api.genesysbrain.localhost` and sends them to that port, which the profile's `--connect`
  names, and the SDKs' `connect` option. The channel between the core and the masker, and the masker's edge, take TLS with the folder's
  TEST certificates.
- **No hosted MCP.** An MCP host signs in at the core's origin over TLS, and the core fetches the host's client document from an address
  on the public internet alone (`services/core/src/oauth/addresses.ts`): neither is here. Agents use the local MCP, `gb mcp serve` ([The
  MCP](mcp.md)).
- **One process of each, in the foreground.** One API, one worker, the masker and its two runtimes, no pooler before the database; a
  process that ends ends them all, and nothing starts them again or at the Mac's start.
- **The NER on the CPU**, where a server runs it on its GPU: a page the masker cannot read within its call's time is refused
  (`content_too_long`, its issue `content_too_slow`, [Limits](limits.md)), which a slower processor meets on denser pages.
- **No copies, restore or watch.** A server's installation can copy its state off its machine encrypted, be restored from those copies
  to a point, and be watched, with alerts by mail, each turned on by its own settings ([`deploy/README.md`](../../deploy/README.md),
  sections 9 to 11); this page configures none of them, and an installation it makes has no copy but the ones you make.
