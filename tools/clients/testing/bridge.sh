#!/bin/sh
# The proof of the CLI called from a program (docs/guide/cli-from-a-program.md): a program in a language with no SDK -- this one, POSIX sh
# -- runs the `gb` it finds on its PATH, one process a call, with the API key already issued for it, which the CLI reads from the keychain
# or a CI's variables and the program never sees. It reads what each run prints with sed, follows a job's stream to its closing piece, asks
# one operation again from a second run as a program retries, and holds every class of exit status to what the real server answered, each
# class by a run that must end in it. Every stdout it reads it holds to no secret's form: the bridge hands a program none. Run by
# tools/clients/bridge.test.ts in the clients' world, from the working folder whose manifest names the project, the app and the Space. Its
# settings, none of them a secret: BRIDGE_DIR, a folder of its own at 0700 (the stream's FIFO, each run's stderr, the files it writes);
# BRIDGE_OTHER_SPACE, a Space of the project the key does not hold; BRIDGE_REVOKED, the credentials file, as GB_CREDENTIALS names one, of a
# key revoked since it was issued. Its stdin carries the world's one answer: the line `down`, once the masker is down, which it asks for and
# waits on before the run that must end in 7. Its stdout: one line a check, `bridge: ok` last.

set -u

fail() {
    printf 'bridge: FAIL %s\n' "$*"
    exit 1
}

[ -n "${BRIDGE_DIR:-}" ] && [ -n "${BRIDGE_OTHER_SPACE:-}" ] && [ -n "${BRIDGE_REVOKED:-}" ] ||
    fail 'BRIDGE_DIR, BRIDGE_OTHER_SPACE and BRIDGE_REVOKED are its settings'

# The first string member NAME of a line of JSON, as a program with no parser reads one: the first `"NAME":"` turned into a
# marker no output of the CLI holds, and what follows the marker up to the string's end kept. The CLI writes each value on one
# line, a refusal's problem with its own members first (packages/sdk/src/errors.ts, toProblem).
field() {
    printf '%s\n' "$2" | sed -n "s/\"$1\":\"/<bridge-field>/; s/^.*<bridge-field>\([^\"]*\)\".*\$/\1/p"
}

# What a run printed held to no secret's form: a bearer, a key or an edge token (gbs_, gbk_, gbe_) never reaches a program.
secret_free() {
    if printf '%s\n' "$1" | grep -Eq 'gb[ske]_[A-Za-z0-9_-]{20,}'; then fail "a secret's form on the stdout of $2"; fi
}

# gb run once: its stdout in $out, its exit status in $status, its stderr in a file of the script's.
run() {
    out=$(gb "$@" 2>"$BRIDGE_DIR/stderr")
    status=$?
    secret_free "$out" "gb $*"
}

# The same, with GB_CREDENTIALS naming the file $1 for this run alone: the credential a CI hands the CLI, never an argument.
run_as() {
    credentials=$1
    shift
    out=$(GB_CREDENTIALS=$credentials && export GB_CREDENTIALS && gb "$@" 2>"$BRIDGE_DIR/stderr")
    status=$?
    secret_free "$out" "gb $*"
}

# A run that must have succeeded.
succeeded() {
    [ "$status" = 0 ] || fail "$1: exit $status: $out; its stderr: $(head -c 2000 "$BRIDGE_DIR/stderr")"
}

# A refusal held to its class: the exit status, the problem's code and action off its stdout, and a person's line on its stderr.
refused() {
    code=$(field code "$out")
    action=$(field action "$out")
    [ "$status" = "$1" ] && [ "$code" = "$2" ] && [ "$action" = "$3" ] ||
        fail "class $1 wanted $2 and $3; the run ended $status with $code and $action: $out"
    case $(sed -n '1p' "$BRIDGE_DIR/stderr") in
        "gb: $code: "*) ;;
        *) fail "class $1: the stderr does not open with the refusal's line for a person" ;;
    esac
    printf 'class %s %s: exit %s, action %s\n' "$1" "$code" "$status" "$action"
}

# The CLI, and what this program may call of it: its version, and each command it uses, from the CLI's own description.
command -v gb >/dev/null 2>&1 || fail 'no gb on the PATH'
run --version
succeeded 'gb --version'
version=$(field version "$out")
case $version in
    1.*) ;;
    *) fail "gb $version: this program was written for the commands of gb 1" ;;
esac
printf 'gb %s\n' "$version"
for command in 'memories ingest' 'jobs get'; do
    # Unquoted on purpose: `gb describe` takes the command's words, one word an argument.
    run describe $command
    succeeded "gb describe $command"
    [ "$(field command "$out")" = "gb $command" ] || fail "gb describe $command describes another command: $out"
done
printf 'described: gb memories ingest, gb jobs get\n'

# 0: an ingest, sealed by the CLI with the manifest's key; its job, by its id.
run memories ingest --content 'Met Ada Lovelace in London about the TEST engine.'
succeeded 'an ingest'
job=$(field jobId "$out")
case $job in
    job_*) ;;
    *) fail "the ingest answered no job: $out" ;;
esac
[ "$(field status "$out")" = Accepted ] || fail "the ingest was not accepted: $out"
printf 'class 0 ingest: exit 0, accepted\n'

# The stream: a line a state, each shown as it comes through a FIFO, the run's own status read once it ends; the last line the
# job's end. A stream that ends without that line is incomplete, whatever its status says. A state this program does not know, a later
# release's, is shown like the others, and last, an end it cannot name.
stream=$BRIDGE_DIR/stream
rm -f "$stream"
mkfifo "$stream" || fail 'no FIFO for the stream'
gb jobs get "$job" --wait --format ndjson >"$stream" 2>"$BRIDGE_DIR/stream.stderr" &
following=$!
lines=0
last=
while IFS= read -r line; do
    lines=$((lines + 1))
    secret_free "$line" "the stream of gb jobs get"
    case $last in
        succeeded | refused | failed | abandoned) fail "a line after the job's end: $line" ;;
    esac
    [ "$(field jobId "$line")" = "$job" ] || fail "a line of the stream names another job: $line"
    last=$(field state "$line")
    [ -n "$last" ] || fail "a line of the stream with no state: $line"
    printf 'stream: line %s %s\n' "$lines" "$last"
done <"$stream"
ended=0
wait "$following" || ended=$?
case $last in
    queued | running | '') fail "the stream ended without the job's end, its last state ${last:-none}: incomplete" ;;
esac
[ "$ended" = 0 ] || fail "the stream ended $ended"
case $last in
    succeeded | refused | failed | abandoned) printf 'stream: closed by %s at line %s\n' "$last" "$lines" ;;
    *) printf 'stream: closed at line %s by a state this program does not know\n' "$lines" ;;
esac

# 1: an outcome no class names -- a memory id another write's family holds: written once as a memory, then as a document's page.
memory=0b1d9e5c7a3f4e2d8c6b5a4938271605
run memories ingest --memory-id "$memory" --content 'TEST: the first write of a memory id.'
succeeded 'the first write of a memory id'
run memories ingest --memory-id "$memory" --provenance '{"sourceDoc":"pdf_0123456789abcdef","pageNumber":"1","docType":"pdf"}' \
    --content 'TEST: a page written under the memory id of a memory.'
refused 1 memory_id_taken use_new_memory_id

# 2: a flag the command does not take.
run memories ingest --content 'TEST: a flag of no command.' --colour blue
refused 2 usage fix_request

# 3: no credential -- a credentials file that names none --, and a key revoked since it was issued.
none=$BRIDGE_DIR/none.credentials
(umask 077 && printf '# TEST: a credentials file that names no credential\n' >"$none") || fail 'the empty credentials file'
run_as "$none" memories ingest --content 'TEST: no credential to send it with.'
refused 3 credential_missing reauthenticate
run_as "$BRIDGE_REVOKED" memories ingest --content 'TEST: a key revoked since.'
refused 3 unauthorized reauthenticate

# 4: the key on a Space it does not hold: the administrator's to grant.
run memories ingest --space "$BRIDGE_OTHER_SPACE" --content 'TEST: a Space the key does not hold.'
refused 4 not_a_member ask_admin

# 5: a job that does not exist.
run jobs get job_00000000000000000000000000000000
refused 5 job_not_found none

# 6: one operation's key for two different contents. First the same request asked again by a second run -- the key and the content
# the first run's, from which the CLI makes the same memory id -- which is the same operation, answered the first run's job: how a
# program retries across two runs.
operation=00000000-0000-4000-8000-0000000b1d9e
run memories ingest --idempotency-key "$operation" --content 'TEST: one operation, asked twice.'
succeeded 'an operation asked once'
first=$(field jobId "$out")
run memories ingest --idempotency-key "$operation" --content 'TEST: one operation, asked twice.'
succeeded 'the same operation asked again'
case $out in
    *'"repeated":true'*) [ "$(field jobId "$out")" = "$first" ] || fail "the same operation asked again answered another job: $out" ;;
    *) fail "the same operation asked again is not answered as repeated: $out" ;;
esac
printf 'class 0 repeated: exit 0, the job of the first run\n'
run memories ingest --idempotency-key "$operation" --content 'TEST: another content under the same key.'
refused 6 idempotency_key_reused use_new_idempotency_key

# 7: a retryable refusal left, the CLI told not to retry it: the world takes its masker down when asked.
printf 'bridge: waiting for the masker to go down\n'
IFS= read -r answer || fail 'the world never answered the wait'
[ "$answer" = down ] || fail "the world answered $answer"
run --no-retry memories ingest --content 'TEST: the masker is down.'
refused 7 masker_unavailable retry

printf 'bridge: ok\n'
