# Installing GenesysBrain

The product runs on Kubernetes, on one machine or on a managed cluster, with the same manifests: an installation names its own
settings, secrets and images in a kustomization of its own beside this folder's base, and nothing in this repository names a host,
a provider or an installation of anyone's. This guide is the whole install: the host, the images, the secrets and settings, the
first start, an upgrade and the schema's evolution, what the processes ask of the machine around them, and the rehearsal that runs a
customer's whole journey on an installation (section 8).

What runs, in the namespace `genesysbrain`:

| Part | What it is | Image |
|---|---|---|
| `database` | Postgres 17 with pgvector and pg_textsearch, one replica on a volume | `tools/db/postgres.Dockerfile` |
| `pooler` | PgBouncer in session mode between the core and the database (`kubernetes/pooler.ini`) | `images/pooler` |
| `core-api` | The API: its public plane behind the front, its internal one on mTLS for the masker | `images/core` |
| `core-worker` | The worker: the ingest's stages, identities, deletions, erasures, upkeep | `images/core` |
| `masker` | The masker, one a deployment, with its NER and its judge beside it on the GPU | `images/masker`, `images/ner`, `images/judge` |
| `front` | The one open port, 443: the core's TLS ended, the hosted MCP's passed through | HAProxy 3.4, pinned by digest |

The schema's step runs before each of the core's processes, in its pod's start: it makes the schema at the first start and evolves it
at the next (services/core/src/process/schema.ts). The core's processes and the masker of one commit are released together.

## 1. What the installation needs

**A Linux host for the GPU, x86-64.** The masker's two models run on an NVIDIA GPU, which is required: its compute capability 7.5 or
later (CUDA 13's least), NVIDIA's driver for CUDA 13, 580 or later, and at least 20 GB of its memory. NVIDIA's driver comes under
NVIDIA's own license, which limits some GPUs and uses (its standard terms keep GeForce and Titan cards out of data centres): check
it for your GPU and your host before you choose them. Measured on a 24 GB card, the NER and the judge hold 5.4 GB loaded and idle, and
16.5 GB at their peak, judging a whole corpus's identities with the NER beside: 20 GB is the least size of a card above that peak, and no
card of 20 GB is measured. The host: 8 cores and 32 GB of memory, a first size for the database, the core's two processes, the masker and
its runtimes' processes, not one a measure at saturation gives.
Its disk: two volumes, each a claim on the cluster's default StorageClass -- the database's, 100 GiB (107.4 GB) as the base asks, and
the judge's compiled kernels, 2 GiB (2.1 GB) --, 109.5 GB in all, beside some 40 GB of images and the node's own: on a single host with
k3s both are folders of the node's disk (`/var/lib/rancher/k3s/storage`). The database's size is the installation's to set before its
first start, by a patch of its claim's template in its kustomization: a claim made is grown only where its StorageClass allows it, and
k3s's local-path does not. The base's manifests set no CPU or memory request or limit on the database, the pooler, the core's two
processes, the masker, its runtimes or the front: an installation sets them from its own load, by a patch in its kustomization. The
base asks only the masker's two shares of `nvidia.com/gpu` and its two volumes; the watch's containers carry small requests and memory
limits of their own (section 11).

**The GPU's time, shared.** The NER and the judge share the masker's GPU. The identity step takes the judge one pass at a time, and
yields to the questions before each pass and every 10 ms of its other work (`services/masker/src/identity/pace.ts`). Still, a judge's
pass in flight holds the GPU while a question's NER waits, and a document's pages take the NER's turns between a question's, one request
at a time (`services/masker/src/calls/turns.ts`): a question answers later while an identity step runs or documents are ingested. A slice
of the identity step spends 8 s of the judge's time at most (`IDENTITY_SLICE_MS`), and its call to the masker ends 19 s after it starts
(`IDENTITY_CALL_MS`). A proposer's question may fill the judge's bound, 24,000 UTF-16 code units (`PROPOSAL_QUESTION_UNITS`) with a reply
of 400 tokens, and such a question takes a slice of its own. So the GPU runs one such pass, the masker's own reading before it counted,
well within those 19 s: on a slower GPU that slice is refused at every retry and keeps none of its rows, and its project's identity step
publishes nothing.

**Kubernetes 1.33 or later**, for the masker's runtimes as the pod's sidecars, started before it and ended after it: a cluster of one
machine (section 2) or a managed one, with a LoadBalancer, a default StorageClass, NetworkPolicy enforced, and NVIDIA's device plugin
offering the GPU of the masker's node as **two shares of `nvidia.com/gpu`** at least (time-slicing), one for each runtime
(`cluster/nvidia-device-plugin.yaml` does so on a cluster with none).

**Every node's clock kept by NTP**, the masker's and those that run the core's processes. The masker refuses an envelope more than 5 s
from its own clock. It keeps the requests it released in its memory alone: so a masker that starts holds every envelope issued before
its start, or within 5 s after it, as released already, and releases none of them (`services/masker/src/calls/release.ts`,
`ReleaseLedger`). A masker started again on a clock behind the one before by more than those 5 s could release a request twice. A key,
a grant and their ends take the instant of the core's process that writes them (`services/core/src/repositories/delegation.ts`). A
process whose clock runs ahead makes a holder's next keys, at every process, no earlier than that instant, and refuses a key asked to end
before it, until the other clocks pass that instant. A rotation it writes leaves the old key valid at the other processes until the
rotation's own instant plus its overlap; and the adoption of a key it issued for a year is refused, 500, until the adopter's clock passes
the old key's creation.

**On a managed cluster**, what the base takes of the cluster, each checked before the first start, and what the installation sets where
it differs, by a patch in its kustomization:
- the cluster's DNS on pods labelled `k8s-app: kube-dns`, as k3s, kubeadm, EKS, GKE and AKS label them (`kubectl get pods -A -l
  k8s-app=kube-dns`): another label, a patch of the network policy `none-unnamed-out`;
- the cluster's domain, `cluster.local`, which the front's `CORE_PODS` and `EDGE_PODS` name (`front.env`): another, those two names
  written with it, as a kubelet's `clusterDomain` says it (`kubectl get --raw /api/v1/nodes/<node>/proxy/configz`);
- on the masker's node, NVIDIA's container runtime the default, as section 2 sets it: where the node names it as a RuntimeClass instead
  (`kubectl get runtimeclass`), a patch giving its `runtimeClassName` to the masker's pod and to the watch's, which reads the GPUs
  through it (section 11, `GENESYSBRAIN_WATCH_GPU`) and starts on no node without it: the same patch pins the watch to the masker's
  node, by a required node affinity or a `nodeSelector` on the GPU nodes' label (the base only prefers that node), or else the watch is
  given no runtime class and its `GENESYSBRAIN_WATCH_GPU` is `off`; a GPU node tainted `nvidia.com/gpu`, as GPU node pools are, the
  masker and the watch tolerate; another taint, a patch of their `tolerations`;
- a node's shutdown stopping the pods by their priority, the database and the pooler after the processes that use them (section 2's
  three turns): where the provider drains its nodes otherwise, its own order kept to that one, or the node's pods stopped by hand first;
- the LoadBalancer before the front holding an idle connection for 125 s at least, the front's own timeouts (`kubernetes/front.cfg`): a
  request that asks for an answer gets no byte back before its reply, which may come 90 s into it at the core and 115 s at the edge, and
  a LoadBalancer that cuts an idle connection sooner cuts those answers.

**An image builder** on a Linux x86-64 host with the network: buildah, Docker or Podman; the builds fetch the bases by digest, the core's
npm packages from the repository's lock (`package-lock.json`, its product's part), each held to its sha512, the Debian packages the pooler
and the database add, and those the database's base holds older, from Debian's archive as it held them at one instant
(`tools/db/debian.sources`), the runtimes' Python packages from their locks (PyTorch's and NVIDIA's CUDA libraries among them, under their
own licences, installed where the images are built and never published with the product) and the models' weights from Hugging Face at their
manifests' revisions, each file held to its sha256.

**Two host names**, the core's and the hosted MCP's, each with its DNS at the front's address, and a TLS certificate for each: the chain
file complete, leaf first, every intermediate after it, no certificate expired, and its key. The front serves the core's, the masker's
edge its own. The front tells the two apart by the name a client's TLS hello asks (SNI), read within 10 s: it ends the core's TLS itself,
TLS 1.2 or later with no session tickets, and passes the hosted MCP's through whole to the masker's edge, which ends it itself, TLS 1.2
or later, asking no client certificate; a hello that names neither name, or none, is refused (`kubernetes/front.cfg`). Both names take
HTTP/1.1 alone, which every client speaks: HTTP/2 would be one protocol more to attack on the open port, and nothing in the product needs
it. A client that offers both settles on HTTP/1.1; one that opens HTTP/2 without asking is answered an HTTP/1.1 error. **The core's host
name serves the core alone**: no other HTTPS on any port of it, Kubernetes's node ports unreachable from outside among them (section 2),
and no origin under its registrable domain serving what strangers write, since the OAuth flow's two cookies are the host's, not an
origin's (`__Host-gb_state`, `__Host-gb_consent`). A cookie names no port, so a server on any port of the core's host name reads them and
can set them (`services/core/src/oauth/stateCookie.ts`); and the consent cookie's `SameSite=Strict` keeps other sites off, while a page
under the same registrable domain is the same site to a browser (`services/core/src/http/oauthRoutes.ts`). Before the names go live,
the installation keeps the list of every name and DNS record under that registrable domain with what each points at -- a service none
of which serves what strangers write, nor another HTTPS on the core's host name --, and checks each name's public chain from outside, as
a client sees it: `openssl s_client -connect <name>:443 -servername <name> -verify_return_error </dev/null`, its verification `0 (ok)`.

**The people's OIDC issuer**, every address https, its certificate one Node trusts. What the core asks of it, by its settings
(`.env.example`, the identity provider's): its key set; token introspection (RFC 7662); a confidential client of the core's own, its
service account able to read a person's state and end her sessions (with Keycloak, the role `manage-users` of `realm-management`, which
does both, and the client scope `kc-admin-api` where the realm has it, below), its authorization code flow asking PKCE with S256 and sent
back to the core's callback, `<the core's origin>/oauth/callback`, and nowhere else, for the hosted MCP's sign-in; and a public client the
people sign in at, authorization code with PKCE, its tokens naming the core's client in their audience. With Keycloak, `tools/idp/apply.ts`
makes all of it as code (below). **An issuer in the cluster** is the installation's, as nothing of this base names one: its manifests in
its own folder, in a namespace of its own, on a host name of its own with its own TLS; the front given that name, its connections passed
through whole, by the installation's copy of `kubernetes/front.cfg` with one rule and one backend more, as the edge's, put in place of the
base's (`configMapGenerator` with `behavior: replace`) and compared with the base's at each upgrade; the core reaching it by the same name,
which the cluster's DNS answers with the front's Service; and network policies of the installation's letting the core's two processes reach
the front, and the front the issuer. Where its certificate is of an authority of the installation's own, the core's two processes are given
that authority by a `NODE_EXTRA_CA_CERTS` in their `env`, as section 11 gives it to the watch.

**Keycloak, as code.** `tools/idp/apply.ts` makes the realm, its two clients and the core's role in a Keycloak of the installation's,
through Keycloak's admin interface, signed in as an administrator of its `master` realm. It runs from a clone of the source on Node 24
alone, no package installed. An issuer in the cluster answers by its name once the front does, so its realm is made after the first start
(section 5), which asks nothing of it. The instance, its administrator and the core's client's secret are the installation's: the secret is
the folder's `oidc-client-secret` (section 4). The core's origin is the value of the core's `GENESYSBRAIN_CORE_AUTHORIZATION_ISSUER`: an
https origin with nothing after it, no path and no wildcard, required, as the issuer sends a person's code there and nowhere else. Where the
issuer's certificate is of an authority of the installation's own, `export NODE_EXTRA_CA_CERTS=<that authority's PEM file>` comes first.

```sh
export GENESYSBRAIN_IDP_URL=https://<issuer> GENESYSBRAIN_IDP_REALM=genesysbrain
export GENESYSBRAIN_IDP_CORE_ORIGIN=https://<core host>
export GENESYSBRAIN_IDP_ADMIN_USERNAME=<admin> GENESYSBRAIN_IDP_ADMIN_PASSWORD="$(cat <its password's file>)"
export GENESYSBRAIN_IDP_CORE_CLIENT_SECRET="$(cat <the folder's secrets/oidc-client-secret>)"
./tools/node tools/idp/apply.ts   # again: every part `kept`, unless someone changed the realm
```

It reads every setting before it asks the instance anything: one missing or wrong is refused by its name, never with its value, and it
exits 2. Then it writes one line a part, `created`, `updated` or `kept`, and last the settings the core reads of its issuer, its client's
secret aside, which go into `core.env`. The realm it makes (`tools/idp/keycloak.ts`):
- tokens of 10 minutes, and the issuer's sessions of an hour, idle or not (`tools/idp/lifetimes.ts`);
- no offline access (below), and no refresh token rotated: a refresh token stays usable after a refresh, to its own end;
- `genesysbrain-core`, the core's confidential client: the audience the core holds tokens to, the client its introspection asks with, and
  the client of its own sign-in for the hosted MCP, the authorization code alone, PKCE S256 required of it, sent back to the core's callback
  and nowhere else, every other grant off and no web origin; its service account holds one role, `manage-users` of `realm-management`, and
  its tokens may carry no other, its full scope off; `kc-admin-api` is among its default client scopes, where the realm has it (below);
- `genesysbrain-app`, the public client the people sign in at, the authorization code with PKCE S256, sent back to the CLI's address
  (below), its tokens naming `genesysbrain-core` in their audience: Keycloak answers an introspection `active` only to a client the
  token's audience names.

Keycloak's `manage-users` also disables a person, resets her password and deletes her: whoever holds the core's client's secret can do all
of that to the realm's people. Applied over a realm someone changed, the script puts back what it names: of the core's client, its flow,
its grants, its callback, its web origins, its secret, its scope for the admin interface and its one role, any other role or group taken
from its account and any other role from what its tokens may carry. No other client gains or loses anything but offline access, which goes
from every client. What it does not name stays as it is found, a mapper added by hand among it.

**Once a Keycloak older than 26.8.2 is raised, the realm is applied again.** From that version on the admin interface takes a client's token
only where the client has the realm's client scope `kc-admin-api`, and answers any other 401. Keycloak makes the scope itself, in each realm
it finds as it is raised and in each new one, and gives it to its own clients alone; the command above gives it to the core's. Typed again
once the newer one answers, it says `created client scope genesysbrain-core/kc-admin-api`, and `kept` of every other part. Typed before the
raise, or while the older one still answers, it gives nothing, and says so in brackets on that part's line: it is typed again after. The
core is not started again, since it asks for a new token at each question. Until its client has the scope, people go on signing in from the
CLI, and:
- no MCP host signs in or renews its credential: the core's token endpoint answers 503 `unavailable`, its `http_answered` line naming
  `state_unavailable`;
- a logout everywhere, `gb auth login --close-compromise`, ends the product's sessions and none of the issuer's: its answer's `closure` is
  `provider_not_ended`.

In a realm made by hand that command is not the way: it would make clients of its own there, or change those that have their names, and take
offline access from every other. The scope is given in Keycloak's console: the realm, **Clients**, the core's client, its **Client scopes**,
**Add client scope**; there `kc-admin-api` is ticked, then **Add**, **Default**. So is it to the rehearsal's client (section 8), in any
realm: no command here makes that one.

**No session at the issuer outlives a logout.** A logout everywhere ends the person's sessions at the issuer, through its end-sessions
address, then the product's (`services/core/src/session/subjectSessions.ts`). A session the issuer keeps past that end goes on yielding
tokens the issuer holds active, and each such token mints a session again. Keycloak's offline sessions are such sessions, which its logout
of a user leaves: so `tools/idp/apply.ts` takes `offline_access` out of the realm's default roles, out of its default scopes and out of
the scopes of every client that issues a token, and a sign-in that asks for it is refused. That holds as the script leaves the realm: a
client given offline access afterwards keeps it until the realm is applied again, and the offline sessions the realm held before are not
ended. Whoever installs another issuer sets it the same way.

**A person is the issuer's subject.** The core keeps a person's `sub` claim byte for byte as her account's key: who owns a project, who
administers it, who belongs to its Spaces and who holds its keys are all recorded by that subject, and by no issuer. After a change of
issuer, or a realm made anew, a subject never used before signs in as a new account, which owns and belongs to nothing. A subject used
before -- one that signed in, or one an administrator added to a project or a Space, removed since or not -- is the same account,
whoever the new issuer gives it to: with all it holds; with the rows it kept its own, which are its again once it is added back where
they are ([Spaces](../docs/guide/spaces-and-keys.md#spaces)); and with each MCP host it authorized, which keeps its sign-in until
that sign-in's family ends ([The hosted server](../docs/guide/mcp.md#the-hosted-server)). So whoever changes the issuer makes sure
first that every subject the new one gives that was used before still names the same person. To keep a project's people across the
change, keep each person's `sub`. A subject that holds a NUL or a lone surrogate, or passes 2,048 bytes, signs no one in
(`subject_not_storable`,
`services/core/src/session/sessions.ts`); an issuer that keeps to OpenID Connect, whose subjects are 255 ASCII characters at most, never
gives one.

**What the core asks of its issuer, and when.** The core calls the issuer over https alone; it follows no redirect, waits 3 s at most and
reads 64 KiB of an answer at most, for the key set, the introspection, the token grant, the end of a person's sessions and her state alike.
It asks about a person at each sign-in and at each renewal of an MCP host's credential, never on a request. A sign-in introspects its token.
An MCP host's credential, minted from a code or a refresh, makes two requests: a token for the core's own client by client credentials, at
`GENESYSBRAIN_OIDC_TOKEN_URI`; then a GET of `GENESYSBRAIN_OIDC_USER_STATE_URI_TEMPLATE`, the subject in place of `{subject}`, of which it
reads one member of a 200 answer, `enabled`, a boolean, and a 404 as no such person. A person disabled or unknown renews nothing: the core's
token endpoint answers 400 `invalid_grant`. Keycloak's user endpoint, the one `deploy/example/core.env` names, answers so; another issuer
needs an address that does. No answer, or an answer outside the protocol, refuses that sign-in or renewal, the person never taken as active:
a sign-in from the CLI is answered 401, its line naming `subject_state_unavailable`, and an MCP host's, or its renewal, 503, its line naming
`state_unavailable`, or `provider_unavailable` where the issuer is away as the person comes back from it. So while the issuer cannot be
reached no one signs in, and no MCP host renews its credential of 15 minutes, which runs out. The key set serves
`GENESYSBRAIN_OIDC_KEY_SET_FRESH_SECONDS` after its fetch; past that, a fetch that fails refuses every token as `key_set_unavailable`, and
the older set is never used. The sessions already minted, and the keys, ask the issuer nothing: they serve to their end.

**A sign-in the core refuses** is answered 401 `unauthorized`, and the answer says nothing more. Its reason is on the core's
`http_answered` line for the operation `createSession`, as `outcome.reason`, and each points at the issuer or its settings:

| `outcome.reason` | What the core found |
|---|---|
| `issuer_mismatch` | the token's `iss` is not `GENESYSBRAIN_OIDC_ISSUER`, byte for byte |
| `audience_mismatch` | its `aud` is absent or does not name `GENESYSBRAIN_OIDC_AUDIENCE` |
| `unsupported_algorithm` | its `alg` is not in `GENESYSBRAIN_OIDC_ALGORITHMS` |
| `missing_key_id` | it has no `kid` |
| `key_set_unavailable` | the key set at `GENESYSBRAIN_OIDC_JWKS_URI` cannot be fetched or read, names one `kid` twice, or holds no signing key for the algorithms set |
| `unknown_signing_key` | its `kid` is not in the key set, fetched once more |
| `invalid_signature` | its signature does not verify |
| `expired` | it is past its `exp`, or older than `GENESYSBRAIN_OIDC_MAX_TOKEN_AGE_SECONDS` from its `iat` |
| `not_yet_valid` | its `nbf` is ahead |
| `missing_required_claim` | it has no `exp`, `sub` or `iat` |
| `malformed_claim` | a blank or non-string `sub`, or an `email`, `email_verified` or `nonce` of the wrong type |
| `key_material_in_header` | a `jwk`, `jku` or `x5u` header |
| `unsupported_critical_header` | any `crit` header |
| `malformed_token` | not three strict base64url segments |
| `invalid_token` | any other claim check, an `iat` ahead of the core's clock among them |
| `subject_not_admitted` | the introspection answers the token inactive: the person disabled or deleted at the issuer, or her sessions there ended |
| `subject_state_unavailable` | the introspection gave no valid answer |
| `subject_not_storable` | the subject holds a NUL or a lone surrogate, or passes 2,048 bytes |
| `subject_barred` | the subject is barred (section 7, "A person's bar") |

`GENESYSBRAIN_OIDC_CLOCK_SKEW_SECONDS` is 0 unless set: a core whose clock is behind the issuer's refuses fresh tokens, so the two clocks
are kept in step.

**The issuer's settings, as the start holds them.** Every issuer address is https, with no user and no password; the issuer and the
authorization address carry no query and no fragment. `GENESYSBRAIN_OIDC_END_SESSIONS_URI_TEMPLATE` and
`GENESYSBRAIN_OIDC_USER_STATE_URI_TEMPLATE` hold `{subject}` once, as a whole segment of the path: never in the host, the query or the
fragment, and never beside another character of its segment. Each is written as a URL writes it, so that with that segment filled as
`subject` it reads back the same: a host in capitals, a default port, or a character a URL encodes or resolves away is refused. The
core's start refuses any other value, its line naming the setting and `malformed`, and nothing else.

**The CLI's sign-in.** `gb auth login` and `gb --admin` each open a port of 127.0.0.1 the system picks, for one sign-in in the system's
browser, with PKCE S256 and the scope `openid`, sent back to `http://127.0.0.1:<port>/callback` (`apps/cli/src/auth/authClient.ts`); the
ID token names its issuer and its subject, or the sign-in is refused. The public client the people sign in at registers
`http://127.0.0.1/callback`, which an issuer that keeps to RFC 8252 matches on any port of the loopback address: `tools/idp/apply.ts`
registers it so at Keycloak, and another issuer admits it whatever the port.

**The model provider**: OpenAI's address, or a gateway compatible with its API, and a key. The models it is asked: `gpt-6.1-terra` for the
extraction; `gpt-6.2-sol` for the brief, the schema, the answer, the reasoning and the release; `text-embedding-3-large` for the vectors.
The core and the masker each reach it on 443; the masker sends it the masked prompts and, where the release is configured, a request's
marked names in clear (section 4, "The release's destination"): whoever runs the installation answers for that egress, the address and
the key. Each process that calls a model reads the provider's address and the call's settings from its own environment (section 4, "The
model settings").

**A gateway in front of OpenAI's API** serves `POST /v1/chat/completions` and `POST /v1/embeddings` under the address given: the client
keeps the address's path and does not repeat a final `/v1` (`packages/model-client/src/client.ts`). It passes a model's name through as
given, and answers errors in OpenAI's shape: the client reads `error.code` and `error.type` before the status. Beyond OpenAI's own
codes, the client acts on five (`packages/model-client/src/outcomes.ts`): `tenant_offboarded` stops the work and the calls in flight;
`budget_exhausted` is a spent quota, the job deferred; `idempotency_key_replayed` with a `retry-after` is a request still running, asked
again under the same key after the wait, and without one a request that ended, whose answer is not given twice, so the call ends and the
job's next attempt is a new call under a new key, run and paid again; `all_providers_rejected` and `upstream_content_filtered` are
refusals that last, on any status. An embeddings answer names the model asked, or the part of `provider/model` after the slash: one that
names another, a dated or suffixed name among them, or none, is refused with every vector in it (`EmbeddingModelSwapped`). With
`GENESYSBRAIN_MODEL_GATEWAY_HEADERS` on, and then alone, every attempt carries four headers, under the names their settings give: the
call's project, `<project id>.<incarnation id>` (`x-genesysbrain-project`); its purpose (`x-genesysbrain-purpose`); an idempotency key,
one UUID for every attempt of the call (`x-genesysbrain-idempotency-key`); and the attempt's budget in milliseconds
(`x-genesysbrain-timeout-ms`).

**The provider's prompt-cache fields.** Each process that calls a model sends them unless `GENESYSBRAIN_MODEL_CACHE_BREAKPOINTS` is
`off`: a prompt in parts with breakpoints (`prompt_cache_breakpoint`), the cache's explicit mode (`prompt_cache_options`) and an opaque key
for each project (`prompt_cache_key`); and a kind of call its `_FAST` setting puts in the Fast tier sends `service_tier`. The answer's
usage is read for its cached and cache-written tokens (`cache_write_tokens`) and its tier (`service_tier`), where it gives them. A
refusal whose `param` names, by its path, one of the cache's fields the call carried sends the same text once more as one string, and from
then on that process sends that model none of the fields. Any other refusal fails the call, every time: an address that refuses a
message's parts whole, or refuses with no `param`, needs the setting `off`, in the core's settings and the masker's alike. A gateway
keeps it `off` until it is seen to relay the fields and read a prefix back: `./tools/models first-call` does not show it, as it sends the
cache's mode, but no parts and no project key.

**An answer begun within 300 s.** Node's fetch ends any model call whose answer has not begun within 300 s, whatever budget the call
holds, and the model client sends the call again as its next attempt. The bound is Node's default for an answer's headers (undici's
`headersTimeout`), which the model client leaves as it is. A brief's or a schema step's call can hold a longer budget, up to what is left of
its job's 10 minutes: a provider or a gateway that takes more than 300 s to begin an answer may be paid for answers the product never reads.
A document's records, whose answers are the longest, are asked for 25 a call at the most: at 90 tokens a second such an answer takes one to
two minutes, and at half that speed it still begins in time. The calls of a document's records are made in the first eight and a half of its
job's 10 minutes, and each may take two thirds of what is left of them as it begins, within the 300 s. One cut all the same is not sent
again: its text is, in smaller parts, each for half as many, for as long as there is time. One line, or one sentence, is not cut further.

**The calls of a document's records.** A document is asked for a section a call, up to eight, and one whose sections state fewer than 25
facts each needs no more. What a section states past its first 25 records is asked for in parts, at once, up to 24 calls in flight for a
document, each showing the model the whole of the section again: a document of eight sections of some fifty facts is 24 calls in the place
of 8, and three times the input. Where the provider keeps what calls share, the parts of a section that go together read it from there
(`GENESYSBRAIN_MODEL_CACHE_BREAKPOINTS`), which costs less and still counts in an account's tokens of a minute. A limit of the account's on
the requests or the tokens of a minute may refuse some, a `429`: each is asked again after the wait its answer says, or after a pause that
doubles up to 30 seconds, for as long as those minutes last, and the records of the others are written whatever becomes of it. An account
of ten requests a minute reads such a document in some four minutes, and one of four in seven; with three or fewer some parts are left
unread, which the records tool says. An import meets the tokens of a minute first: on an account of a million, with a model that writes 90
tokens a second, twenty documents of eight sections are written in some three minutes where each section states ten facts, in seven and a
half where it states thirty, and in ten where it states fifty.

**An empty database.** An installation starts from an empty database: no row of a development database is carried into it. From then
on, the schema's step evolves the schema of its database at each upgrade, its rows kept (section 6).

## 2. A single host

On Ubuntu 24.04 with NVIDIA's driver installed (its CUDA repository configured, which carries the container toolkit), as root. The source is
a clone of the repository at the release to install, checked out by its tag, `v1.0.3` for release 1.0.3, in a folder named `genesysbrain`:
the example of section 4 looks for it by that name, beside the installation's own folder:

```sh
SOURCE=<the source's root, its absolute path, its last folder genesysbrain>
git clone https://github.com/GenesysBrainLLD/brain_core.git "$SOURCE" && git -C "$SOURCE" checkout <the release's tag>
# NVIDIA's container toolkit, at the version this guide was tried with, held.
apt-get install -y --no-install-recommends nvidia-container-toolkit=1.20.3-1 nvidia-container-toolkit-base=1.20.3-1 \
  libnvidia-container-tools=1.20.3-1 libnvidia-container1=1.20.3-1
apt-mark hold nvidia-container-toolkit nvidia-container-toolkit-base libnvidia-container-tools libnvidia-container1
# An image builder, and the runtime its build steps run in.
apt-get install -y --no-install-recommends buildah crun
# k3s v1.37.4+k3s1, each file held to the release's sha256 before it is installed.
mkdir -p /root/k3s && cd /root/k3s
B=https://github.com/k3s-io/k3s/releases/download/v1.37.4%2Bk3s1
curl -sSfL -o k3s "$B/k3s"
curl -sSfL -o k3s-airgap-images-amd64.tar.zst "$B/k3s-airgap-images-amd64.tar.zst"
curl -sSfL -o install.sh "https://raw.githubusercontent.com/k3s-io/k3s/v1.37.4%2Bk3s1/install.sh"
sha256sum -c <<'SUMS' || rm -f k3s k3s-airgap-images-amd64.tar.zst install.sh
ad6b0a993104a25431e33689048daa021c446e0dbe084da22ab3efe4cea65107  k3s
9bd1081c012605c23abab108706f6b6e6a21901018c7525ae189893dbfe7dc08  k3s-airgap-images-amd64.tar.zst
ed01f89fd977bf20ac1516bbebf8370bf3ddbaa55dac8aba610956a4c78cc00b  install.sh
SUMS
```

Each of the three is said `OK`. Where one is `FAILED` the three are gone: go no further, and find why. Then, in the same shell:

```sh
install -m 0755 k3s /usr/local/bin/k3s
install -d /var/lib/rancher/k3s/agent/images /etc/rancher/k3s
install -m 0644 k3s-airgap-images-amd64.tar.zst /var/lib/rancher/k3s/agent/images/
# The node's default runtime NVIDIA's, its Secrets encrypted at rest, no ingress controller of its own: the front is the product's.
cat > /etc/rancher/k3s/config.yaml <<'YAML'
disable:
  - traefik
default-runtime: nvidia
secrets-encryption: true
write-kubeconfig-mode: "0600"
YAML
# A shutdown of the node, a reboot among them, stops the pods in three turns, each within its grace: every pod of no class, the front's
# 130 s the longest; then the database and the pooler (kubernetes/priorities.yaml), 35, so that a drain meets its database; the cluster's
# own last, 10. logind lets the kubelet hold it those 175 s, its drop-ins read in their names' order, the last one's delay kept: Ubuntu's
# unattended-upgrades sets 30 s in one, this one's name comes after, and holds its own lock to the delay's end: a reboot was seen to wait
# 180 s on the host tried, observed, not a bound. Where k3s runs already, `systemctl restart k3s` takes the kubelet's, its pods running on.
install -d /var/lib/rancher/k3s/agent/etc/kubelet.conf.d /etc/systemd/logind.conf.d
cat > /var/lib/rancher/k3s/agent/etc/kubelet.conf.d/50-shutdown.conf <<'YAML'
apiVersion: kubelet.config.k8s.io/v1beta1
kind: KubeletConfiguration
shutdownGracePeriodByPodPriority:
  - { priority: 0, shutdownGracePeriodSeconds: 130 }
  - { priority: 1000, shutdownGracePeriodSeconds: 35 }
  - { priority: 2000000000, shutdownGracePeriodSeconds: 10 }
YAML
printf '[Login]\nInhibitDelayMaxSec=180\n' > /etc/systemd/logind.conf.d/zz-genesysbrain-shutdown.conf
systemctl restart systemd-logind
INSTALL_K3S_SKIP_DOWNLOAD=true INSTALL_K3S_VERSION=v1.37.4+k3s1 sh install.sh
# The node registers itself some seconds after the start: waited for, then for its readiness.
until k3s kubectl get nodes -o name 2>/dev/null | grep -q node/; do sleep 2; done
k3s kubectl wait --for=condition=Ready node --all --timeout=180s
# The GPU as two shares, for the masker's two runtimes.
k3s kubectl apply -f "$SOURCE/deploy/cluster/nvidia-device-plugin.yaml"
```

A firewall (ufw here), on, refuses what comes from outside but the host's own SSH and 443, and lets the pods and the services reach the
host's own -- Kubernetes's API, the kubelet and the overlay's port, which answer on every address of the host otherwise:

```sh
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow from 10.42.0.0/16 to any
ufw allow from 10.43.0.0/16 to any
ufw allow 443/tcp
ufw --force enable
```

22 is the port the host's own SSH answers on: another, where it answers on another.

Kubernetes answers on its node ports (30000 to 32767) past any rule of ufw's: the front's LoadBalancer holds one, which k3s's ServiceLB
forwards 443 to, and its health check another, each the front or kube-proxy on another port of the core's host name. What would open
something on one of them from outside, a connection or a first datagram, is dropped on the external interface, before Kubernetes's rules,
from every boot on. What answers a pod is let in: the host sends a pod's connections and DNS questions out from ports it takes at random,
one in 23 of them a node port. On a host that has the service already, its rules go first, by the file that made them:

```sh
IF=$(ip route show default | awk '{print $5; exit}')
[ ! -e /etc/systemd/system/genesysbrain-node-ports.service ] || systemctl stop genesysbrain-node-ports.service
cat > /etc/systemd/system/genesysbrain-node-ports.service <<UNIT
[Unit]
Description=Kubernetes's node ports unreachable from outside
After=network-pre.target
Before=k3s.service

[Service]
Type=oneshot
RemainAfterExit=yes
ExecStart=/usr/sbin/iptables -t mangle -I PREROUTING -i $IF -p tcp --dport 30000:32767 -m conntrack --ctstate NEW -j DROP
ExecStart=/usr/sbin/iptables -t mangle -I PREROUTING -i $IF -p udp --dport 30000:32767 -m conntrack --ctstate NEW -j DROP
ExecStop=/usr/sbin/iptables -t mangle -D PREROUTING -i $IF -p tcp --dport 30000:32767 -m conntrack --ctstate NEW -j DROP
ExecStop=/usr/sbin/iptables -t mangle -D PREROUTING -i $IF -p udp --dport 30000:32767 -m conntrack --ctstate NEW -j DROP

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload && systemctl enable --now genesysbrain-node-ports.service
```

## 3. The images

From the root of the source, at the release to install, on the build host. The images' tag, the same for the six, is the name git gives
what is checked out, by the releases' tags alone: a release's own, `v1.0.3`; between two, the last release's, the commits since and the
commit's first twelve digits, `v1.0.3-3-g0123456789ab`; those digits alone in a clone that holds no release's tag. Git reads each back as
the commit it names, so that a restore checks out the source by it (section 10). A tag of your own takes no part in it, on whatever
commit, but for one the pattern takes for a release's: a `v`, then three parts with a point between them, each begun by a digit, whatever
follows it, such as `v2-ours.1.0`. Keep such a one out of the clone you build from: it would name the images in the release's place, and a
restore's clone, which lacks it, would find no commit by that name. The database's image holds the tag as its version
(`GENESYSBRAIN_VERSION`), which its copies' sidecar says and the watch holds the folder's copy to (sections 9 and 11):

```sh
TAG=$(git describe --tags --always --abbrev=12 --match 'v[0-9]*.[0-9]*.[0-9]*')
for n in core masker ner judge pooler; do buildah build --layers -f deploy/images/$n/Dockerfile -t genesysbrain/$n:$TAG .; done
buildah build --layers -f tools/db/postgres.Dockerfile --build-arg GENESYSBRAIN_VERSION=$TAG -t genesysbrain/database:$TAG .
```

On a cluster of one machine, each image goes to its containerd; on any other, to a registry the cluster pulls from:

```sh
for n in core masker ner judge pooler database; do
  buildah push localhost/genesysbrain/$n:$TAG oci-archive:/tmp/$n.tar:localhost/genesysbrain/$n:$TAG
  k3s ctr -n k8s.io images import /tmp/$n.tar && rm /tmp/$n.tar
done
# or: buildah push localhost/genesysbrain/$n:$TAG docker://<registry>/genesysbrain/$n:$TAG
```

The NER's and the judge's images are some 7 GB each, their weights and NVIDIA's libraries within: a build fetches some 12 GB the first
time, and keeps their layers for the next.

## 4. The installation's own folder

A folder of the installation's, beside the source, holds its kustomization, its settings and its secrets; `example/` is one to copy,
its names to fill:

```
<installation>/kustomization.yaml   names ../<source>/deploy/kubernetes, the generators below, and the images' names and tags
<installation>/core.env             the core's settings (.env.example, the ones not given by the manifests)
<installation>/masker.env           the masker's models, its edge's origin and issuer, and the release's five settings
<installation>/front.env            CORE_HOST and EDGE_HOST, the two host names; CORE_PODS and EDGE_PODS, the two Services' DNS names
<installation>/secrets/             every secret, each a file of the installing user's alone (mode 0600, the folder 0700)
```

The kustomization makes a ConfigMap of each settings file (`core`, `masker`, `front`) and a Secret of the files each part reads, by the
keys the manifests name:

| Secret | Its keys |
|---|---|
| `database` | `password`: the superuser's, which the database's first start sets |
| `pooler` | `users`: the line `"svc_core" "<the service's password>"`, PgBouncer's users' file |
| `core` | `database-url`: `postgresql://svc_core:<the service's password>@pooler:6432/genesysbrain`; `installer-url`: `postgresql://postgres:<the superuser's password>@database:5432/genesysbrain`, which the schema's step alone reads; `owner-key` and `ticket-key`: 32 random bytes each, base64url; `oidc-client-secret`; `model-key`; `tls-key`, `tls-cert` and `tls-ca`: the core's identity on the channel; `masker-certificates`: the certificates' document the core serves |
| `masker` | `secrets`: its `gbsecrets/1` document; `anchor`; `tls-key`, `tls-cert` and `tls-ca`: its identity on the channel; `edge-tls-key` and `edge-tls-cert`: the hosted MCP's host name's certificate chain and key; `model-key`; `release-key` where the release is configured |
| `front` | `core.pem`: the core's host name's certificate chain, then its key |

**The passwords and the keys**, made where the installation is, each a file of one line, none printed; the model provider's key, a file
of one line too, is placed there by whoever holds it. `oidc-client-secret` is the core's client's secret at the issuer: with Keycloak, the
value `tools/idp/apply.ts` is given as `GENESYSBRAIN_IDP_CORE_CLIENT_SECRET`. The superuser's password is the database's first start's,
which the database's image reads then alone: changed later by `ALTER ROLE` on the database, then in its Secret.

```sh
INSTALLATION=<the installation's folder, its absolute path>
umask 077 && install -d -m 0700 "$INSTALLATION/secrets" && cd "$INSTALLATION/secrets"
rand() { head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n'; }
for f in database-password service-password owner-key ticket-key oidc-client-secret; do [ -f $f ] || { rand; echo; } > $f; done
printf 'postgresql://postgres:%s@database:5432/genesysbrain\n' "$(cat database-password)" > installer-url
printf 'postgresql://svc_core:%s@pooler:6432/genesysbrain\n' "$(cat service-password)" > database-url
printf '"svc_core" "%s"\n' "$(cat service-password)" > pooler-users
```

**The owner key never changes.** Every process of the core reads the same `owner-key` (`GENESYSBRAIN_CORE_OWNER_KEY_FILE`). A change row
of the feed names the person who wrote its document by an HMAC-SHA256 of her issuer's subject, under a key derived from the owner key,
never by the subject itself: the API reads her own rows by that value, and her erasure by account finds her rows by it. Under another key
her earlier rows are no one's: she reads none of them as hers, and her erasure finds none of them. No procedure rotates it: the folder's
copy keeps it, and a restore puts it back byte for byte (section 10). It holds 32 bytes at least, in base64url: a shorter one stops the
start (`too_short`), and so does another alphabet (`malformed`).

**The ticket key** (`ticket-key`, `GENESYSBRAIN_CORE_TICKET_KEY_FILE`) is one file for every API process: a replica that holds another
refuses every ticket the others mint. It keys the edge's admission tickets; the hosted MCP's OAuth states, sealed under a key derived
from it; the feed's cursors, sealed under it; and an MCP host's label on what it writes, an HMAC-SHA256 of its OAuth client's id under a
key of its project derived from it (HKDF-SHA256, label `gb/1/host-digest`), of which a row shows six hex digits. A new ticket key
refuses at once the edge's tickets in flight and the sign-ins under way, whose clients ask again; an MCP host's writes after it carry
another label, the rows written before keeping theirs. The key before a routine rotation, named by
`GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE`, a secret's file of the same form kept 30 days, keeps a follower's cursor sealed under it
opening; it opens no ticket and no OAuth state. Without it, each follower's cursor is refused once, `400 invalid_request`, its issue
`invalid_cursor`, and the follower reads its changes again from the start. The base's manifests name no predecessor
(`kubernetes/core.yaml`), so a rotation there reads every follower again from the start, as a restore does, which makes a new key with no
predecessor (section 10).

**The core's database address** (`database-url`, `GENESYSBRAIN_CORE_DATABASE_URL_FILE`) names the role `svc_core`, and carries the
installation's own connection options: its host, its TLS, its timeouts. It carries none of the settings the core's client sets on every
connection, as startup parameters (`packages/db/src/index.ts`): the path `pg_catalog, pg_temp`; READ COMMITTED; JIT off; a custom plan
at each run; a statement ended past 20 s; the client looked for every second; a session idle in a transaction ended past 60 s; and the
server's TCP keepalives, a first probe after 60 s of silence and one every 10 s after it, the session ended after 6 unanswered, which the
server applies over TCP alone. A query parameter that names one of these -- `search_path`, `default_transaction_isolation`, `jit`,
`plan_cache_mode`, `statement_timeout`, `client_connection_check_interval`, `idle_in_transaction_session_timeout`, `tcp_keepalives_idle`,
`tcp_keepalives_interval`, `tcp_keepalives_count` -- passes only spelled as the client spells it and with the client's own value; `user`,
`database`, `client_encoding`, `role`, `session_authorization`, `options`, through which `-c` sets any of them, and `lock_timeout`, which
the client does not set, are refused whatever their value. So is a NUL in the query, the user, the password or the database. The start
of the API and of the worker refuses such an address before any connection opens: `core_start_refused`,
`GENESYSBRAIN_CORE_DATABASE_URL_FILE`, `malformed`; and an address whose user is not `svc_core`, `another_role`. Every connection runs
at READ COMMITTED with JIT off, whatever the database or the role sets.

**The public origins** (`GENESYSBRAIN_CORE_PUBLIC_ORIGINS`) name every origin clients sign their requests for, a comma between two, each
canonical: `https`, the host in lower case with no trailing dot, no default port, and no user, query, fragment or trailing slash. The core
refuses to start on any other form, `core_start_refused` with `not_an_origin`, and on an origin given twice, `repeated`. It compares a
request's proof byte for byte with one of these origins followed by the request's target as the core receives it, and never reads `Host`
or `X-Forwarded-*` for it (`packages/seal/src/htu.ts`): a host name or an alias that clients use and the list does not name is another
origin, its requests refused `client_proof_stale`. Where a front serves the core under a path, that path goes in the origin, with no
trailing slash.

**The masker's edge** runs where its six settings are all given, and not at all where none is: `GENESYSBRAIN_MASKER_EDGE_PORT`,
`GENESYSBRAIN_MASKER_EDGE_TLS_CERT_FILE`, `GENESYSBRAIN_MASKER_SECRET_EDGE_TLS_KEY_FILE`, `GENESYSBRAIN_MASKER_EDGE_ORIGIN`,
`GENESYSBRAIN_MASKER_EDGE_ISSUER` and `GENESYSBRAIN_MASKER_CORE_ORIGIN`. Some but not all refuse the start (`configuration`); none, and
the masker serves its channel alone. Each of the three origins is https and written exactly as an origin, with no path and no closing
slash. `GENESYSBRAIN_MASKER_EDGE_HOST` is the address the edge listens on, 127.0.0.1 when unset. The base's manifest gives the host, the
port, the two files and the core's origin (`kubernetes/masker.yaml`), and `masker.env` the edge's origin and its issuer. The start judges
the edge's files as below: the leaf valid for the host of `GENESYSBRAIN_MASKER_EDGE_ORIGIN`, as a client checks it, the key the leaf's,
every certificate of the chain within its dates, then a handshake with them; a failure refuses the start, `edge_tls_cert_refused` or
`edge_tls_key_refused`.

**The model settings.** Every process that calls a model -- the core's two and the masker -- reads the provider's address and the call's
settings from its own environment: `OPENAI_BASE_URL`, `GENESYSBRAIN_MODEL_TIMEOUT_MS`, `GENESYSBRAIN_MODEL_ATTEMPTS`,
`GENESYSBRAIN_MODEL_CACHE_BREAKPOINTS`, `GENESYSBRAIN_MODEL_GATEWAY_HEADERS` and the four header names. An installation that sets any of
them writes it in `core.env` and in `masker.env` alike: left out of `masker.env`, the masker calls OpenAI's address with the defaults,
whatever `core.env` says. An empty or absent setting takes its default; the start refuses another form by the setting's name and a
reason (`packages/model-client/src/settings.ts`):

| Setting | What the start takes | Its refusals |
|---|---|---|
| `GENESYSBRAIN_MODEL_ATTEMPTS` | the attempts of one call, from 1 to 5; 2 when empty | `not_a_whole_number`, `out_of_range` |
| `GENESYSBRAIN_MODEL_TIMEOUT_MS` | one chat attempt's budget, in milliseconds from 1,000 to 2,147,483,647; 60,000 when empty | `not_a_whole_number`, `out_of_range` |
| `GENESYSBRAIN_EMBEDDING_TIMEOUT_MS` | one embeddings attempt's budget, counted from its sending, not from its wait for a slot; the same bounds; 30,000 when empty | `not_a_whole_number`, `out_of_range` |
| `OPENAI_BASE_URL` | https, or plain http to `127.0.0.1`, `[::1]` or `localhost` alone; no user, password, query or fragment; no port fetch refuses, nor 0 | `not_https`, `not_a_url`, `unusable_port` |
| the key's file | one line of visible ASCII, 1,024 characters at most | `malformed` |
| `GENESYSBRAIN_MODEL_CACHE_BREAKPOINTS`, `GENESYSBRAIN_MODEL_GATEWAY_HEADERS` | `on` or `off`: the first on when empty, the second off | `not_on_or_off` |
| the four header names | lowercase letters, digits and hyphens, a letter first, 64 characters at most, no two the same; none of `authorization`, `content-type`, `accept`, `host`, `connection`, `content-length`, `transfer-encoding`, `keep-alive`, `upgrade`, `expect`, `te`, `trailer`, `cookie`, `x-api-key` and `x-goog-api-key`, nor a name opening `proxy-`, `sec-` or `openai-` | `not_a_header_name`, `same_header`, `reserved_header` |

**The release's destination** (the selective clear) is the model a search's marked names are shown to in clear, at the answer's last
step alone. It receives the names an asker marks, in clear, with the masked rows; it may keep them by its terms, and nothing sent can be
recalled. So it is chosen for terms its operator accepts for that, and named for its type and its region: an organization's own server,
or a provider and its region. Its five settings come all together or not at all, with no default (`masker.env`). None given, every mark
is refused (`clear_refused`, `unconfigured`); one given, the masker refuses to start until every one is, naming the first one missing
(`masker_start_refused`, `release_settings`). A project releases a name's family to it only where its administrator sets that family's
release on, off by default (`gb --admin policy set --release`): a mark is refused (`clear_refused`, `unreleased`) where the project
releases no family, and a marked name of a family it does not release is not refused but shown to no model
([A search and its answer](../docs/guide/cli-from-a-program.md#a-search-and-its-answer)). Its address and its key may be the chat's: the
masker opens each release's one message with a random value of 32 bytes drawn for it alone, so that no text the core composes shares its
first bytes in the provider's cache. It asks the destination once a release: one request of one attempt, with none of the gateway
headers, held to the step's strict schema, for 2,048 completion tokens at most (`max_completion_tokens`,
`services/masker/src/model/release.ts`). A reasoning model spends its reasoning within those tokens: one that reasons past them returns no
answer, and the request's answer stays masked. Each release's audit line is written before the names leave (`core.release_audits`), and
is kept the later of a year and the destination's days plus three months, an access request's time, past its project's deletion too; a
person's erasure writes `[REDACTED]` in it in the place of her tags.

| Setting | What it holds |
|---|---|
| `GENESYSBRAIN_RELEASE_DESTINATION` | its name, which the audit's lines and the masker's lines give it: a lowercase letter, then up to 63 lowercase letters, digits, `.`, `_` or `-`, as `eu-model` (`not_a_name`) |
| `GENESYSBRAIN_RELEASE_BASE_URL` | its address, held as `OPENAI_BASE_URL` is |
| `GENESYSBRAIN_RELEASE_MODEL` | its model, one that serves chat (`not_a_model`, `wrong_surface`) |
| `GENESYSBRAIN_RELEASE_CACHE` | what it does with a prompt's prefix: `in_request`, the request carries the cache's control, which the masker sends for this policy alone; `off_for_project`, turned off for the project at the provider; `none_declared`, a server with no cache; `kept_by_terms`, kept by the provider's terms (`not_a_policy`) |
| `GENESYSBRAIN_RELEASE_RETENTION_DAYS` | the days it may keep what it is sent, a whole number up to 36,500 (`not_a_whole_number`, `out_of_range`) |

Its key is the masker Secret's `release-key`, a file of one line, named by `GENESYSBRAIN_MASKER_SECRET_RELEASE_KEY_FILE`: given alone,
it asks the five too (`missing`), and it is held as the model key is (`malformed`).

**The channel's identities**, the core's and the masker's, under an authority of the installation's own; each name is the service's
(`genesysbrain-core`, `genesysbrain-masker`), and each certificate serves both ends of a TLS connection, as each process makes a
handshake with itself at its start. The channel takes TLS 1.3 alone, each end asking the other's certificate:

```sh
install -d -m 0700 "$INSTALLATION/secrets/channel" && cd "$INSTALLATION/secrets/channel"
openssl ecparam -name prime256v1 -genkey -noout -out ca.key
openssl req -x509 -new -key ca.key -sha256 -days 3650 -subj "/CN=genesysbrain channel authority" \
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign" -out ca.pem
for name in core masker; do
  openssl ecparam -name prime256v1 -genkey -noout -out $name.key
  openssl req -new -key $name.key -subj "/CN=genesysbrain-$name" -out $name.csr
  printf 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth,clientAuth\n' > $name.ext
  openssl x509 -req -in $name.csr -CA ca.pem -CAkey ca.key -CAcreateserial -sha256 -days 730 -extfile $name.ext -out $name.pem
done
```

**How a start judges its files.** Each service's start judges the files its settings name before it serves
(`packages/masker-wire/src/settingFiles.ts`, `tlsIdentity`):
- A file is opened without waiting and read whole, up to 1 MiB: a FIFO is refused, `unreadable`, and a larger file, `malformed`.
- A TLS identity, the channel's or the edge's, is judged as its peers' handshake judges it. The certificate file is a chain, leaf first;
  each issuer is looked for in the authority file first, then in the certificate file. Every link is within its dates (`expired`,
  `not_yet_valid`), and every certificate above the leaf but the root is an authority (`not_an_authority`). A certificate of the file
  that should continue the chain and does not is `not_a_chain`.
- Certificates are read in any BER, up to 1,000 elements of indefinite length one within another (`DEPTH_MOST`): one past that is
  refused, `malformed`.
- A key under the handshake's security level is refused at the start, `weak_key`. An RSA or DSA modulus under 1,536 bits, a DSA divisor
  under 224 bits and a curve of an order under 224 bits always are, in any link, the root's key among them (`weakKey`), and so is any
  other key the handshake below finds too small. Where no file holds the key that signed the chain's last certificate, that key is judged
  by the signature's length (`signerSmall`): an RSA signature under 246 bytes, or an ECDSA or DSA one whose two numbers each hold 24
  bytes or fewer, is `weak_key` too.
- A signature over MD2, MD4, MD5, MDC-2, SHA-0, SHA-1 or RIPEMD-160, one whose algorithm the certificate's body names otherwise, or an
  RSA-PSS one over any digest but SHA-2's, SHA-3's or SM3's, is refused, `weak_signature`; so is a curve written out in the key instead
  of named, `explicit_curve`. A root's own signature and curve are not judged; its key is.
- The key file holds the leaf's key (`another_key`). On the channel, the leaf's common name is the service's, `genesysbrain-core` or
  `genesysbrain-masker` (`another_service`), and the chain ends at a root the authority file holds (`no_root`, `another_authority`). The
  edge's leaf names the host of `GENESYSBRAIN_MASKER_EDGE_ORIGIN` as a verifying client checks it (`another_service`); its file need not
  hold the root.
- Then the start makes the handshake itself, in memory, with itself, within 5 s: whatever else it refuses is `refused_by_handshake`.

The core's line, `core_start_refused`, names the setting and the reason. The masker's, `masker_start_refused`, names the file by a code
-- `tls_cert_refused`, `tls_key_refused`, `tls_ca_refused`, `edge_tls_cert_refused`, `edge_tls_key_refused`, `secrets_file_refused`,
`anchor_refused`, `model_key_refused`, `release_key_refused` -- and the reason.

**The masker's keys and their certificates** (`secrets`, `anchor`, `masker-certificates`) are the root's owner's: made at a ceremony
outside this repository, the root's private key offline (docs/architecture/formats/anchor.md), the certificates the core serves the same as the
masker holds. A trial with no ceremony runs on TEST material, which `services/masker/src/custody/testing/provision.ts` makes, its
certificates valid 90 days under a TEST root whose private key it throws away: clients take its anchor by their profile's `--anchor`.
With the source, its packages installed (`npm ci`) and Node 24.24.0, which the images pin, from nodejs.org, its archive held to that
release's `SHASUMS256.txt`, the recovery key in a folder of its own:

```sh
cd "$SOURCE"
./tools/node services/masker/src/custody/testing/provision.ts "$INSTALLATION/secrets/masker" <a folder of its own> dev
./tools/node -e 'const s = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8")); process.stdout.write(JSON.stringify({ certificates: s.certificates }))' \
  "$INSTALLATION/secrets/masker/test-secrets.json" > "$INSTALLATION/secrets/masker/masker-certificates.json"
```

**The certificates' document** (`masker-certificates`, `GENESYSBRAIN_CORE_MASKER_CERTIFICATES_FILE`) is JSON of two members and no
other: `certificates`, a list of one gbkey/1 certificate text or more, and `rootRevocations`, a list of gbkey-revocation/1 texts, present
only where there are any, each text one the anchor's parser reads. The API's start refuses any other document, `core_start_refused`,
naming that setting, `malformed`; a client that reads the same document ignores a member past the two. The document is public, so the
start takes its file at any mode. The sealed routes take an envelope only where it is sealed to an ingress key this document certifies.

**Each key the masker serves with is certified.** The masker holds its ingress key and its reply-signing key each to a certificate of
its environment that its anchor accepts, and each to the highest `min_ver` among the certificates accepted for that use
(`services/masker/src/custody/start.ts`). A start without such a certificate is refused: `masker_start_refused`, with `refusal`
`masker_key_uncertified`, the key's use, its kid and the verifier's reason. A running masker checks its certificates again every 60 s.
At the first check that finds a key in service with no valid certificate -- its certificate ended, or the anchor's floor left it behind,
`anchor_rollback` --, it writes `masker_certificates_failed` at ALERT, with the use, the kid and the reason, stops taking calls, closes
its listener and exits 1. Every later start is refused, and every request that needs the masker is answered `503 masker_unavailable`,
until the masker's `secrets` and the core's `masker-certificates` hold certificates valid for every key in service. TEST material's
certificates end 90 days after the material is made, under a root whose private key is not kept, and no step of this guide certifies a
server's keys again: the command that [renews a Mac installation's
certificates](../docs/guide/install-mac.md#renewing-its-certificates) takes the folder of one alone.

**A new reply-signing key.** A client that read the masker's certificates within the last 60 s refuses a reply signed by a key it does
not hold, `reply_signing_key_unknown`, and reads them again only once that minute has passed: for up to a minute after the masker starts
with a new reply-signing key, such clients refuse its replies. The masker holds in service every key whose certificate it serves, so no
client holds a next key ahead of its first use.

**The continuations' keys.** The masker seals its continuations under the current key of its `K_cont` ring, and accepts every key its
secrets document lists, read at its start. A continuation lives 21 s, or 91 s for an answer's (`services/masker/src/custody/gbcap.ts`). The
ring draws the ids of the hosted MCP's writes too, by which the same call made again within five minutes is known for the same write ([The
hosted server](../docs/guide/mcp.md#the-hosted-server)). After a rotation the old key stays accepted until it is taken out of the document,
which nothing does by itself: it is taken out five minutes at least after the masker started on the new key, once every continuation sealed
under it has ended and every call whose ids it drew is past being made again. Until then the one request that admits each of those writes
names it by the old key too: by the sixteen keys at the most that the document lists nearest the current one.

The masker's recovery key is kept as the copies' key is, by its owner and off the machine (section 9): it alone opens the custody's
backup, and a restore without it gives the data back but not the masker's ring: the masker refuses every project of before
(`wrap_key_unknown`), and the core answers each request of those projects `500 internal`. A recovery key lost while the masker lives is
replaced: a new pair made off the host, the same ring sealed again to its public part, the old backup kept (section 10, "A recovery key
lost while the masker lives").

**A secret is a file of its process's user alone.** Each process refuses, at its start and by the setting's name, a secret's file that
is a link, another user's, or readable by its group or by others (`exposed`); a POSIX ACL that lets another user read it sets the
file's group bits to its mask, and is refused so too. Kubernetes mounts a Secret's files as links into a folder of root's: so the
first step of each pod's start copies the files its process reads into a volume in memory, each owned by that process's user with mode
0400 (`images/own.sh`, the database's own step alike, for its user, 999), and only that step mounts the Secret. The 1 MiB a start reads
of a file at most (above, "How a start judges its files") holds for every file a setting names, whichever the service: a secret, a
certificate or an authority, the masker's `gbsecrets/1` document, the certificates' document. In the masker's secrets document, a note
holds 1,024 characters at most and each certificate 8,192 (`services/masker/src/custody/secretStore.ts`).

## 5. The first start

```sh
kubectl apply -k <installation>
kubectl -n genesysbrain get pods -w
```

The database starts, initialized empty; then each of the core's pods runs the schema's step, the first to take its lock making the schema
and the service's role, the others keeping it, each setting that role's password to the one the core's address holds; then the API, two
replicas (up to eight: section 7), and the worker. Until the database answers, some seconds, that step ends and is started again, its pods
shown as `Init:Error` and `Init:CrashLoopBackOff`. The masker's pod starts its two runtimes first and waits for each to say it is ready, the
judge compiling its kernels, over a minute, at this start and at each one after; then the masker reads their identities and starts. Each
step says what it did on its standard output, one JSON line: `schema_ready`, `core_started`, `masker_started`, `masker_edge_started`; a
refusal names its setting and why (`core_start_refused`, `masker_start_refused`), and a runtime whose model did not load says why on its
last line and ends, Kubernetes starting it again.

**The models, before users come.** The start knows a few model names, and only to refuse one put on a surface that does not serve it:
any other name passes as given, `gpt-6.1-terra` and `gpt-6.2-sol` among them, a gateway's `auto`, a `provider/model` name. Only the
first call says whether the address serves it, and a job whose model is not served ends failed at its first attempt (`ModelNotServed`).
To check them first, from a clone of the source at the installation's release, its packages installed (`npm ci`):
`./tools/models check --settings <file>` writes the settings it would run with, never the key, and exits 2 where one is missing or
wrong; `./tools/models first-call --settings <file>` makes a call of each kind on an invented masked text -- the ingest's three, the
answer's, the reasoning's and one embedding --, each paid, and tried again as the product's own are, with the model settings and the key's
file that `<file>` names, as `.env.example` lists them (`tools/model-calls/cli.ts`).

## 6. An upgrade, and the schema's evolution

An installation goes from any 1.x straight to the latest. Read the notes of every release between, [on
GitHub](https://github.com/GenesysBrainLLD/brain_core/releases), then follow this section as the new release holds it: a step that not every
release asks says when it is due. What a release may change is [Releases, compatibility and upgrades](../docs/guide/releases.md).

**The node ports' rules, where 1.0.0's guide made them**: as root, on each host, type section 2's last block again. It is due where
`iptables -t raw -S PREROUTING` lists a rule on `30000:32767`, and done once it lists none. Those rules also drop what answers a pod on such
a port: one connection in 23 that a pod opens to the outside, a call to the model provider among them, and one DNS question in 23. The core
may go on running.

**The people's realm, in Keycloak**: the core's client is given the client scope `kc-admin-api`. It is due where Keycloak is 26.8.2 or later
and that client has it not: 1.0.0 or 1.0.1 was the last to apply the realm, or Keycloak was raised since, or the realm was made by hand.
Until then no MCP host signs in, and a logout everywhere leaves the issuer's sessions as they are (section 1). Where section 1's command
made the realm ("Keycloak, as code"), type it again, from a clone of the source at the new release: it is done once it says `created`,
`updated` or `kept` of the part `client scope genesysbrain-core/kc-admin-api`, with nothing in brackets. In a realm made by hand, not that
command but the console, as section 1 says. The core may go on running.

**Before**, keep what going back needs:

- **The images that run.** Move the source to the new release (`git fetch --tags && git checkout <its tag>`), and build the six images there
  and load them (section 3), all before anything stops. Take none of those in use away from the build host or the registry: one day an old
  release may no longer build.
- **The installation's folder**, which holds every secret, copied beside itself and named after the release that runs, as private as it is,
  by a command that refuses a copy already there:
  `mkdir -m 0700 <installation>-<that release> && cp -Rp <installation>/. <installation>-<that release>/`. Where `mkdir` says `File exists`,
  nothing is done: an earlier upgrade from the same release left that copy, which is given another name before this one is made. A copy that
  a failure cut short is removed before it is made again (`diff -r` of the two says nothing where one is whole). Then set the new images'
  tags in the kustomization of `<installation>` itself.
- **Which Postgres the database runs**, only where the installation was made before 1.0.0, which came with 17.12: nothing says it any more
  once its image is replaced, and where it is older than 17.12 its GIN indexes are rebuilt during the upgrade, before the core is back.

```sh
kubectl -n genesysbrain exec database-0 -c postgres -- postgres --version
```

Each block below stops at its first command that fails. Where one does, go no further: find why, and run that block again before the next.

The core's two processes are stopped first:

```sh
kubectl -n genesysbrain scale deployment/core-api deployment/core-worker --replicas=0 &&
  kubectl -n genesysbrain wait --for=delete pod -l 'app.kubernetes.io/name in (core-api,core-worker)' --timeout=120s
```

Run again with the core stopped, it ends well at once. A pod still there at the end of the 120 s (`timed out waiting for the condition`) may
still write: go no further before it is gone. `kubectl -n genesysbrain get pod <it> -o yaml` says what holds it. Where its containers are
all `terminated`, only its object stays, held by a name of its `metadata.finalizers`, which whoever put it there takes away. Where its node
does not answer, nobody can say that it ended: switch that machine off, then `kubectl -n genesysbrain delete pod <it> --force`.

**The database's copy** is made now, while nothing writes: the first command puts the whole database in a new file on the machine it runs
on, and writes over none (`set -C`); the second reads that file to its end. A file that a failure cut short is removed before it is made
again.

```sh
COPY=<a new file named after the release that runs, its absolute path>
(umask 077 && set -C && kubectl -n genesysbrain exec database-0 -c postgres -- pg_dump -U postgres -Fc genesysbrain > "$COPY") &&
  kubectl -n genesysbrain exec -i database-0 -c postgres -- pg_restore -f /dev/null < "$COPY"
```

Nothing seals this file: it holds all that the database holds, and goes on holding what is deleted from it later. Keep it where the
installation's owner alone reads, and remove it, and the folder's copy with it, once you will not go back. Where the installation makes
copies (section 9), which are sealed, they may stand for it once the place holds every commit (`copies.<name>.unprotected`, section 11, says
`all off the machine`): they go back by section 10, into a new installation, and this one into the database it came from.

The rest is applied with the core left out, and each of the database, the pooler, the masker and the front waited for at the new release's
revision, ready:

```sh
kubectl apply -k <installation> -l 'app.kubernetes.io/name notin (core-api,core-worker)' &&
  kubectl -n genesysbrain rollout status statefulset/database --timeout=600s &&
  kubectl -n genesysbrain rollout status deployment/pooler --timeout=600s &&
  kubectl -n genesysbrain rollout status statefulset/masker --timeout=600s &&
  kubectl -n genesysbrain rollout status deployment/front --timeout=600s
```

A `rollout status` that ends its 600 s (`timed out waiting for the condition`) stops the block, here and below. `kubectl -n genesysbrain get
pods` shows the pod that is not ready, and its state:

- **`ErrImagePull` or `ImagePullBackOff`**: no image of that tag is there. Load it (section 3), and the pod starts by itself; or put the tag
  right in the kustomization, and run the block again. After a wrong tag the masker's pod and the database's need one step more, since
  Kubernetes never replaces one of theirs that did not become ready: while the block waits for it, the right tag applied, delete it from
  another shell, `kubectl -n genesysbrain delete pod masker-0`, or `database-0`.
- **`Init:Error`, `Init:CrashLoopBackOff` or `CrashLoopBackOff`**: a container of its starts and ends, and says why on its last line alone,
  such as `schema_refused`: `kubectl -n genesysbrain logs <the pod> -c <the container>`, which is `schema`, `api` or `worker` in the core's
  pods, `ner`, `judge` or `masker` in the masker's, `postgres` in the database's, `own` in any of them. Where that line is `schema`'s
  `core_failed`, its `codeClass` says what failed: `connection`, the way to the database; any other, what the database refused, the sign-in or
  a statement of the schema's step, which is then undone whole; and the pod tries again. The database's own log says why: `kubectl -n
  genesysbrain logs database-0 -c postgres | grep -E ' (FATAL|ERROR|DETAIL|HINT): ' | tail -n 5`. `the server runs pg_textsearch <a
  version>` there means that the database's image is still the older release's: put its tag right, and run the block above again.
- **Any other state**, or a container you cannot name: `kubectl -n genesysbrain describe pod <the pod>`, whose events, at its end, say what it
  waits for.

Where the Postgres before was older than 17.12, as in an installation made before 1.0.0, rebuild the database's GIN indexes now, with the
core still stopped: those releases could lose a row from such an index, or lead it to another row, as they cleaned it, which nothing shows,
and by these indexes the product finds, among other things, the rows that a person's erasure rewrites. Once back, the worker takes up each
erasure not yet ended, and over an index that lacks a row the erasure can end with that row as it was.

```sh
kubectl -n genesysbrain exec -i database-0 -c postgres -- psql -U postgres -d genesysbrain -v ON_ERROR_STOP=1 <<'EOF'
SELECT format('REINDEX INDEX %s', i.indexrelid::regclass) FROM pg_index i
  JOIN pg_class c ON c.oid = i.indexrelid JOIN pg_am a ON a.oid = c.relam WHERE a.amname = 'gin' \gexec
EOF
```

Cut short, it leaves each index either rebuilt or as it was: run it again, from the start. 17.12's notes ask nothing else of a database
whose indexes no one but the product has rebuilt: no dump and restore, no other index; their warning on incremental backups is not for
section 9's copies, which are whole. Then, on every upgrade, the core is applied, and waited for:

```sh
kubectl apply -k <installation> &&
  kubectl -n genesysbrain rollout status deployment/core-api --timeout=600s &&
  kubectl -n genesysbrain rollout status deployment/core-worker --timeout=600s
```

The core's two processes have ended, within their 27 s, a request in flight answered or refused as at any end, before the first apply. It
takes every object of the installation but the core's: the database, the pooler, the masker and the front are replaced by the new release's,
each waited for until its pods are the new revision's and ready -- the masker's once its runtimes have said their identities, the judge
compiling its kernels as at each start. Only then does the second apply put the core's two Deployments back, at the new release, their pods'
schema's step bringing the schema to that release's with no process of the one before on it, its rows kept. Then the folder, which names the
new tags, is copied at once where the installation makes copies (section 9): the watch's `copies.<name>.folder` stays red until the folder's
newest whole copy names the version the database runs. A restore to a moment between the second apply and that copy finds the older
release's folder with the newer's data, and asks for one thing more ([section 10](#10-the-restore), step 1). The database keeps its volume:
a Postgres 17 opens what another 17 wrote, and its image holds pgvector and pg_textsearch built for it.

**The index of words, from 1.0.2 or older**: that step also moves the database to pg_textsearch 1.7.0, and rebuilds every Space's index of
words with it, by itself, before the core's pods are ready. It asks nothing of you but time: for every 100,000 passages, some nineteen
seconds on a server of eight processors and six on a Mac of fifteen cores, by one process, however many processors the host has. Cut short,
it is undone whole or done whole, and the pod's next try goes on from there. It waits for a transaction open elsewhere that has read the
core's tables, as in a `psql` of yours; and an index or a view of your own that uses pg_textsearch stops it, `cannot drop extension
pg_textsearch because other objects depend on it`: drop yours, and make it again once the core is back. Past some three million passages on
such a server it outlasts the block's wait: once `kubectl -n genesysbrain logs <the pod> -c schema` says `schema_ready`, type the two
`rollout status` again. An installation of more than 12,000 Spaces raises `max_locks_per_transaction` first ([section
7](#7-what-the-processes-ask-of-the-deployment), "The database's lock table"). And once the new image has started on the volume, the older
one's pg_textsearch no longer opens an index that the new one has written in: from there only the copy goes back.

**The indexes that kept whoever was erased, from any 1.0.x**: where a person was erased, or a project or an app's end user deleted, under that
release, the worker rebuilds once, after its first start and by itself, each index that may still hold an account's or an end user's
identifier; what that release left does not say whether the person had an account, or the project an end user. No read and no write waits for
it, and the making of a Space waits for the index under way: some half a minute an index on ten million rows, one at a time, each with one and
a half times as much free disk as the index it rebuilds (section 9, "What a deletion leaves in the database's pages", prints their sizes).
What the older release deletes after a way back, on the copy, has its rebuild at the next upgrade in the same way.

How long the core stays stopped is the installation's own, its host's and its GPU's, and an installation times it on its own host: it is
stopped from the first line of the block that scales it to zero until its pods are ready again, after the second apply. The database's copy
and its reading are within that time, and so are the rebuilds, where they are due: each lasts as long as the database is large. Each
`rollout status` waits 600 s at most. The masker's old pod takes up to its grace, 120 s, to end: as long as what its edge is answering asks
(section 7), and, where that pod is of 1.0.0 or 1.0.1, as long as its runtimes take, which may be the whole of it. On one host tried, of one
NVIDIA L4, its database of some 200 MB at the most, the core was away between four minutes and five minutes and twenty seconds where the pod
that ended was of 1.0.0 or 1.0.1, the whole of that grace among them, and between two minutes and ten seconds and three minutes and twenty
seconds where it was of a later release, whose pod ended in a second; nearly two minutes of either were the models' load. The way back from
the copy, below, took no longer. The front finds the core's new pods some seconds after the last command ends, and answers 503 until then:
`front.health` (section 11) says when it has. The masker's pod is ready once its two runtimes have loaded their models again, the judge
compiling its kernels before it says it is ready, as at each start, which its startup probe allows 300 s (`kubernetes/masker.yaml`).

**Going back.** The notes of a release say how far back its data goes: `Way back:` names the oldest release that starts again on the
database as the new one leaves it, or says `a copy alone`. Read this section as the new release holds it, since an older one may not say how
to go back: `git show <its tag>:deploy/README.md`.

**Where the data stays as it is, each person's erasure ends first.** The release that runs ends an erasure by its own rules, and none runs
it again: an older one may leave what the newer takes away. So the core is stopped only once the watch's `deletions.erasures` says `none
unfinished` (section 11) or, without the watch, once this gives `(0 rows)`. It counts them on the database, project by project, since
running the installation makes nobody an administrator of its projects:

```sh
kubectl -n genesysbrain exec database-0 -c postgres -- psql -U postgres -d genesysbrain -c \
  "SELECT project_id, owner_id, count(*) AS unfinished, count(*) FILTER (WHERE last_failure = 'handles_missing') AS not_waited_for
   FROM core.person_erasures JOIN core.projects USING (project_id) WHERE finished_at IS NULL GROUP BY project_id, owner_id"
```

An erasure goes on by itself: ask again some minutes later. Where one stays, ask that project's administrators, its owner first, whose
subject is `owner_id`: `gb erasures list --state confirmed,erasing --all` gives them its id, and `gb erasures get <erasureId>` what stopped
it last, its `lastFailure`. One stopped by `handles_missing`, which `not_waited_for` counts, is not waited for, though the watch and the
list go on giving it: it has taken nothing, and it may never end ([Deletion](../docs/guide/deletion.md#a-persons-erasure)). Where the newer
release cannot end one, as while its masker does not start, go back all the same: the older one ends it, and the notes say what that may
leave.

Either way the source goes back to the older release's tag (`git checkout`), and the images' tags in the kustomization, and any setting that
an upgrade has changed since, to what the folder's copy holds that was made as that release was left, `<installation>-<that release>`: after
two upgrades, the last copy made is of the release between. The images that the cluster no longer holds are loaded as section 3 loads them,
with `TAG=<the tag the folder's copy names>`, since git may give that release another name. Where there is no such copy, that release's six
images are built or loaded as section 3 of its own guide says, and all six `newTag` take the tag it gives them. 1.0.0's is the commit's
first twelve digits; and its images, which keep the modes of the files they are built of, are built in a new clone, made under `umask 022`:
of files made under a stricter one, their processes could not read some. Then this section's commands are run again from the core's stop.
The database's copy from before the upgrade is kept, as it may be needed: where the data stays as it is, another is made in its turn, in a
file of another name, since the first lacks what was written after it. An apply takes nothing away: an object that only the newer release
has stays in the cluster until you delete it by its name.

- **To that release, or to one after it**, that is all: the data stays as it is, and nothing is lost. What is read otherwise there, where
  something is, the notes say beside `Way back:`. To go forward again is an upgrade, from this section's start.
- **To an older one, or where only a copy goes back**, the older core would refuse the schema (`schema_refused`), or nobody has seen it
  start again on this data. So, once the rest is applied and before the core is, the database is put back from its copy, and the core's
  ticket key is made anew, with no predecessor: where the folder sets one (`GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE`), that setting, its
  file and its entry in the core's Secret are taken away first.

**Back from the copy**, in this order: the number of this way back; port 443, closed; the database, put back; the core, applied; what is back
and should not be, asked again; the port, opened; and what was set aside, dropped. No command of this page drops `genesysbrain`: the
database in use is set aside, closed to everyone, under a name of its own that says when, and goes by that name alone, once you say so. The
volume holds each of them meanwhile, and needs room for one more each time the copy is put back: `kubectl -n genesysbrain exec database-0 -c
postgres -- df -h /var/lib/postgresql/data` says what it has.

The number is the day and the time this way back begins. Write it down: it tells the database set aside now from one that another way back
left. In another shell, as after a lost connection, give the copy's path again and the same number, not a new one. Where you lost it, the
name of the database set aside ends in it, and the last commands of this way back list the names; where none is set aside yet, a new one will
do:

```sh
COPY=<the file made before the upgrade, its absolute path>
WAY=$(date -u +%Y%m%d%H%M%S) && echo "$WAY"
```

**Port 443, closed.** The core answers everyone as soon as it is applied, and what was deleted, erased or taken away after the copy is back
with it, a revoked key too. So it is each time either block below puts a database in the place of one that the core has run on: what was
asked of that one is not in the other. Where somebody could use what is back, close the port first to every address but your own, and open it
once you have asked for each again: at the load balancer or the firewall in front of the host; or on the host, as root, before Kubernetes's
own rules, as section 2 drops the node ports. A rule of ufw's does not close it, since Kubernetes takes 443 before ufw reads a packet: under
`ufw deny 443/tcp` the installation still answers from outside. This closes 443 on every interface of the host, to the connections already
open too, and the node ports to new ones, until the host's next boot, after which it is typed again. With an address it does not take, it
changes nothing. Your own address is the one the host sees you ask from, your network's where it shares one; `10.42.0.0/16` is the pods' own
range, as in section 2:

```sh
iptables-restore --noflush <<'EOF' &&
*raw
:genesysbrain-back - [0:0]
-A genesysbrain-back -s <your own address> -j RETURN
-A genesysbrain-back -s 10.42.0.0/16 -j RETURN
-A genesysbrain-back -p tcp --dport 443 -j DROP
-A genesysbrain-back -p tcp --dport 30000:32767 --syn -j DROP
COMMIT
EOF
{ iptables -t raw -C PREROUTING -m addrtype --dst-type LOCAL -j genesysbrain-back 2> /dev/null ||
  iptables -t raw -I PREROUTING -m addrtype --dst-type LOCAL -j genesysbrain-back; }
```

It closes the IPv4 addresses of this host, and no other way in: an IPv6 address that the cluster serves, or another host that leads to it, is
closed where it is. So is a load balancer or a proxy that puts its own address in the place of whoever asks: the host sees that one address
alone, and would let everyone in, or no one. Try it before the core is applied, first from your own address,
`curl -m 5 https://<core host>/`, again until the front answers it, 503 while the core is stopped. Until the front has seen the core's pods
go, some twelve seconds after the stop on the host tried, it leaves everyone without an answer, and an open port looks closed. Where it
never answers you, look at the address you gave the block, which must be the one the host sees you ask from; to give another, open the port
by the block below, and close it again. Only once it has answered, from a machine on another network: there the same line must end as
`timed out`.

This opens the port again, later. It takes away what the block above put, whole or in part, and nothing else, whatever has become of the
host's interfaces and routes meanwhile:

```sh
iptables -t raw -D PREROUTING -m addrtype --dst-type LOCAL -j genesysbrain-back
iptables -t raw -F genesysbrain-back && iptables -t raw -X genesysbrain-back
```

**The database, put back.** This stops the core, where it runs; makes the ticket key anew; sets the database in use aside; and puts the copy
in its place. The first time, the one it sets aside is the one the upgrade left, as `genesysbrain_upgraded_<the number>`. Run again, it sets
aside what it had put back itself, whole or cut short, with whatever the core has written in it since, as `genesysbrain_restored_<that
moment>`, and puts the copy back anew.

`PGOPTIONS` has one process make each index of the copy, in at most 1 GB of memory of its own. Where the installation sets a memory limit on
the database's container, raise it by as much first, in its kustomization, and apply all but the core as above. Left to itself, Postgres
makes the indexes of a large Space, whose table of words is of 8 MB or more, with several processes, which meet in the container's shared
memory: up to 1.0.2 that is 64 MB, the index of the vectors asks nearly all of it, and the copy never comes back whole. On a Mac of fifteen
cores, a Space of 100,000 passages, each with a vector, was back in 70 s.

```sh
kubectl -n genesysbrain scale deployment/core-api deployment/core-worker --replicas=0 &&
kubectl -n genesysbrain wait --for=delete pod -l 'app.kubernetes.io/name in (core-api,core-worker)' --timeout=120s &&
(cd <installation>/secrets && umask 077 && head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n' > ticket-key &&
  [ "$(wc -c < ticket-key)" -eq 43 ]) &&
kubectl -n genesysbrain exec -i database-0 -c postgres -- psql -U postgres -v ON_ERROR_STOP=1 \
  -v upgraded="genesysbrain_upgraded_${WAY:?}" -v restored="genesysbrain_restored_$(date -u +%Y%m%d%H%M%S)" <<'EOF' &&
SET lock_timeout = '60s';
SELECT pg_advisory_lock(hashtext('genesysbrain'));
SELECT format('DO %L', format('BEGIN RAISE %L; END', datname || ' is there, of another way back: no database is changed'))
  FROM pg_database WHERE datname LIKE 'genesysbrain\_upgraded%' AND datname <> :'upgraded' \gexec
SELECT EXISTS (SELECT FROM pg_database WHERE datname = 'genesysbrain') AS there,
  CASE WHEN EXISTS (SELECT FROM pg_database WHERE datname = :'upgraded') THEN :'restored' ELSE :'upgraded' END AS aside \gset
\if :there
ALTER DATABASE genesysbrain ALLOW_CONNECTIONS false;
SELECT pg_terminate_backend(pid, 10000) FROM pg_stat_activity WHERE datname = 'genesysbrain';
ALTER DATABASE genesysbrain RENAME TO :"aside";
\endif
EOF
kubectl -n genesysbrain exec -i database-0 -c postgres -- env PGOPTIONS='-c max_parallel_maintenance_workers=0 -c maintenance_work_mem=1GB' \
  pg_restore -U postgres -d postgres --create --exit-on-error < "$COPY" &&
kubectl -n genesysbrain exec database-0 -c postgres -- psql -U postgres -d genesysbrain -v ON_ERROR_STOP=1 -c ANALYZE &&
echo 'ready for the older release'
```

It has ended well only where its last line is `ready for the older release`: then the core is applied, by the block above that applies it and
waits for it. Wherever it stops, or is cut off, no database is lost, and there are two ways: to go on, run it again, whole; not to go back
after all, run the block that follows. Either stops again at the same place until what it says is put right:

- **`genesysbrain_upgraded_<a number> is there, of another way back`**: that number says when it began. If it is this same way back's, begun
  in another shell, give it, `WAY=<that number>`. If it is an earlier one's, done with, drop that database by its name, as below.
- **`database "genesysbrain" is being accessed by other users`**: a connection outlived its 10 s. The database has its name still, and is
  closed to everyone. **`canceling statement due to lock timeout`**: another run of either block, whose connection was lost perhaps, is at
  work in the database's pod still, and this one has changed nothing. Where either is said twice, end every connection: `kubectl -n
  genesysbrain rollout restart statefulset/database && kubectl -n genesysbrain rollout status statefulset/database --timeout=600s`.
- **`role "<a role>" does not exist`**, said by `pg_restore`: the copy gives rights to a role dropped since, as `rehearsal_audits` is once a
  rehearsal is over (section 8). Make it, `kubectl -n genesysbrain exec database-0 -c postgres -- psql -U postgres -c 'CREATE ROLE <a
  role>'`, and drop it as it was dropped then, once what was set aside is dropped too.
- **`permission denied to create "pg_catalog.bm25field"`**, said by `pg_restore`: the database's image is still the newer release's, whose
  pg_textsearch does not take a copy of 1.0.2 or older. Put the older release's tag in the kustomization, apply all but the core as above,
  and run this block again.
- **`could not resize shared memory segment`**, said by `pg_restore`: its line ends in `No space left on device`, as a full disk's does, but
  what is full is the shared memory of the database's container, and no room made on the disk changes it. Where the block was typed as an
  older release's guide has it, with no `PGOPTIONS`, type this one. Where it was this one, the database holds more Spaces than that memory
  has room for: 4,000 of them asked 24 MB of it. Give the container more, by the patch of section 7 ("The database's shared memory"), in the
  kustomization of `<installation>` itself, whichever release's tags it names; apply all but the core as above, and run this block again.
- **`No space left on device`** on any other line: the disk is full. The copy is put back in part, and each run would leave one part more. Run
  the block that gives up, which sets it aside; drop by its name, as below, each `genesysbrain_restored_<a moment>` that the core has not run
  on, which holds nothing that the copy does not; make room for one more, and run this block again. Where the database itself no longer
  answers, make room first.
- **`timed out waiting for the condition`**: a pod of the core still runs, and may write. What to do of it is said above, of the core's stop.

**Not to go back after all.** Before that block was ever run nothing of the database has moved: what follows `ready for the newer release`,
below, is all there is to do. From wherever it stopped, or after it, until `genesysbrain_upgraded_<the number>` is dropped, this comes
first, and is run again where it is cut off itself. It stops the core, where it runs; makes the ticket key once more, since a follower of
the feed may have read the database put back; sets that one aside, as `genesysbrain_restored_<that moment>`; and gives its name back to the
database the upgrade left. Where no name has changed yet it changes none, and opens the database in use, which a cut may have left closed:

```sh
kubectl -n genesysbrain scale deployment/core-api deployment/core-worker --replicas=0 &&
kubectl -n genesysbrain wait --for=delete pod -l 'app.kubernetes.io/name in (core-api,core-worker)' --timeout=120s &&
(cd <installation>/secrets && umask 077 && head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n' > ticket-key &&
  [ "$(wc -c < ticket-key)" -eq 43 ]) &&
kubectl -n genesysbrain exec -i database-0 -c postgres -- psql -U postgres -v ON_ERROR_STOP=1 \
  -v upgraded="genesysbrain_upgraded_${WAY:?}" -v restored="genesysbrain_restored_$(date -u +%Y%m%d%H%M%S)" <<'EOF' &&
SET lock_timeout = '60s';
SELECT pg_advisory_lock(hashtext('genesysbrain'));
SELECT format('DO %L', format('BEGIN RAISE %L; END', datname || ' is there, of another way back: no database is changed'))
  FROM pg_database WHERE datname LIKE 'genesysbrain\_upgraded%' AND datname <> :'upgraded' \gexec
SELECT EXISTS (SELECT FROM pg_database WHERE datname = 'genesysbrain') AS there,
  EXISTS (SELECT FROM pg_database WHERE datname = :'upgraded') AS aside \gset
\if :aside
\if :there
ALTER DATABASE genesysbrain ALLOW_CONNECTIONS false;
SELECT pg_terminate_backend(pid, 10000) FROM pg_stat_activity WHERE datname = 'genesysbrain';
ALTER DATABASE genesysbrain RENAME TO :"restored";
\endif
ALTER DATABASE :"upgraded" RENAME TO genesysbrain;
\else
\echo no database is set aside under this number: the one in use stays as it is
\endif
ALTER DATABASE genesysbrain ALLOW_CONNECTIONS true;
EOF
echo 'ready for the newer release'
```

Once its last line is `ready for the newer release`, put the source, the images' tags in the kustomization and any setting back to the newer
release's. Where the core has run on the database put back, close port 443 now, as above, if it is open: a key revoked there is not revoked
here. Then run the two blocks above that apply, each with its waits: all but the core, then the core. Every row the upgrade left is there.
What the core wrote in the database put back is in `genesysbrain_restored_<a moment>` alone, and not in the one that runs: ask again for
each deletion, each erasure and each access taken away there; then open the port.

**What is back and should not be**, once the core is on the database put back from the copy: ask again for each deletion, each erasure and
each access taken away after the copy, from your own record of them, as after a restore (section 10, "What a restore gives back, and what it
loses"); then open the port. What was written after the copy is in `genesysbrain_upgraded_<the number>` alone, and not in the one that runs.
The new ticket key is for the feed's followers: under the old one, a follower that had read past the copy is told nothing of what is written
next, until the feed passes the point it had read to; under a new one its cursor is refused once, `400 invalid_request`, its issue
`invalid_cursor`, and it reads its changes again from the start. Whoever signed in after the copy signs in again, and so does an MCP host
that has renewed its sign-in since.

**What was set aside** is dropped once the installation answers and you will not change your mind, each by its name, by a command of its own.
Until then it goes on holding what is deleted from the other; once it is dropped, what it alone held is lost, and with
`genesysbrain_upgraded_<the number>` gone this way back is over. The first command says what is there, and how large:

```sh
kubectl -n genesysbrain exec database-0 -c postgres -- psql -U postgres \
  -c "SELECT datname, pg_size_pretty(pg_database_size(oid)) FROM pg_database WHERE datname LIKE 'genesysbrain%'"
kubectl -n genesysbrain exec database-0 -c postgres -- psql -U postgres -c 'DROP DATABASE genesysbrain_<the rest of its name>'
```

The schema's evolution is a chain of steps (services/core/src/process/schemaSteps.ts), each from the schema of one commit to the next's,
applied in their order in one transaction each, the database's mark (its comment, `genesysbrain schema <digest>`) the step's. The schema
is made only on a database that holds neither it nor a mark, another comment taken for none; one whose mark no step leads from, one with
a mark and no schema `core` (a later commit's, which may keep its schema elsewhere) and one with the schema and no mark are refused,
nothing of them changed (`schema_refused`).

## 7. What the processes ask of the deployment

- **Their ends.** The core's processes end within 27 s of SIGTERM, under a grace of 35; the masker's edge within 116 s, under 120, and its
  two runtimes, told once the masker has ended, within a couple of seconds, whatever they are doing; the front, its image's SIGUSR1, takes
  no connection after it, and cuts at 125 s one still open then, a tunnel its client keeps busy, under a grace of 130. The copies' sidecar
  and the watch's end as they are told, by SIGTERM or by SIGINT. A whole copy under way is given up first, what the place holds of it taken
  away, and another is made at the sidecar's next start: a bucket that does not answer is waited for 10 s at most, and a folder whose disk
  does not answer up to the pod's grace. One at its very end, its archive all read, is finished instead: it is whole, it stands, and no
  other is made until one is due. A bucket that refuses to give the upload up keeps its parts until a rule of its own takes them, and where
  the database ended first the archive alone may stay, as of any copy that stopped (section 9). The pooler ends its clients' sessions at its
  stop: it is started again with the core stopped (section 6), and restarted alone, the core's sessions end with it and are opened again. A
  node's shutdown stops the database and the pooler after every pod that uses them, each pod within its grace (section 2). Each of the
  core's two processes ends with one line and an exit code (`services/core/src/process/own.ts`): `core_stopped`, exit 0, told to stop by
  SIGTERM or SIGINT, a second signal changing nothing; `core_start_refused`, exit 1, a setting refused, with `setting` and `reason`;
  `core_failed`, exit 1, with `why`: `start`, the start failed; `end`, the end failed, or ran past its 27 s and is cut; `uncaught`, an error
  nothing caught; `stdout`, the standard output's reader gone, that line then written on the standard error. A failure's line carries the
  error's name and the class of its code, never its message. A worker told to stop claims no new job, lets the jobs in flight run for up to
  20 s, then ends the rest and hands them back to the queue in one statement, each attempt not counted, and the next worker takes them at
  once: a stop, an upgrade or a node's shutdown within the worker's grace costs a document's stage no attempt.
- **The pooler** keeps a client's server session from its connection to its end, so that the worker's LISTEN holds. A server session it
  resets and hands to another client keeps the settings the core's client names at its connection, its path among them, as the service's
  role holds them in its database, the schema's step setting them at every start; the database sets the JIT off too, for any session.
  It is sized for up to eight processes of the API, the front's (`front.cfg`), and the worker: a ninth, which the front sends nothing,
  needs both changed. It takes 194 clients at once, twice the 97 the processes' pools open at most: past its 97 server sessions a client
  waits for one to end (110 clients at once measured on a single host: 89 served at once, the other 21 within 3.0 s more), and a 195th
  is refused (`pooler.ini`). Each core process's pool is `GENESYSBRAIN_CORE_POOL_SIZE`, 10 connections when empty, from 1 to 1,000, the
  API's and the worker's alike, and the worker opens 7 more of its own: its five listenings, its maintenance and its closing hand-back.
  So the pooler's 97 server sessions (`default_pool_size`, `max_db_connections`) are eight API processes and the worker at 10 each, and
  the worker's 7, and the database takes 200 connections. A larger pool, or more processes, needs the first two raised to the new sum,
  `max_client_conn` to twice it, and the database's `max_connections` above it, with the room `database.yaml` counts.
- **One masker.** The masker runs as a StatefulSet of one replica, ordered: a new masker starts only once the one before it has ended.
  Its books, its releases and its identity step's parts are its process's own, in its memory: the parts of every erasure operation and
  of the identity step's staging, and the requests whose marked names it showed. Nothing refuses a scale past one replica, and a second
  masker breaks work in flight: the core opens a new connection for each call to the masker's one address and names an operation in
  the call's body alone, so a call the other masker takes finds no parts, `step_parts_missing`, and the core begins the operation again
  under a new id, three times at most, then puts the work off as `masker_unavailable`; and a request sent again to the other masker can
  show its marked names a second time. It is kept at one replica.
- **The masker's places.** The masker masks one ingest's text at a time, eight more waiting, and a question's in a class of its own, one
  at a time, eight waiting, and declares those places on every answer. The worker runs up to twenty jobs at once, but claims later
  stages, which mask after their model's calls, only up to the places the masker declared, one kept for first stages. A masking that
  still finds its queue full is refused busy: a stage is put off after a pause that doubles, its attempt not counted, and a question is
  answered 503 `masker_unavailable` by the core and 503 `unavailable` by the edge, which the clients send again; an MCP host's tool call
  answers it in its result ([The hosted server](../docs/guide/mcp.md#the-hosted-server)).
- **The judge's runtime.** The worker reads it again a minute after it last did, and asks each project its runtime did not compute a
  step: a masker started again on another model, GPU, driver or kernel needs no restart of the worker. Each judge runtime answers under
  a fingerprint of its configuration, its runtime and its machine, and the step's cached judgments and proposals are keyed by it: a
  masker on another model, GPU, driver or kernel answers under another fingerprint, and the step the worker then asks of every project
  judges every pair again, without the cache of the runtime before. Two machines' scores can differ in their last bits: a pair scored
  near the threshold may link on one machine and not on the other, so a project's classes can move with the machine.
- **The model provider's answers.** The client follows no redirect. It reads a code it knows before the status that carries it: OpenAI's
  `insufficient_quota` is a spent quota under any. Else a 401, a 403 or a redirect is the configuration's fault (`ModelCallMisconfigured`),
  and a gateway's `tenant_offboarded`, a code, an account stopped (`ModelCallStopped`): every write's job that meets either ends failed at
  its first attempt, and every search, chat turn and record search whose question meets it as its vector is made is refused
  `503 model_provider_refused`, which no client sends again and whose next step sends its reader to whoever runs the installation, until the
  key, the address or the account is put right (below). Where the embeddings' model answers and the one that writes an answer is refused so,
  only what asks for an answer is refused, `503 answer_unavailable`, whose next step is to ask for the rows alone. A spent quota -- a 402,
  OpenAI's `insufficient_quota` or a gateway's `budget_exhausted` -- puts each job back without counting its attempt, for a week at most
  from the job's first wait, and each search answers `503 unavailable` meanwhile. Another 4xx is a refusal, never tried again: a job ends
  failed, and a search answers `503 unavailable`, its `detail` saying that a wait may not end it. Of a document's records, a part refused so
  is left unread and the others' are written, the job succeeding. A timeout, a dropped connection, an answer
  the client cannot read, a 408, a 429 or a 5xx, 529 among them, is tried again within the call, `GENESYSBRAIN_MODEL_ATTEMPTS` times in all:
  the next attempt waits for the answer's `retry-after` where it says 30 s or less, else a random pause under a ceiling that starts at 100
  ms and doubles up to 2 s. A `retry-after` past 30 s ends the call, and the job comes back after that wait, whole. A job has three attempts
  in all; but a brief's or a records' stage that had no call taken by the provider -- its address not reached, a connection dropped within a
  second, a 429, a 5xx other than 504 -- is put back without counting its attempt, as for a quota, after a pause that doubles from a second
  to an hour. It waits so for a week where the provider was away for any call alike, and within its first thirty-six waits, from half a day
  to a day, where its own text may be why: a 500, a connection dropped. So an outage in which the provider takes no call leaves one thing to
  send again, the writes whose first stage failed in it (`packages/model-client/src/outcomes.ts`,
  `services/core/src/worker/ingestWorker.ts`).
- **Why the provider refused** is on the core's line, never in an answer: a search's, a turn's and a record search's `http_answered` says it
  in `outcome.provider`. `outcome` is what the client took the provider's answer for: `configuration` or `stop`, yours to put right;
  `refused`, the call itself -- a model the provider does not serve, or, a 404, a path it does not have, which a wrong address gives --;
  `deferred`, a quota; `retry`, a failure that may pass. `status` is the provider's, absent where no answer came: a 401 is about the key; a
  403 about what the key may do, the account, or the region the call leaves from; a 3xx about the address. `code` is the provider's own,
  such as `invalid_api_key`: absent where it gave none, or one that is not in lowercase snake case, and `unlisted` for one outside the set a
  line may hold, which `./tools/models first-call --settings <file>` (section 5) prints, saying after a change whether the provider answers.
  The worker's `job_attempt_ended` says the same of a write's stage, in its `outcome.provider`: of an attempt that a call of the provider's
  ended, one put off among them, its `state` `deferred`, for a quota or for a provider that is away; and of one that wrote its records but
  for a part of the document the provider did not answer for. The command below counts each cause the lines hold; on a Mac those lines are
  on the start's terminal, behind `api` and `worker`. It is put right in the installation's folder -- the key in `secrets/model-key`, the
  address, `OPENAI_BASE_URL`, in `core.env` and in `masker.env` --, then `kubectl apply -k <installation>`, which starts again the pods that
  read what changed; on a Mac, in the key's file or the settings' file, then the start again. A write's job says its own to whoever reads
  it, `outcome.failure` and the provider's `outcome.code`. A write whose job failed so is sent again once the provider answers, under a new
  idempotency key.
  ```sh
  kubectl -n genesysbrain logs -l 'app.kubernetes.io/name in (core-api, core-worker)' --tail=-1 | grep -o '"provider":{[^}]*}' | sort | uniq -c
  ```
- **The embeddings' requests.** Each process that embeds has twenty embedding requests in flight at most, each of 128 texts and 200,000
  bytes of UTF-8 at most. The worker embeds the documents' passages and records; each API process the questions of the searches, turns
  and agents' tools it serves, with an embedder of its own, so that no question waits behind a document's texts. Nothing bounds the
  installation's requests as a whole: with the base's two API processes and the worker, up to sixty reach the provider at once, and each
  process meets the provider's rate limits on its own.
- **The database's durability.** Every kill -- a logout everywhere, a bar, a compromise's closure, an account's closing at its erasure
  -- commits at least as durably as `synchronous_commit = local`, whatever the server's setting, a stronger one, `remote_apply` among
  them, kept (`services/core/src/repositories/authenticationSessions.ts`, `durableCommit`). So `fsync` and `full_page_writes` stay on, as
  Postgres has them by default and `kubernetes/database.yaml` keeps them, on storage that honors a flush: a kill that a crash or a
  promotion loses takes its revocations and its epoch with it, the sessions it ended live again, a sign-in begun before it mints, and its
  logout clock's value can be handed out again. The base runs the database with no standby, and the core's client drops the server's
  notices, the warning a cancelled wait for a synchronous standby gives among them: with such a standby, a commit it may lack is answered
  done, a sign-out everywhere among them, which a promotion of that standby undoes. An installation that runs one sets a synchronous
  quorum that holds every standby a promotion may choose, and, before a promoted standby serves, advances the logout clock, the one row
  of `core.logout_clock`, past every value the old primary could have handed out. A stalled synchronous standby stops every kill of the
  installation: a kill holds the clock through its wait for the standby, which no statement bound ends, and each kill queued behind it
  fails at its statement's 20 s bound.
- **The database's lock table.** The database runs with `max_connections` 200 and `max_locks_per_transaction` 256
  (`kubernetes/database.yaml`), eight times Postgres's default lock table, which every transaction shares: a transaction that makes or
  deletes a Space holds a lock on each of the Space's partitions until it ends, as it makes or drops them. An installation that changes
  the database's settings keeps these values or larger. The schema's step to 1.0.3 holds four a Space until its end, every Space's at
  once: past some 12,000 Spaces, raise `max_locks_per_transaction` before that upgrade, to four times the Spaces over `max_connections`
  at the least. A step that finds no room fails, `out of shared memory` in the database's log, and leaves everything as it was.
- **The database's shared memory.** pg_textsearch keeps there, for each Space searched, the words written since they last went into its
  index: they go in once some 550 passages of them have gathered, or when Postgres vacuums or analyzes the Space's table, as its own upkeep
  does. The base gives the database's container 512 MiB of it, where Kubernetes gives 64 MB: a volume in memory at `/dev/shm`, which takes
  of the node's memory what is used and no more. An installation that sets a memory limit on that container counts it in. And the base gives
  the extension a limit, `pg_textsearch.memory_limit=32MB` (`kubernetes/database.yaml`): past half of it, the extension lets go of one
  Space's words to keep another's, and reads them again from the disk. It counts less than it takes: where 300 Spaces, each keeping as many
  words as one can, were asked by 80 connections at once, the pools of the eight processes of the API that the pooler is sized for, it took
  some 380 MiB, and no search was refused for want of room. A search in 50 such Spaces, asked alone, took 0.26 s on a Mac, where with no
  limit it took 0.04.

  An installation that finds `could not resize shared memory segment` in the database's log has used it all: a search was refused, `503
  unavailable`, or the database ended every connection and started again; or a copy was being put back (section 6, "The database, put back").
  This patch in its kustomization gives more, by the volume's size alone, since a larger limit would fill it sooner; and on the base of a
  release up to 1.0.2, whose container has no such volume, it gives one. Then `kubectl apply -k <installation>`, or, while a copy is being
  put back, all but the core as section 6 applies it, which starts the database's pod anew:

  ```yaml
  patches:
    - target: { group: apps, version: v1, kind: StatefulSet, name: database }
      patch: |-
        kind: StatefulSet
        metadata: { name: database }
        spec:
          template:
            spec:
              containers: [{ name: postgres, volumeMounts: [{ name: shm, mountPath: /dev/shm }] }]
              volumes: [{ name: shm, emptyDir: { medium: Memory, sizeLimit: 1Gi } }]
  ```
- **An app's rate** is held by the process its project's requests reach: the front sends every request of one project to one API
  process, by its id as the core reads it, decoded, and a request of no project by its credential as the core reads it, consistently, so
  that an app's rate holds across the processes however a client spells them (`front.cfg`). A process knows nothing of what an app's
  bucket spent before its first request, which the front sends once the process is up: one it has not seen holds what refilled since,
  one request at least. So a process started again, or a third that takes part of the projects, gives no burst anew: an app that spent
  its burst at the process before takes its first request, then its rate, and its whole burst one window after, its burst over its rate
  (60 s up to 30 requests a minute; above, 1,800 s over its requests a minute, 3 s at 600). A process that has served nothing since its
  start, as in a quiet hour, counts so from the first request it serves: an app's burst there comes one window after that request, its
  rate at once. The masker's edge holds an app's rate for each subject so too, a masker started again. What remains: a project moved to
  a process already up -- one ended and the others taking its share -- or two fronts that disagree on the processes up, find a full
  bucket there, its burst taken twice in one window at most; the current credential's route names no project: an app's keys there are
  each held in their own key's process, the app's rate there up to as many times as the processes they reach, eight at most; and a
  credential's own classes are each process's, full at its start.
- **The network.** Each pod reaches the cluster's DNS and what it serves inside the namespace, and nothing else; outside the cluster,
  the core's two processes and the masker reach 443 alone, the model's address, the release's and the people's issuer among it, the
  database, the pooler and the front nothing (`kubernetes/network.yaml`). A rule of Kubernetes names no address by its host name: an
  installation that holds the masker's egress to the release's address alone puts an egress proxy, or its own firewall, on it. No pod
  mounts a service account's token. The masker's two runtimes run as its pod's sidecars and share its egress, which no network rule
  tells apart by container; their images keep their model libraries offline, with no telemetry (`images/ner/Dockerfile`,
  `images/judge/Dockerfile`).
- **The client's address.** The front passes none on: the authorization server's limit per address on `authorize` and the edge's
  limits per address see the front's, one for every client, and on a single host k3s's ServiceLB hands the front none either. The core
  and the edge take a client's address from its connection alone, and read no header and no PROXY line for it. The authorization
  endpoint, `/oauth/authorize`, limits each address to 10 requests at once and 10 a minute after that, before any client document is
  fetched (`services/core/src/oauth/addressLimits.ts`). Each API process keeps these buckets in its own memory, for 10,000 addresses at
  most: past them, a new address replaces the one used least recently only where that one's bucket is full again, and is refused
  otherwise. A request past its limit is answered 429 `rate_limited`, with `Retry-After`. Behind the base's front, everyone who
  authorizes an MCP host shares one bucket in each process.
- **The lines.** Each process writes one JSON line an event on its standard output, its `severity` a LogSeverity's name: the container's
  runtime keeps them, `kubectl logs` reads them, and an installation's log agent reads `severity` or is told to. A line holds
  `severity`; `message`, its event's code, never free text; `timestamp`; the request's trace id under `logging.googleapis.com/trace`; and
  the event's fields. A field is a code of a closed set, an id the product minted -- a job's, a key's, a session's, a document's, an
  audit line's --, a count, a duration, a flag, or a record of these. It never holds a request's path, query, header or body, a row's
  text, an error's message, a subject, a project's or a Space's id, a key, or an id a client chose; the masker's lines hold no span,
  value, tag, key or wrap either. A value of another kind is left out, and a code outside its set is written `unlisted`, each counted
  under the line's `refused`.
- **Who called.** An answer's line at the core, `http_answered`, says in `caller` whose request it answers, so that whoever runs the
  installation sees with which client each key calls before it goes to a release whose answers grow
  ([the SDKs' guide](../docs/guide/sdks.md#what-a-later-release-may-answer)): `client`, one of `genesysbrain-typescript`,
  `genesysbrain-python` and `gb`, and `release`, its numbers, `major`, `minor` and `patch`, with `dev` for a source between two releases,
  where the request's `User-Agent` is exactly one of these clients' own; and `key`, the id of the API key it called with. A line with a
  `key` and no `client` does not say why it names none: a client of 1.0.0, or of another making, says nothing of itself, and something on
  the way, such as a proxy, may have taken the header off or written its own. A `User-Agent` of any other form leaves nothing on the line,
  not a part of it, and no answer turns on it. A person's line, under a session, names the client and its release alone, never the session
  nor the person; and not even the client where its `outcome` names something by its id -- the job of a write, the key made, the session
  minted, the audit line of a reply in clear --, since the database ties that id to the person. A request refused before its key was found
  holding names no key -- a proof that does not verify, a key ended, a key past its own limit wherever that is counted before the key is
  read, on every route but a sealed body's --, nor does a poll of the feed answered from its cursor alone, which reads no key. The edge's
  lines name no caller: none of these clients calls the edge.
- **A request's trace, and the id its answer names.** Each request the core's listener takes gets a trace id minted as it arrives, 32
  lowercase hexadecimal digits, under `logging.googleapis.com/trace` on that request's lines; the masker's lines for the same request
  carry it too, sent on the channel as `gb-trace-id`. The edge gives each of its requests one of its own, and the core's lines of what the
  edge asked for it have theirs. **Every answer of the core's and of the edge's names its request**, in the header `GB-Request-Id`: `req_`
  and the first 24 digits of that trace id. So a refusal somebody reports with its id is found by the id's digits alone, `req_` left out,
  here those of `req_4f1c09d2a7b85e6310fc92de`:

  ```sh
  kubectl -n genesysbrain logs -l app.kubernetes.io/name=core-api --tail=-1 | grep -F 4f1c09d2a7b85e6310fc92de
  ```

  For an answer of the edge's, the masker's lines: `-l app.kubernetes.io/name=masker -c masker`. The SDKs give the id in their refusal as
  `requestId` (`request_id` in Python), `gb` prints it, and a refusal at an MCP server holds it. An answer that is the front's, as a 503 of
  its own, has none. A person's request, as `gb requests list` shows it, has an id of the same form, and is in the database, not on a line.
  The trace is never read from a client's or a balancer's header -- `traceparent`, `X-Cloud-Trace-Context` --, so a trace a proxy starts does
  not join these lines. An answer's line, `http_answered`, is ERROR for a 5xx, WARNING for a 4xx and INFO otherwise; a client gone before its
  answer gives `http_unanswered`, at NOTICE. A request that Node's own HTTP server answers before the listener reads it -- a 400 of its
  parser, a 408, a 431 -- has its line too, `http_answered` with the operation `no_route` and no method. The worker's lines carry no trace id:
  a write's 202 line names its job's id, and each attempt's `job_attempt_ended` names the same.
- **What the lines count.** A search's line counts in `modelCalls` the model requests its answer asked for, a step asked again for JSON
  as two; it leaves out the model client's second attempt after a failure, so the provider may receive more requests than the line
  says. The masker's line for each call it answers, `masker_call_answered`, counts what the call read -- a write's identities, the
  distinct writings of its names, its values, an identity step's nodes --, and writes no name, no value and no key. The core reads none
  of the masker's lines: an installation that ships them elsewhere ships counts the core never sees.
- **A listening that breaks.** A listening of the worker that loses its connection writes no line while it tries again, each try after
  a pause that doubles from 100 ms to 5 s (`packages/db/src/index.ts`); once the ingest queue's listening holds again, the worker writes
  `queue_listening` with `resumed`, which says a listening broke, not for how long. The watch's `worker.health` tells a worker that does
  not listen on each of its five channels.
- **The runtimes' silence.** The NER's and the judge's runtimes write nothing once they serve -- no access line, no warning, no
  traceback --, so no text they read reaches a log: from then on their standard output and error go nowhere. A runtime whose model does
  not load writes one plain line on its standard error, not a JSON line, and ends. Their state is read on their sockets alone, by the
  pod's probes and the watch's `ner.health` and `judge.health`.
- **The runtimes' sockets.** The masker reaches its NER and its judge on Unix sockets alone, never over a network, and writes clear text
  to a runtime before anything identifies it: the sockets' folder is the guard. Its start refuses, `ner_socket_refused` or
  `judge_socket_refused`, a socket path that is not absolute or passes 103 bytes; a folder that is not the masker's user's, or that its
  group or others can write; a parent folder up to the root owned by a user other than the masker's or root, or that its group or others
  can write without the sticky bit; and a file at the path that is not a socket of the masker's user
  (`services/masker/src/server/compose.ts`). The base's masker pod runs the masker and both runtimes as one user, its first step making
  `/run/masker/runtimes` that user's alone, mode 0700: a patch that runs these containers as other users keeps all three as one user who
  owns that folder.
- **The certificates.** Each process reads its certificates at its start: a renewed one, the front's or the edge's, its file written in
  the installation's folder, is taken by `kubectl apply -k <installation>`, which names the Secret by a digest of its files and so starts
  again the pods that read it.
- **The limits as declared.** A request to the core is answered within 100 s, the core's keep-alive 5 s, its headers 16 KiB; the front's
  timeouts stand past them, and it passes those 16 KiB within 101 header lines, past which it answers 400. The front holds each API
  process to 1,016 connections at once, the core's own bound of 1,024 less room for the kubelet's two probes, the front's health check,
  which reads `GET /v1/masker/certificates`, and connections closing; a request past that waits in the front for up to 5 s. It closes its
  connection to the core after each answer.
- **The edge's limits**, kept in the masker's memory. Before it asks the core anything, each client address gets 120 requests a minute
  with a burst of 30, and all addresses together 6,000 a minute with a burst of 600. Once the core names the caller, the caller's subject
  gets 120 a minute with a burst of 30, for the REST edge's writes and searches, and each MCP host a bucket of its own for every call, at
  the same rate unless an administrator set a rate on the host's app. A request for an answer or its reasoning also takes a token from a
  bucket of 12 a minute with a burst of 10. Past a rate the edge answers 429 `rate_limited`, with `Retry-After`. Its tables hold 10,000
  addresses and 10,000 subjects: a new key past them is refused, never let through, with 503 `unavailable` and `Retry-After` 5. An MCP
  host's tool call answers either refusal in its result instead, once the core has named its caller: `isError`, with HTTP 200
  ([The hosted server](../docs/guide/mcp.md#the-hosted-server)). One address holds 64 connections at most, and the listener 1,024: a
  connection past either is closed at once. A connection's first request is due within 10 s of its accept, its TLS handshake included;
  headers take 10 s and 16 KiB at most, keep-alive lasts 5 s, and a body 256 KiB at most. The edge's deadline is 25 s, or 115 s for a
  request that asks for an answer.
- **The deletions and the upkeep.** A Space's or a project's deletion runs in steps, each a transaction under the core's 20 s statement
  bound -- a document a step, then a table's rows 1,000 at a time --: a step past it is rolled back alone and taken again after its
  pause, so one document whose own deletion runs past 20 s holds its Space's deletion at each try. The upkeep after a deletion or an
  erasure -- a Space's index rebuilt, its partitions vacuumed -- runs on a connection of its own, each statement bounded at 15 minutes
  and each wait for a lock at 5 s: a lock held puts a table off, and a statement cut short is put off and tried again, so a VACUUM whose
  own work runs past 15 minutes is put off at each pass and never done. The rebuild of an index that may hold an account or an end user
  (section 9, "What a deletion leaves in the database's pages") has no bound on its run, and 15 minutes on each wait, or one minute on
  `core.memories` and `core.passages`. A person's erasure that touched a Space waits for its upkeep: a Space whose rebuild takes longer
  holds its erasure, and so do the rebuilds asked before it, which the watch's `deletions.erasures`, where it runs, tells after an hour. An
  erasure whose worker stops is taken over by another after its lease, 30 minutes (section 11, "Work put off"). The making of a Space waits
  for the upkeep of either of those two tables that is under way, and goes before the next: a vacuum gives way to it within a second, or
  within 8 s where it has given way before, and a rebuild is waited for to its end. Where one rebuild outlasts the request, 20 s, the making
  is refused, 503. A vacuum that gave way is taken again after its pause: one that lasts more than 8 s comes to its end where no Space is
  made meanwhile.
- **A person's bar.** Disabling a person at the issuer stops her next sign-in, not what she holds: a session lives to its end, an hour at
  most, and an API key to its own, 90 days unless its issuer set another, a year at most, and no request asks the issuer. When a person
  leaves, or her account is compromised, the operator bars her subject, the issuer's name for her:
  `./tools/bar-subject <subject> --operator <name>`. No operation of the API or the CLI bars a subject, and the images do not hold the
  command: it runs from a clone of the source at the installation's release, its packages installed (`npm ci`), with `DATABASE_URL` naming
  the installation's database as a role that writes the schema `core`, as `svc_core` does. The database takes connections from the pooler
  and from pods labelled `genesysbrain/database-client: "true"` alone (`kubernetes/network.yaml`). In one transaction, behind the subject's
  lock, the command writes her barrier; revokes every session of hers and every API key she holds, in every project, each project's audit
  line naming the operator; closes every refresh family of her MCP hosts; and raises her logout epoch, so that a sign-in or an MCP host's
  authorization begun before the bar mints nothing (`services/core/src/operator/barSubject.ts`). An edge credential ends with the session or
  the family it comes from. It asks the issuer nothing: the barrier refuses every new session whatever the issuer holds, 401 with
  `subject_barred` on the core's line, and her MCP hosts' refresh is refused. It then reads her account again and prints one JSON line: it
  exits 0 only when the barrier stands and nothing is left live or open, 1 otherwise, and 2 for a call it cannot run -- no subject or
  operator, no `DATABASE_URL`, or a subject no row can hold. No command lifts a bar.
- **Their zone and their Node.** The core's processes and the masker refuse to start in any time zone but UTC: the core's line is
  `core_start_refused`, its setting `TZ`, its reason `not_utc`; the masker's names `process_zone`. The images and the manifests set
  `TZ=UTC`, and a process started any other way is given it. The core's and the masker's processes read Unicode 17.0, and check their
  runtime as they load, before any text is read: a process whose Node reports a Unicode older than 17.0, or a later one that reads a
  character of 17.0 otherwise, ends at its start, before it writes any line, with `UnicodeRuntimeRefused` on its standard error
  (`packages/gbtag/src/unicode.ts`). The images pin Node 24.24.0, which passes it; a process run on another Node may not.

Which keys may still call from an older release: each key by the client and the release its requests said, or alone where they named none,
and how many, in the log file each of the core's pods writes now, all that `kubectl logs` reads -- the kubelet begins another at 10 MiB
unless told otherwise --; where an agent keeps the lines, the same filter reads them there:

```sh
kubectl -n genesysbrain logs -l app.kubernetes.io/name=core-api --tail=-1 |
  grep -o '"caller":{.*"key":"key_[0-9a-f]*"}' | sort | uniq -c
```

## 8. The rehearsal

`./tools/rehearse` runs a customer's whole journey on an installed system, from outside, through every door: every command of the CLI, the
TypeScript and the Python SDKs, the local MCP, the hosted MCP and the edge's REST. People sign in through the issuer; a project, its
Spaces, apps and keys are made; the masking profile is read, changed by an administrator and refused to anyone else; documents in English,
German and Spanish go through their three stages and are read back; searches and turns answer resting on their sources; the clear comes
only where it is asked and allowed, with its audit lines; the agents declare a type, write typed records, hand one over and copy between
Spaces; a refusal of each kind a caller can bring about is checked and its next step taken; documents, a Space, a key and an app are
deleted; a person named in a document and an account are erased. Each step checks what the customer got, never only that a request answered
(`tools/rehearsal/journey.ts`). It is run on the real models, under two caps, and takes away what it made, all but what the product keeps
of any deletion, which the section's end says. This section is the whole of it, from a clean start to a clean end.

**What it needs first.**

- **An installation no one else uses, with no work pending**, its release configured (`masker.env`, section 4). While the rehearsal's
  counter stands at the models' addresses, it sends on the run's calls alone and refuses any other as lasting: a document another caller
  sends then ends failed, and a counter that refused a call before its run is not the run's to open.
- **Keycloak as the people's issuer**: a realm whose address ends in `/realms/<realm>`, below a prefix of its proxy's or none, its own login
  form asking a name and a password and nothing more, a second factor among it. No other issuer is supported: the run makes its people
  through Keycloak's admin interface, and signs them in through Keycloak's own login form (`tools/rehearsal/issuer.ts`). The realm is
  section 1's, as `tools/idp/apply.ts` makes it with the core's origin in `GENESYSBRAIN_IDP_CORE_ORIGIN`; and in it, beside the core's
  client and the app's, a confidential client of the rehearsal's, which makes the run's people and removes them: no flow of its own, a
  service account, for that account `manage-users` of `realm-management` alone, and `kc-admin-api` among its default client scopes where the
  realm has it, as the core's client has both (section 1).
- **Its MCP host's client document**, which the core fetches at every authorization, on no redirect and as `application/json`: served by the
  operator at an https address that is on the public internet, its certificate one the core trusts, `client_id` that address as it is
  written: `{"client_id":"<its address>","client_name":"GenesysBrain rehearsal","redirect_uris":["http://127.0.0.1/callback"]}`.
- **The machine it runs on**: Node 24 and the repository with its packages (`npm ci`), at the release whose clients it rehearses; the Python
  SDK's environment (`uv sync --frozen` in `packages/anchor/python`); `kubectl` on the installation's cluster; and a keychain the CLI keeps
  a session in, the system's, or on macOS one the run makes and deletes. On Linux the system's keychain is the Secret Service, which the CLI
  reaches through libsecret's `secret-tool`, the secret written on its standard input: where `secret-tool` is not installed there is no
  keychain, a store refused `keychain_unavailable`, and a store the Secret Service does not take is `keychain_failed`. So the run's machine
  needs `secret-tool`, and a Secret Service that takes the item. The run keeps one session in that keychain, rotates its key there and logs
  it out, and the keychain's tool must answer each of the CLI's calls by itself within the CLI's bound ([The
  CLI](../docs/guide/cli.md#signing-in-and-the-administrators-session)): the run unlocks its own keychain on macOS as it makes it, and a
  Secret Service's collection that asks a person is unlocked before the run. A server with no desktop starts one for the run alone, unlocked
  with an empty password, from the packages `libsecret-tools` and `gnome-keyring`: `dbus-run-session -- sh -c 'printf "\n" |
  gnome-keyring-daemon --unlock --components=secrets > /dev/null && sleep 1 && ./tools/rehearse'`.

**The counter, on.** `deploy/rehearsal/` is a component that puts a relay at the three addresses the product calls a model at: the core's, the
masker's, the release's (`tools/rehearsal/counter.ts`). It counts each call and sends it on as it came; it refuses, before it leaves, one
past a cap, and every one after a call that failed. It starts closed, sending nothing; one run opens it, once; it sends on while that run
reads it, 15 s from a reading at the most, and nothing after its end. An overlay in a folder of its own beside the installation's puts it
on; `example/rehearsal/` is one to copy. Its kustomization names the installation's folder; `counter.env`, the provider's addresses, as
`core.env` and `masker.env` give them, and the most any run may spend. The counter's certificate is made there, and is the first of what
the three processes trust meanwhile, in the place of their own `NODE_EXTRA_CA_CERTS`, and the counter with them:

```sh
REHEARSAL=$INSTALLATION-rehearsal
cp -R "$SOURCE/deploy/example/rehearsal" "$REHEARSAL" && cd "$REHEARSAL"
umask 077 && install -d -m 0700 secrets
openssl ecparam -name prime256v1 -genkey -noout -out secrets/tls.key
openssl req -new -key secrets/tls.key -subj "/CN=rehearsal-counter" -out secrets/tls.csr
printf 'subjectAltName=DNS:rehearsal-counter\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n' > secrets/tls.ext
openssl x509 -req -in secrets/tls.csr -signkey secrets/tls.key -sha256 -days 30 -extfile secrets/tls.ext -out secrets/tls.pem
cp secrets/tls.pem authorities.pem   # after it, each authority the installation's own NODE_EXTRA_CA_CERTS holds, where it sets one
```

Its names filled, it is applied, and each process asked where its calls go: a connection to each address it was given and no request, so
that nothing is counted. Four lines, each of which must end in `the counter`; the asking stops at the first process with one that does not:

```sh
kubectl apply -k "$REHEARSAL"
for r in deployment/rehearsal-counter deployment/core-api deployment/core-worker statefulset/masker; do
  kubectl -n genesysbrain rollout status $r --timeout=600s
done
for r in deployment/core-api deployment/core-worker statefulset/masker; do
  kubectl -n genesysbrain exec -i $r -- node --input-type=module < "$SOURCE/deploy/rehearsal/through.mjs" || break
done
```

The counter's control listens on its pod's loopback, where no policy lets anyone in: a port-forward, in a shell of its own, brings it to the
machine of the run for as long as the run lasts:

```sh
kubectl -n genesysbrain port-forward deployment/rehearsal-counter 9090:9090
```

**The audits' reader.** No operation lists the audits: the operator gives the run a program that does. The run starts it with a project's id,
its one argument, and reads what it prints, a JSON object a line: each row of `core.audit_logs` whose action is `served_in_clear` and each
of `core.release_audits`, that project's alone, by their `occurred_at` and then their `id`, every column under its own name and the table's,
`audit_logs` or `release_audits`, under `table`. `example/rehearsal/audits.sh` is one, for the base's database, through the `kubectl` the
operator's shell finds and its context. It signs in as a role that reads those two tables and nothing else and whose transactions write
nothing, made for the rehearsal:

```sh
kubectl -n genesysbrain exec -i database-0 -c postgres -- psql -U postgres -d genesysbrain -v ON_ERROR_STOP=1 < "$REHEARSAL/audits-role.sql"
```

Where the role is there already it stops at `role "rehearsal_audits" already exists`, and changes nothing. An earlier rehearsal's serves as it
is; one made for a copy put back (section 6) is dropped first, as this section's end drops it.

**The run's settings**, all from its environment, every path absolute; one that is missing or of another form is refused by its name, with
every other such, before anything is made:

| Setting | What it is |
|---|---|
| `GENESYSBRAIN_REHEARSAL_CORE`, `GENESYSBRAIN_REHEARSAL_EDGE` | the core's and the hosted MCP's https origins, as clients reach them, no path |
| `GENESYSBRAIN_REHEARSAL_ENVIRONMENT`, `GENESYSBRAIN_REHEARSAL_ANCHOR` | the masker's certificates' environment, `prod`, `staging` or `dev`, and the anchor's JSON file, which clients take by `--anchor` |
| `GENESYSBRAIN_REHEARSAL_CA` | a PEM file of the authorities the installation's names are trusted by, where the system's are not enough: the Node clients take it beside their own roots, the Python SDK in place of its store. Unset for an installation of public names |
| `GENESYSBRAIN_REHEARSAL_HOSTS` | the addresses of the installation's names where no DNS holds them yet, as curl's `--resolve` takes them without the port: `name=address` pairs, separated by commas, each address an IPv4 or IPv6 one. The run's own requests, the CLI, the local MCP, the browser and the Python SDK reach those names, and those alone, at those addresses, each still under its name for TLS; the machine's hosts file stays as it is. Unset where DNS holds them |
| `GENESYSBRAIN_REHEARSAL_ISSUER`, `GENESYSBRAIN_REHEARSAL_APP_CLIENT` | the realm's https address, ending in `/realms/<realm>`, and the public client people sign in at |
| `GENESYSBRAIN_REHEARSAL_ISSUER_CLIENT`, `GENESYSBRAIN_REHEARSAL_ISSUER_SECRET_FILE` | the rehearsal's client in that realm, and the file of its secret, the runner's alone (0600) |
| `GENESYSBRAIN_REHEARSAL_MCP_CLIENT` | the https address of the MCP host's client document |
| `GENESYSBRAIN_REHEARSAL_COUNTER` | the counter's control, an origin with no path: `http://127.0.0.1:9090` through the port-forward; plain http is taken on the loopback alone |
| `GENESYSBRAIN_REHEARSAL_CAP_MODEL`, `GENESYSBRAIN_REHEARSAL_CAP_VECTORS` | the most calls to the models and the most requests of vectors the run may make, whole numbers; the counter's own hold where they are lower. Caps under what a run spends at the least (`LEAST`, `tools/rehearsal/environment.ts`) are refused, the run's and the counter's alike |
| `GENESYSBRAIN_REHEARSAL_PYTHON` | the Python SDK's interpreter: `.venv/bin/python` of `packages/anchor/python`, once `uv sync` has made it |
| `GENESYSBRAIN_REHEARSAL_AUDIT` | the audits' reader, a file its user may run |
| `GENESYSBRAIN_REHEARSAL_OUT` | the folder of the report, which does not exist yet |

**The run.** `./tools/rehearse` prints a line as each step ends -- `passed` or `FAILED`, its time, its calls, its checks --, then the outcome
with what was spent of the two caps and where the report is, and a line for each thing it could not remove. It exits 0 where every step and
every check passed and nothing is left, 1 otherwise, 2 on settings it cannot use. `report.json` and `report.md` hold every check with what
was seen, what the surface declares held against what the run reached, the kinds of refusal no caller can bring about, and the clean-up.
They name the release the installation says it runs (`info.version` of what its core and its edge serve), and say its build is unknown,
since nothing it answers names the commit its images were built from: the images' tag is the operator's to add.
Each run needs a counter started for it: before another, the counter is started again, the port-forward with it, and a new folder named.

```sh
kubectl -n genesysbrain rollout restart deployment/rehearsal-counter
kubectl -n genesysbrain rollout status deployment/rehearsal-counter --timeout=120s
```

**A run that was cut short.** A first signal (Ctrl-C) stops the run's calls, its clean-up and its report still made; a second ends it at
once. What a run makes outside itself is in its folder's `ledger.json` before it is made: `./tools/rehearse --clean-up`, under the same
settings, its folder the one of the run that was killed, or of one whose own clean-up left something, removes what is left of it -- its
projects, deleted by their owner; every session of its people's, and them at the issuer; its keychain and its files -- and exits 0 only
where nothing stays, naming what does. A person whose sessions could not be ended stays too, as only a sign-in of hers ends them. It calls
no model.

**The counter, off.** The installation's own folder, applied again, takes the three addresses back, as none of its settings was changed. What
the rehearsal brought has the label `genesysbrain/rehearsal`, and so have the revisions Kubernetes keeps of the three it changed, which a
rollback would start again: they go by it, once the three run on the installation's own. Then the audits' role goes:

```sh
kubectl apply -k "$INSTALLATION"
for r in deployment/core-api deployment/core-worker statefulset/masker; do
  kubectl -n genesysbrain rollout status $r --timeout=600s
done
kubectl -n genesysbrain delete deployment,service,networkpolicy,replicaset,controllerrevision,configmap,secret \
  -l genesysbrain/rehearsal=true --ignore-not-found
kubectl -n genesysbrain wait --for=delete pod -l genesysbrain/rehearsal=true --timeout=120s
kubectl -n genesysbrain exec database-0 -c postgres -- psql -U postgres -d genesysbrain -1 \
  -c 'DROP OWNED BY rehearsal_audits' -c 'DROP ROLE rehearsal_audits'
"$SOURCE/tools/rehearsal-left" <the kubectl context>
```

The last command is the check that nothing is left: it reads every object of the namespace, the kept revisions and what each names among
them, a Secret by its name and its labels alone, and prints each that says the rehearsal's name anywhere or runs on one that does. It exits 0
where there is none, 1 where there is one, 2 where it could not read the cluster; an object still on its way out is gone at the next reading.
The overlay's folder, the rehearsal's client at the issuer and its client document are the operator's to remove.

**What stays** is what the product keeps past any project deleted and any account closed: the audit's lines of the deletions and of the
releases, to their term, a year or more; and for good, under the subjects of the run's people, whom the run removes from the issuer, the
receipts of the projects and the Spaces they made -- the creator and the digest of the creation's key, kept past those rows so that the
key asked again is answered 422 and makes nothing again (`core.creation_receipts`) -- and the epochs that closed their sessions.

## 9. What an installation holds, and its copies

**What it holds**, and how each part comes back after a loss:

| Part | Where | Its copy |
|---|---|---|
| The product's data: projects, Spaces, documents, records, people and their keys, deletions, the feed's tickets | the database's volume | its log archived as Postgres writes it, a commit off the machine within five minutes while the place answers, measured and alerted (below); a whole copy a day; restored to any point of the days kept (section 10) |
| The installation's folder: its kustomization, settings and secrets -- the database's and the pooler's passwords, the core's addresses and keys, the channel's and the edge's identities, the masker's anchor, certificates and custody's backup | the operator's folder (section 4) | its tar, copied by the operator after each change of it and after each upgrade, under the version the database runs; never in it: the model provider's key and the release's, the masker's secrets document, the copies' key, any private key in JWK, and the files the settings' list names (below) |
| The masker's custody | its secrets document, in the folder | its backup (`gbbackup/1`) alone, in the folder's copy, opened by the recovery key, which stays with the root's owner, off the installation; a recovery key lost while the masker lives, the same ring sealed again to a new one (section 10) |
| An issuer in the cluster: its database, and its folder -- its manifests and secrets | its own volume; a folder of the operator's | its database as the product's, archived and copied whole, restored whole; its folder's tar as the installation's, to its own place (section 10) |
| The images and the models' weights within them | the host's store or a registry | none: built again from the source at the version the restore's plan names (section 3, and section 10, step 1) |
| The judge's cache, the masker's books | the masker's volume, its memory | none: made again at its start |
| The model provider's key, the recovery key, the copies' key, the place's settings and its reading credentials | with their holders, off the machine | none: each holder places it again (section 10) |

**The audit's lines.** The project's audit log, `core.audit_logs`, holds who acted, the act and when, and a state for some acts alone: a
change of the project's policy -- an exit or a release switch, an MCP host's approval -- or of its masking profile, the state before and
after; an app's removal, the level and, an MCP host's, the approval it had; a request served in clear, what it served counted. No other
act keeps a state, an app's update among them, its level's change too. `core.release_audits` holds the names a release showed, by their
tags, and to whom, where the clear went, the destination, and the project's incarnation. No operation of the API lists them: the operator
reads them, and answers a person's request for access to her data from them. A person's erasure reads the releases' lines that hold her
tags, to keep in its record the destinations her names were shown to, by day, which `getErasureRecipients` answers; and it writes
`[REDACTED]` in the place of her tags in those lines, and of her identities' ids in the audit lines of a link or a veto. An audit line is
kept a year from its writing; a change of a project's policy or masking profile, and an app's removal, keep theirs as long as their
project, whose deletion takes them; a release's line keeps its own term (section 4, "The release's destination"). The worker's
upkeep deletes every line past its term -- the audit log's, the releases' and the deletions' --, a batch at a time, the oldest first
(`services/core/src/repositories/auditSweep.ts`); a sweep that fails writes `audit_sweep_failed`, and the next tries again. A line's time is
the database server's clock when it writes the line.

**The copies are optional.** An installation that names no place for copies makes none, and runs as without them; it gives up any
return of its data after a lost volume or host, and keeps only what its operator keeps. To turn them on: a place, a key, then the
component.

- **A place**: a bucket of any store that speaks S3's protocol -- its endpoint of https, its region, a credentials file (AWS's form,
  its `[default]` profile or the one `GENESYSBRAIN_COPIES_S3_PROFILE` names), the store's own authority where its certificate is not
  under Node's roots (`GENESYSBRAIN_COPIES_S3_CA_FILE`), path-style addressing where it asks it -- or a folder the host mounts, another
  disk or a NAS (below). A bucket's credentials may read, write, list and delete under its prefix -- read too, since the archive first
  asks whether a log file is held, a HEAD, which S3 authorizes as a read --; a restore's may read and list alone. The place's settings
  and a reading credentials file are kept off the machine too, with the keys: a restore starts from them (section 10).
- **A folder**, where the place is one: made on the host -- each host the database's pod and the restore's Job may run on -- for the
  database's user alone, `install -d -o 999 -g 999 -m 0700 <the host's folder>`: the copies' containers run as 999, and a folder of the
  host's keeps in a pod the owner and the mode it has on the host. The ConfigMap `copies` names it, `GENESYSBRAIN_COPIES_HOST_FOLDER`,
  beside the place, `GENESYSBRAIN_COPIES_PLACE`, the path the pods see it at: the host's own, most simply, so that a command on the host
  names the place as the pods do (`example/copies.env`). It is a path whose parent folders let user 999 through in the containers, as their
  image's `/root` does not: where the host keeps the copies under `/root`, the place is another path, such as `/copies`, and the host's
  folder is mounted there. Nothing makes the folder: the database's pod waits until it is there. On a NAS, the host mounts the share at its
  start, a line of its `/etc/fstab` (over NFS `hard`, as by default: a write waits for a server that stops rather than failing halfway), and
  the host's folder is one made inside the share, owned by 999 there -- by the NAS's own tools where the share maps the host's root to
  another user --, never the mount point: where the share is not mounted the folder is not there, and the database waits rather than writing
  its copies on the host's own disk. The folder is so part of the database's start: a share away at a host's start, or at a pod's, holds the
  database -- and the product with it -- until it is back, where a bucket that does not answer stops the copies alone.
- **A key**, made on the machine in a folder of its own, `install -d -m 0700 <installation>/secrets/copies`: `openssl genpkey -algorithm
  X25519 -out <installation>/secrets/copies/copies-key` (OpenSSL 3), its recipient `openssl pkey -in
  <installation>/secrets/copies/copies-key -pubout -out <installation>/secrets/copies/recipient`. The pods hold the recipient alone: a copy
  is made for it and read by the key alone. The key's owner keeps a copy of it off the machine; without it no copy says anything, to anyone.
- **The component**: the installation's kustomization names `../<source>/deploy/copies` among its `components` -- for a folder,
  `../<source>/deploy/copies-to-folder` in its place, which takes it whole, mounts the host's folder at the place's path into the
  database's container and the copies' sidecar, and opens no way out to a store --, a ConfigMap `copies` of its settings
  (`example/copies.env`) and a Secret `copies` of `recipient` and, for a bucket, `credentials` and, where it has one, `ca`. The sidecar
  keeps the folder command's outcome, the prune's and where its measure of the five minutes starts in a folder of its own, in memory
  (`/run/copies/state`, `GENESYSBRAIN_COPIES_STATE_FOLDER`), which outlasts its restarts and not its pod's: after the pod's, the folder's
  status is the place's newest whole copy's, the prune's is empty until the next prune, and the measure a lower bound for a while
  (below). It says the version it runs, the database image's (`GENESYSBRAIN_VERSION`, given at the image's build, section 3), and holds
  the folder's copy to it.
- **An issuer in the cluster** (section 1), its database on the installation's database image, is copied the same way, to a place of
  its own -- another prefix of the bucket, or another folder --, so that each place holds one database's series: its StatefulSet given,
  by the issuer's own manifests, what `copies/database.yaml` gives the database's -- the archive's three settings, the step that copies
  the files, the sidecar with its state folder, and for a folder its mount (`copies-to-folder/database.yaml`) --, and a ConfigMap and a
  Secret `copies` in its namespace; its status read by the watch beside the product's.
  Its folder goes to the same place after each change of it, as the installation's, through its database's pod: `tar -C <its folder>
  -cf - . | kubectl -n <its namespace> exec -i <its database's pod> -c copies -- node /opt/genesysbrain/tools/copies/main.ts folder`.

**The ways out.** The network policies open 443 outside the cluster to the store (`copies/network.yaml`, and while a restore runs the
second rule of `restore/network.yaml`) and 587 and 465 to the mail server (`alerts/network.yaml`, section 11). A store or a mail
server on another port -- an in-house store on 9000, a relay on 25 or 2525 -- needs its port opened by a patch of the policy in the
installation's kustomization; while a restore runs, of `restore-out`'s second rule too (`/spec/egress/1/ports/-`):

```yaml
patches:
  - target: { group: networking.k8s.io, version: v1, kind: NetworkPolicy, name: database-copies-out }
    patch: |-
      - { op: add, path: /spec/egress/0/ports/-, value: { port: 9000 } }
  - target: { group: networking.k8s.io, version: v1, kind: NetworkPolicy, name: watch-mail-out }
    patch: |-
      - { op: add, path: /spec/egress/0/ports/-, value: { port: 2525 } }
```

Each copy is compressed -- a record, below, is not --, then encrypted for the recipient on the machine, in the age format of version 1
(X25519, ChaCha20-Poly1305 in chunks of 64 KiB, each authenticated, the last marked): the store never holds a readable byte, and a copy
cut short or changed is refused. A restore reads each copy to its end: the folder's into a private folder beside its target, published
only whole; a whole copy into its data folder as it reads it, so that one refused at its end leaves that folder written in part, emptied
before the step is run again (section 10), the data step emptying its scratch folder itself. Sealed, a copy is not signed: the recipient
is public, and whoever can write the bucket could put in a copy's place another sealed for it, or an older one back, which a restore would
take for the copy. So the bucket keeps its objects' versions, or locks them (its store's object lock), a copy put over keeping its own
bytes there; and the writer's credentials stay on the machine. Their names say what each is and nothing of what it holds:

```
<series>/wal/<log file>                                    each file of the log, as Postgres archives it
<series>/base/<start>-<first log file>/data, then /done    the whole copy, by pg_basebackup on the pod's loopback, and its record
folder/<time>-<version>/data, then /done                   the installation's folder, its time to the millisecond, and its record
```

A copy is whole with both its objects of one name, its record put after its archive: an archive alone is a copy under way, or one that
stopped; a record alone, one whose archive went. Each of these is an orphan -- a record alone at once, an archive alone a day after its
copy began --, which the sidecar says (`copies_orphans`) and the watch alerts (section 11); the days kept take it a day after its copy
began, and a whole copy's record alone makes a whole copy due at once.

The series is the cluster's system identifier: a cluster made again starts a series of its own -- the one the restore's data step loads into
among them --, and one restored whole keeps its series, on a timeline of its own. The sidecar reads the series at each turn, every ten
minutes, and starts `pg_basebackup` only for a whole copy due: where the series holds none, its newest is a day old, or was taken on another
timeline than the server's -- a whole restore's, whose history the sidecar archives at its first turn, so that a restore after it follows
that timeline. At an installation's first start its first turn may come before the database answers: it says so (`copies_turn_failed`), the
watch alerts `copies.<name>.whole`, and the next turn, ten minutes on, takes the copy. It keeps the days (`GENESYSBRAIN_COPIES_KEPT_DAYS`,
30), a whole copy judged by when it was done, as a restore picks one: a whole copy done before them goes once a newer one done before them
holds what restores the window's first point, and the log before it; a series that wrote nothing in them goes whole. A series that holds a
file older than them and no whole copy done before their border loses nothing: it is held back (`copies_prune_held_back`, and in the
status), until a whole copy's record is older than the border -- where the series holds none, one is taken now (`main.ts whole`), and the
span before it cannot be restored. Of the folder's copies, each goes with both its objects, the newest whole one before the border kept. The
prune takes away the names the copies give alone, never another file of the place: still, a place is best given to the copies alone.

A bucket that keeps versions -- as the copies' lack of a signature asks, above -- keeps a deleted copy's bytes until its own rule for
noncurrent versions takes them (S3's `NoncurrentVersionExpiration`): a datum deleted from the product then lives in the copies for the
copies' days and up to a day more -- until the first whole copy taken after its deletion is older than them, longer while its series is
held back --, plus the versions' days. The bucket's owner sets that rule, some days long enough to see a copy put over and take it back: a
restore's reading credentials need no right on it. Another rule of the bucket's lifecycle ends the multipart uploads left incomplete some
days after they began, longer than a whole copy takes (`AbortIncompleteMultipartUpload`): a copy cut in its middle, its program killed or
its host stopped, leaves its upload's parts, which no listing of the copies shows and the store keeps until such a rule takes them. In a
folder place, a copy is written to a `.part` file beside its name and renamed once whole (`tools/copies/place.ts`): one cut so leaves that
file, which no listing of the copies shows and no prune takes, its sealed bytes in the place until the operator removes it. A sidecar told
to end in the middle of a whole copy leaves neither, where the place answers it within 10 s; a bucket that answers it by a refusal to give
the upload up keeps the parts until that rule takes them.

**What a deletion leaves in the database's pages.** After a deletion or an erasure, the upkeep runs `VACUUM (FREEZE, INDEX_CLEANUP ON,
ANALYZE)` on each table and each Space it touched. Once it has run, no row version or index entry of what the deletion took is left for
a query to reach, and no statistic of the database holds a value a person, a client or a model wrote: those columns are sampled by no
ANALYZE, nor is one that holds who wrote it, an account or an app's end user (`services/core/src/schema/columns.ts`). A table or a Space's
partition a deletion emptied keeps the statistics of its other columns -- the product's own ids, digests, counts, instants -- until an ANALYZE
samples it with a row in it, since one of an empty table writes none; the two partitioned parents, `core.passage_lexicon` and
`core.record_vectors`, have statistics only where an operator runs ANALYZE on the parent, which autovacuum never does. The database's
pages keep a deleted entry's bytes until they are written over, and so do the copies taken of them.

A btree index's inner pages and the bounds of its leaves copy keys of its entries, and no VACUUM takes them: only a rebuild does
(`REINDEX INDEX CONCURRENTLY`), which no read and no write waits for. After any deletion the upkeep rebuilds so the index of the words of each
Space it touched. Where an erasure took an account, or a deletion an app's end user or a project, whose end users go with it, it rebuilds each
index whose key may hold whoever wrote, of the tables that deletion took rows from, one index at a time and in rounds, one a day at the most:
a round begins at the first such deletion, or a day after the last one began, once the vacuum of those tables is asked for, and serves every
such deletion by then.

So **the identifier of an erased account, or of a deleted end user, may stay in an index's file for a day, and for as long as a round
lasts**, where no query reads it. It stays longer only while the round cannot go on: a transaction left open that holds a snapshot or one of
those tables, a `pg_dump`'s too, puts the rebuilds off until it ends (section 11, "Work put off"). A person's name may stay there as well where
the name of a record type held it in clear, which their erasure changes to `redacted_<n>`, and no round takes it. Once an erasure has named a
type so, this does:

```sh
kubectl -n genesysbrain exec database-0 -c postgres -- psql -U postgres -d genesysbrain -c "REINDEX INDEX CONCURRENTLY core.memories_memory_type_idx" \
  -c "REINDEX INDEX CONCURRENTLY core.record_types_pk" -c "REINDEX INDEX CONCURRENTLY core.vocabulary_units_type_uq"
```

A rebuild needs room for the new index, for its sorting and for its log, which stays on the database's volume until the archive takes it: of
an index of 334 MB tried, 489 MB in all. Keep free one and a half times the size of the largest, which this prints first.

```sh
kubectl -n genesysbrain exec database-0 -c postgres -- psql -U postgres -d genesysbrain -Atc "SELECT indexrelid::regclass, pg_size_pretty(pg_relation_size(indexrelid))
  FROM pg_index WHERE indrelid IN (SELECT oid FROM pg_class WHERE relnamespace = 'core'::regnamespace)
  ORDER BY pg_relation_size(indexrelid) DESC LIMIT 5"
```

A rebuild cut short, its server ended, the disk filled, or a transaction begun since still there past its wait, leaves beside the index
another, by its name with `_ccnew` or `_ccold` after it. It serves no read, and may hold what the index did; the writes go on. The upkeep
takes it away by itself before the next rebuild on its table, which it begins again at its next try. A drop wants the table with nobody at
it: it waits half a second at the most, whoever comes meanwhile waiting behind it, and where the table was never free it is tried again
after its pause. On a table whose transactions leave it no such moment it stays until they do: `work_put_off` says so at each try,
`upkeep_index`, `lock_held`.

The upkeep's first run after a table's or a Space's writes freezes every page those writes left unfrozen, writing
about as much WAL as those pages hold, which the archive copies as any WAL and which stays on the database's volume until the archive
takes it; later runs skip those pages until they are written again.

**The five minutes.** The log is archived at each file Postgres fills and at least every 240 s (`archive_timeout`,
`copies/database.yaml`: the owner's five minutes less one for the file's sending, a default an installation may change). The five
minutes are an objective with an alarm, never a stop: the database takes writes whether the place answers or not. The sidecar reads the
server every 10 s and says since when the database holds a commit the place lacks, and its age (its status's `unprotected`), the end of
the log the place holds read as the server's last archived file or the newest one it marks done (`pg_wal/archive_status`). Commits alone
count -- a transaction that wrote and ended, an abort counted as one --, each from the reading before the one that first sees it ended, so
up to one reading early, never late as of a reading -- a commit made since the last reading is told at the next, 10 s at most after it --,
its file's closing and its sending counted; log no commit wrote, a checkpoint's or the server's own, counts none. A commit whose reading
comes past its file's switch counts until the place holds that file, where the next file's head, read in `pg_wal`, ends no transaction
before that reading. It counts until the place holds the next file too where that head opens with the rest of a record, as after a file
filled rather than switched, or holds more than 1 MiB of log before the reading; where the server has not yet flushed the head that far,
until a later reading finds it flushed.
The watch alerts at its first round past 300 s (`copies.<name>.unprotected`, section 11), a round each 60 s by default
(`GENESYSBRAIN_WATCH_EVERY_SECONDS`), so within a round of the five minutes passing. The margin, measured: with `archive_timeout` 240 s a
commit waits for its file's closing up to 240 s, plus its sending; end to end, with a store double on the loopback, 237.4 s at most over
141 commits in two runs, a margin of 62.6 s; with a bucket across the internet, 232.3 s at most over 35 commits in a run of 15 minutes, the
age the sidecar told 248 s at most, a margin of 52 s as the watch reads it. An installation reads its own in its watch's status, where
section 11 reads its checks: 300 s less the highest age `copies.<name>.unprotected` shows. From the sidecar's start, the log before its
first reading may hold commits it never saw: the age counts from that reading, or from the closing of the oldest file waiting for the
archive, the earlier, a lower bound, which its status says (`atLeast`) and the watch shows (`at least`), alerted past 300 s as any age,
late by at most the age of the file where the log the place lacks begins, which `archive_timeout` bounds; the bound goes once the place
holds that log, or the next file's head shows it ends no transaction. A restart of the sidecar's container measures on from the start its
state folder kept, as if it had not restarted, while the place lacks that start's log; where the place holds it, at the restart or before
any reading taken since is in it, or where no archived end is read -- neither the server's last archived file nor the newest it marks done
a file of its timeline's log --, the age is a new pod's, from the first reading after the restart. Where the place is slow or away, the age
grows past the five minutes and the alert says so; if the machine dies meanwhile, every commit since that instant is lost, and a restore
reaches the end of the last file of the log the place holds.

**The folder's copy**, after each change of the folder -- its settings, a secret, a tag -- and after each upgrade (section 6), through
the database's pod:

```sh
tar -C <installation> -cf - . | kubectl -n genesysbrain exec -i database-0 -c copies -- node /opt/genesysbrain/tools/copies/main.ts folder
```

It reads the folder as kustomize does: its one kustomization at the top (`kustomization.yaml`, `kustomization.yml` or `Kustomization`),
those it reaches inside the folder by `resources` and `components`, each generator's files and env files, the patches' files and the
manifests they reach, each patch on what its target selects -- its name and kind anchored patterns --, and each name of the archive as a
filesystem resolves it. What it cannot read whole it refuses before it puts anything, so that the provider's key and the masker's
secrets document stay out of every copy however the folder writes them: a kustomization or a manifest of a form it does not read -- a key
that is not kustomize's, a plugin's (`generators`, `transformers`, `validators`, `helmCharts`), a patch's or a replacement's file outside
the folder or at a URL, a line of a form its YAML reader does not take (below), an object that gives a key twice, a target's pattern
JavaScript does not compile, a JSON patch's copy or move into a key no copy holds or its map --, a literal or an inline patch that writes a
key no copy holds, a replacement that writes one or a map whole or reads a map whole, a path the archive lacks by that very name, which a
folder that ignores case would give kustomize in another case (a generator's file, a resource, a component's folder, a patch's or a
replacement's file, a strategic merge's entry of one line opening with no bracket, which it reads as a path), a name that leaves the folder
or that the archive gives twice, a file whose base64, nested within it, gives its check by content (below) past 16 times its size and
64 KiB to read, each run read from each of its first three lines and each text once, which it reads only in part -- named in the settings'
list, it is left out --, and a name or a link holding a control character, a line end
among them, or a path outside the folder that a kustomization writes holding one. Its version is the database image's tag in the root
kustomization or one it reaches, root first (`images`, its `newTag`, quoted where it could read as a number, beside a `digest` or not), a
tag of Docker's grammar, without which it refuses, as it refuses a `digest` alone: the tag is git's name for what the image was built from,
a release's tag or a commit (section 3), the version the sidecar runs. The copy is `folder/<time>-<version>`, its record saying its time,
version and kustomization, each file it left out and why, and the resources and components it names outside the folder, which a restore
takes from the source at that version, or remote -- a URL, a git repository's --, which kustomize fetches.
It leaves out, each listed in the record: the settings' list
(`GENESYSBRAIN_COPIES_FOLDER_LEAVES_OUT`, paths in the folder, comma-separated, a dot or a repeated slash taken out) -- the place's
writing credentials and the mail server's may be named there, each then placed again by its holder --; `secrets/model-key` whatever it
names; the files the kustomization's generators give as `model-key` or `release-key`, or as the Secret `masker`'s `secrets` -- any
Secret's where a kustomization renames by a `namePrefix` or a `nameSuffix` --; a manifest it reaches whose Secret or ConfigMap gives such
a key, a patch's on what its target selects; a generator's file outside the folder; by their content the masker's secrets document and
a private key in JWK, at any depth of a JSON document or by their marks inside another -- a JSON string, a YAML block --, and the copies'
own key, as PEM -- written so, in a JSON string, in a YAML block, with any of YAML's ends of line -- or as DER, each in base64 too, a
document's value as a Secret's `data` holds it or a file whole, across its line ends and its lines' blanks: each found by the file's
characters, as they stand and with each escape of a YAML double-quoted scalar or a JSON string read, once and twice; and a hard link to or
from any of these, the file or folder a symbolic link among them reaches in the folder -- a symbolic link to one is kept, holding none of
its bytes --, and any file of their bytes, blanks and line ends at either end aside. A secret in another form -- compressed, in another
encoding, or under a key of another name -- is named in the settings' list.
Where it reads otherwise than kustomize, it refuses or leaves out more, but in these cases (`tools/copies/configuration.ts`,
`tools/copies/copies.ts`): a Secret's new name is followed through a kustomization's `namePrefix` or `nameSuffix` alone, never a name a
patch or a replacement gives it; a secret in base64 that other base64 runs into from before -- glued to it on its line, or on three lines or
more right above it -- may be read out of step with its groups of four, and missed; a resource's path shaped as a remote target is listed as
remote, unchecked; and a component from outside the folder, or remote, is trusted as the source's are, what it patches in the folder's own
resources not judged. Such a secret is named in the settings' list.

**The YAML it reads.** Its YAML reader takes only forms of one reading, the one libyaml gives them, which kustomize's YAML ports -- those
of this folder's manifests and of section 4's example: maps and lists indented by spaces, a list deeper than its key, 512 levels at most of
collections within collections; keys of letters, digits, `.`, `_`, `$`, `/` and, past the first, `-`, unquoted, 1024 characters at most,
text to every reader of YAML, not `on`, `yes`, `n`, `true`, `null`, `1`, `010`, `0x1F`, `.5` or a date, their colon followed by a space or
the line's end; on its one line, a plain scalar opened by none of YAML's indicators but a `-` before a character other than a space,
holding no `: ` and ending in no `:`, of one type to every reader of YAML 1.1 and 1.2 -- `Null`, `yes`, `y`, `On`, `True`, `0x1F`, `1_000`,
`-_1`, `+5`, `.5`, `1e3`, `12:30`, `=`, `<<`, a date, a time and any text a sign, a digit or a dot opens that reads as a number once its
`_` and `,` are taken out are quoted, as is a number of more than 15 digits or `-0` --, a double-quoted one with JSON's escapes but `\/`
and a surrogate's, a single-quoted one, and a flow map or list, its keys as above, a space past each colon, its plain scalars holding no
`:`, `?`, `#` or quote; block scalars of `|`, `|-`, `>` and `>-`, each line indented at least as its first, a folded one's as its first; an
anchor named once, of letters, digits, `-` and `_`, and its aliases past its node; comments on their own lines or past a value other than
an alias; documents parted by `---` alone on its line, none before the first or past the last; a text of UTF-8, its lines ended by LF and
not by a space, a byte order mark at its start alone. A file opening with `{` or `[` is read as JSON, refused where libyaml reads it
otherwise or not at all: a DEL, a C1 control, an LS, a PS, U+FFFE or U+FFFF, a tab outside its outer brackets, a surrogate's escape, a key
whose colon stands past a line end or more than 1024 characters past its opening quote, a key `<<`, which Ruby's reader merges, a number of
an exponent, `-0` or more than 15 digits, a collection nested past 512 levels. Any other line -- a tab, a CR, a byte that is no UTF-8, an
env file's too, a byte order mark past the text's start, a key or an item with no value, a list at its key's own indent, a quoted key, a
flow collection or a quoted scalar over several lines, `...`, a tag, a directive -- refuses the copy before it puts anything, its file, its
line and its form said in `copies_folder_failed`, which the watch alerts (section 11). A refused file is written again in those forms; a
resource's manifest or a strategic merge's file may instead be named in the settings' list, which leaves it out of the copy unread, its
holder's to place again. A kustomization, a patch's or a replacement's file is read even where the list names it: what it writes into the
files a copy keeps may carry a key no copy holds.

It says on one line what it copied, its version and what it left out (`copies_folder_done`), or why it failed
(`copies_folder_failed`), and the sidecar keeps its outcome. The watch's `copies.<name>.folder` is red where the place holds no whole
copy of the folder, where the last copy failed after it, and where its newest names another version than the one the database runs
(section 11): an upgrade whose folder is not copied is told, and the operator ties each other change to its copy by that line.
`node /opt/genesysbrain/tools/copies/main.ts status` in the same container lists what the place holds, each whole copy and the
folder's (`copies_whole_held`, `copies_folder_held`).

## 10. The restore

A restore brings an installation back from its copies alone (section 9): on a new host of any provider, or beside the one it was copied
from, to an instant in UTC -- to the microsecond at most, a day of the calendar -- or to the last commit the archive holds (`latest`).
It needs, besides the copies, what the operator keeps off the machine, and reads nothing of the installation it replaces:

- **the place's settings** -- the store's endpoint and region, the bucket and the prefix of each database's copies, the installation's
  and an issuer's, or the folder's path; the store's own authority where it has one -- and **a credentials file that reads the place**,
  listing and reading, never writing: a restore writes nothing in it;
- **the copies' key**, from its owner (section 9), placed where the steps below read it, a file of the reading user's alone; it is in
  no pod but the restore's own;
- **the masker's recovery key**, from the root's owner, which opens the custody's backup on the machine where that key is (step 4).

The version to start, and with it the source and the images, come from the copies themselves, but for one moment, which step 1 names.

**What a restore gives back, and what it loses.** The data as it stood at the point. The commits after the last file of the log the place
holds are lost: while the place answered, the five minutes at most the watch holds it to (section 9); where it did not, each one since the
instant its `copies.<name>.unprotected` gave, which the watch told past the five minutes. Every request asked after the point is lost with
it, and what it took is back: a deletion -- a document's, a conversation's, a Space's, a project's, an end user's --, a person's erasure,
by identities or by account, and an access taken away -- a key revoked, an app removed, an administrator removed, the masking profile made
stricter. Before the restored installation opens to its users again, the operator asks each of them again from the operator's own record
of them, kept off the machine -- the requests since the point and their confirmations --, as the restored database holds no trace of
them and nothing of the product asks them again. The owner key comes back byte for byte: a change written before is its writer's still.
The core's ticket key is made anew with no predecessor: every follower's cursor sealed before is refused once, `400 invalid_request`, its
issue `invalid_cursor`, and the follower reads its project's changes again from the start; the tickets in flight and the sign-ins under way
are refused once, and asked again; a client's host label on what it writes after is another, as that label is derived from the ticket key
(section 4, "The ticket key").

The steps, in turn:

1. **The plan**, before anything is built: the source at any release that has the restore (`git clone` of the repository), the place's
   settings and the copies' key in the environment (those of `example/copies.env`, the files at the operator's own paths, a folder's
   place at its path on the host):

   ```sh
   cd "$SOURCE"
   GENESYSBRAIN_COPIES_PLACE=... GENESYSBRAIN_COPIES_S3_ENDPOINT=... GENESYSBRAIN_COPIES_S3_REGION=... \
   GENESYSBRAIN_COPIES_S3_CREDENTIALS_FILE=<the reading credentials> GENESYSBRAIN_COPIES_KEY_FILE=<the copies' key> \
     ./tools/node tools/copies/main.ts restore plan --to <point>
   ```

   It writes nothing, and says on three lines the folder's copy it takes and its version, by their names (`copies_plan_folder`); what
   that copy left out -- each file to place again -- and the resources outside the folder to take from the source at that version, and
   each file and line of the folder that still sets a predecessor of the ticket key, as step 3 reads them (`copies_plan_folder_read`); the
   series and the whole copy the data comes from, and when that copy finished (`copies_plan_whole`). The source is then taken at that
   version, `git checkout <version>`, and every step below runs from it.

   A moment between an upgrade's second apply and the folder's next copy (section 6) asks for another version than the plan's: the newest
   folder is still the older release's, and the data is the newer's already. Where that upgrade moved the schema, as 1.0.3's and 1.1's do,
   the older images refuse the data at step 5, `the copy's schema is another commit's`, and load nothing. So take the newer version's source
   and images, in the place of the plan's in every step, with that same folder: once step 3 has brought it back, put the newer tag where its
   kustomization names the older one, and make again what the newer release's notes had you change in it. Whoever finds out at step 5
   deletes the Job, `kubectl -n genesysbrain delete job/restore-data`, does the same, and runs step 5 again.
2. **A host**: sections 1 to 3 -- the system, NVIDIA's driver and container runtime, the cluster, and the six images built at the
   version and under its name, `TAG=<version>` in place of section 3's `TAG=$(...)`: the folder names its images by it, and a release's tag
   set since, on that commit or before it, has git give the commit another name. On an empty host each of these is a step of its own (below);
   beside a running installation they are there, the images built from the source at the version, their layers kept from before.
3. **The folder**, as its newest whole copy before the point held it, into a new folder of the operator's, named by a path with no
   symbolic link on the way, empty or not there, its parent the restoring user's to write:

   ```sh
   GENESYSBRAIN_COPIES_PLACE=... (the same settings as the plan's) \
     ./tools/node tools/copies/main.ts restore folder --into <new installation> --to <point>
   ```

   From a folder on a share that maps the host's root to another user (NFS's `root_squash`), root cannot read the place: the command
   runs as the database's user, a parent folder of its own and a copy of the copies' key made that user's first -- `install -d -o 999
   -g 999 -m 0700 <its parent>`, `install -o 999 -g 999 -m 0600 <the copies' key> <its copy>` --, under `setpriv --reuid=999
   --regid=999 --clear-groups`, the new installation named inside that parent and the key by its copy; then the folder given back to
   the installing user, `chown -R root:root <its parent>`, and the key's copy removed.

   It reads the copy with the host's tar, the first on its `PATH`, given that path and `LC_ALL=C` alone, so that tar's words are the same
   on any host and no option of the operator's environment, `TAR_OPTIONS` among them, changes its reading; where the host has no tar on
   that path, the restore refuses, `tar refused the copy:` and nothing after it (`tools/copies/restore.ts`). It writes the copy's files into
   a private folder beside the target, `.<its name>.restoring-<...>`, reads the copy to its end, and publishes the folder by one rename, so
   that a failure leaves the target as it was (an interrupted restore's private folder is removed by hand); it writes through no link and
   outside the folder nowhere. It makes the core's ticket key anew (`secrets/ticket-key`; `--ticket-key` names another path in the folder;
   `--no-ticket-key`, a folder that holds none), a file of its own put in place by a rename, and says on one line which copy it took and
   its version (`copies_folder_restored`). Where a file of the folder still sets a predecessor of the ticket key
   (`GENESYSBRAIN_CORE_TICKET_KEY_PREVIOUS_FILE`) -- in any file it holds, read through no link, a line that names it, but a comment and
   the setting given empty, its name and `=` alone --, which would open every cursor of before, it stops once the folder is there, naming
   each such file (`copies_restore_failed`): that setting, its file and its entry in the core's Secret are taken away before the core
   starts. What no copy holds is placed again by its holder, each file the plan listed: the model provider's key (`secrets/model-key`) and
   the release's, and the files the settings' list left out -- the place's writing credentials where the restored installation makes copies
   (section 9), the mail server's where it sends alerts. Beside the installation it was copied from, a restore takes names, a port and
   certificates of its own (section 4) under an authority of its own, its name its own, made there and given to its watch too, where it is
   on (section 11), its issuer's client of the core sent back to the core's callback at them (section 1), and its copies stay off until it
   is the installation: the component `copies`, or `copies-to-folder`, out of its kustomization, and the Secret of the place's writing
   credentials with it.
4. **The masker's custody**: a new masker's secrets document -- a ceremony's, or, on TEST material, the provisioning's, into a folder
   of its own (section 4) -- given the lost masker's K_wrap ring from the backup the folder holds, by the recovery key's holder, on
   the machine where that key is:

   ```sh
   # on TEST material alone:
   ./tools/node services/masker/src/custody/testing/provision.ts <a fresh folder> <a folder for its recovery key> dev
   ./tools/node tools/custody/restoreMasker.ts <new installation>/secrets/masker/<the backup> <the recovery key> \
     <a fresh folder>/test-secrets.json <new installation>/secrets/masker/test-secrets.json
   ```

   The backup is the one sealed for that recovery key, whose kid is the key's thumbprint -- the one a reseal's line named (below) --:
   any other is refused, `backup_key_unknown`. The recovery key is read as the PEM openssl writes (PKCS#8), as the TEST provisioning's
   JSON, or as a private JWK, a file of its holder's alone. It writes the restored document once, mode 0600, never over a file, and says
   the ring's kid. Then the masker's certificates for the core, from the restored document, by the command of section 4; on TEST material
   its anchor is the fresh folder's (`test-anchor.json`, copied into the new installation's `secrets/masker/`), and every client takes it,
   the old one refusing the new certificates.
5. **The database's data**, by the restore's component: the new installation's kustomization names `../<source>/deploy/restore` among
   its `components` -- from a folder, `../<source>/deploy/restore-from-folder` in its place, which takes it whole, mounts the host's
   folder into the Job at the place's path, read-only, since a restore writes nothing there, and opens no way out to a store --, a
   ConfigMap `restore` of `GENESYSBRAIN_RESTORE_POINT` (the point) and, where the place holds more than one series,
   `GENESYSBRAIN_RESTORE_SERIES` (else the series of the whole copy that ended last before the point), the ConfigMap `copies` of the
   place's settings, a folder's two paths among them (section 9), and a Secret `copies-restore` of `key` (the copies' key) and, for a
   bucket, `credentials` (the reading ones) and, where the store asks it, `ca`. The Job's pod waits until the host's folder is there. Then:

   ```sh
   kubectl apply -k <new installation>
   kubectl -n genesysbrain logs -f job/restore-data -c data
   ```

   The database starts empty and the core stays stopped; the Job's first steps await the database's answer, ten minutes at most on the
   clock, then make the schema, as the core's own step does; then it recovers the copied cluster to the point in a scratch folder of its
   own, on a socket no one else reaches -- a server that makes no progress for ten minutes given up, a refusal stopping it at once, the
   server stopped in every case --, and loads its data alone into the installation's database in one transaction, as a replica loads it,
   firing no trigger but the one that makes a Space's partitions -- the deferred ones would write again what the copy holds, a project's
   erasure mark among it --: each table of the schema, the upkeep's horizons begun again, `ANALYZE`, each table's rows counted on both
   sides, then its sequences set where the copy had them, all before the transaction's end, so that a failure leaves the database empty
   as it was. It refuses a database that holds a row, or a copy of another commit's schema, and says `copies_data_restored`, with its
   tables, rows and seconds, and its point said apart: the instant asked, the last commit applied, the first left out. Then the
   component, the ConfigMap `restore` and the Secret `copies-restore` out of the kustomization; out of the cluster too, since an apply
   takes nothing away: `kubectl -n genesysbrain delete job/restore-data networkpolicy/restore-out secret/copies-restore`, and the
   ConfigMap the generator named `restore-<its suffix>`; and `kubectl apply -k <new installation>` again: the core starts.

   Without `GENESYSBRAIN_RESTORE_SERIES`, the series is the one of the whole copy that ended last before the point, across every series:
   a newer series that holds log and no whole copy yet -- a restored installation's, before its sidecar's first whole copy -- is passed
   over, so that a restore to `latest` then ends at the older series' last commit, the plan's line naming the series it takes
   (`copies_plan_whole`). A whole copy whose record cannot be read is passed over for the next older; one whose archive cannot be read
   stops the restore, saying so.
6. **An issuer of the installation's own**, its database copied as the product's (section 9), to a place of its own: its folder as step 3
   brings the installation's back, from its place, into a folder of its own, with `--no-ticket-key`, since it holds none (from a share
   that maps root to another user, as the database's user, as there); before it starts, its data folder given its copy whole -- its
   StatefulSet's volume made first, empty, by the name its claim gives it (`<the claim's name>-<its pod>`), then `node
   /opt/genesysbrain/tools/copies/main.ts restore whole --into <its data folder> --to <point> --user <its superuser>`, in a pod of the
   database's image that mounts that volume, as its user (999), with the copies' settings, key and, from a folder, mount as the Job's, the
   key and the reading credentials copied for that user first by `gb-own`, as the Job's first step does (a Secret's files are links, which
   the settings refuse) --, which reads the copy to its end, recovers it to the point on a socket of its own and stops it, ready to start;
   a copy refused at its end leaves the data folder written in part, which is emptied before the step is run again. Then its manifests
   applied: its StatefulSet takes that volume by its claim and its database starts on the recovered folder, as at any start. `--user`
   names the cluster's superuser where it is not `postgres` (with Keycloak's own manifests, their `POSTGRES_USER`); a cluster that refuses
   the role, or the database (`--database`, `postgres` else), stops the restore at once, saying so. Its copies' sidecar, at its first
   turn, archives the new timeline's history and takes a whole copy on it, so that a restore after it follows that timeline.
7. **The checks**: the masker says `masker_started`, and a project of before reads whole -- where the masker lacks the lost ring (step
   4), each request of such a project is answered `500 internal`, the masker refusing it `wrap_key_unknown` --; the watch, where it is on
   (section 11), given step 3's authority where the restore has one of its own, says each part within its bounds (`main.ts once`); a
   follower's old cursor is refused, `400 invalid_request`, its issue `invalid_cursor`, and its read from the start is whole.
8. **The restored host as the installation**: its copies turned on (section 9) -- its cluster's system identifier is its own, and its
   copies a series of their own in the same place, the lost one's keeping its days --, and its folder copied at once.

**A recovery key lost while the masker lives.** The ring is sealed again, whole, to a new recovery key; the old backup stays, for the
copies of before. The new pair is made off the host, by its holder (OpenSSL 3; LibreSSL takes the same options):

```sh
(umask 077 && openssl genpkey -algorithm EC -pkeyopt ec_paramgen_curve:P-256 -pkeyopt ec_param_enc:named_curve -out recovery-key.pem)
openssl pkey -in recovery-key.pem -pubout -out recovery-public.pem
```

`recovery-key.pem` stays with its holder, a copy kept by the root's owner off both machines; only `recovery-public.pem` reaches the
host. There, as the user who owns the live secrets document -- the file the masker Secret's `secrets` key names, as last applied --,
with the source at the installation's version and Node 24, no package needed -- on a host without Node, in a container of the
installation's masker image, which holds it, the source and the masker's folder mounted:

```sh
./tools/node tools/custody/resealMasker.ts "$INSTALLATION/secrets/masker/test-secrets.json" recovery-public.pem \
  "$INSTALLATION/secrets/masker/<a new name>.jwe"
```

It changes nothing in the document and restarts nothing; it seals the same ring, every key the live ring holds, and writes the new
backup once, mode 0600, never over a path that exists; it prints one line, `masker_custody_resealed`, with the backup's path, its kid --
the new key's thumbprint, which a restore matches -- and the number of the ring's keys, and nothing of the document. It refuses, writing
nothing, a private key given as the public part, in any form, a key not of P-256, a PEM with anything beside it, and a live document
that is a link or that another user can reach. Then the folder is copied at once (section 9), so that a copy holds the new backup. The
new backup opens a point of before wherever no K_wrap key has left the ring since; a point older than a key that left needs the old
backup and its key. After any change of the ring, the same command seals it again.

**How long it takes.** A restore's time is its installation's own -- its host, its images' build, its rows, and the log between the whole
copy and the point, which the recovery replays -- and an operator learns it by timing one, each step above, from the copies alone and what
this section tells the operator to keep off the machine, on a host beside the installation it is copied from. Its time runs to step 7's
checks, every one of them holding: where the watch is on, `main.ts once` run again until it says each part within its bounds,
`front.health` among them, which asks the front by both its names, the core's and the hosted MCP's, and holds only where both answer. A
restore beside the installation does not prove an empty host (below), nor the host's DNS and certificates, its own names and authority
standing in for public ones (step 3); and a larger copy, log or data takes longer.

**An empty host.** A restore beside a running installation proves the copies and the steps, not the host: on an empty host, before step
3, each of these is a step of its own, in this order -- the system (section 1); NVIDIA's driver, then its container runtime; the cluster
(section 2), and its GPU's device plugin; the images built from the source at the version (section 3) and under its name (step 2), some
12 GB fetched the first time; the names in the DNS, or a resolver's, for the core, the hosted MCP and the issuer, and their certificates
(section 4). The restore's own commands make none of these: each is its own section's.

## 11. The watch and its alerts

**Both are optional.** An installation that names neither runs as without them: nothing then tells its operator that a part stopped,
a disk or the memory filled, a certificate came to its end, the copies stopped, or a deletion is held, until a user finds it. With the
watch alone, each change is a line of its pod's (`watch_alert`, `watch_reminder`, `watch_recovered`) and its status, and reaches no one.

- **The watch**: the kustomization names `../<source>/deploy/watch` among its `components`, and a ConfigMap `watch` of its settings
  where it changes any (`example/watch.env`: its name in the mails, a bound, and `GENESYSBRAIN_WATCH_COPIES` where it makes copies,
  `database=http://watch-database:9187/status`, an issuer's database's beside it by a name of its own). The GPUs it reads through
  NVIDIA's runtime on the masker's node (section 1), `GENESYSBRAIN_WATCH_GPU` `on`, the default; `off` where its pod cannot be given
  that runtime there -- a cluster whose runtime gives a GPU only to the pods that ask a share of it, or one that keeps the watch off that
  node --, so that it reads no GPU rather than calling the driver's check red each round. Its pod is of the database's
  image, its user's; adding it starts the masker's pod and the database's again once, for the sidecars that read the runtimes' sockets
  and the database's volume's fill, and so does each new image of the database: the masker away while its runtimes load, some two
  minutes on a host of one GPU, or four where the pod that ends is of 1.0.0 or 1.0.1 (section 6), which the watch tells as any part that
  stops, its alert and, thirty rounds on, its return.
- **The alerts**: then `../<source>/deploy/alerts`, a ConfigMap `alerts` (`example/alerts.env`: the mail server, its port, the sender
  and the recipients, one or several, comma separated, ten at most, an address named twice one recipient) and a Secret `alerts` of
  `credentials` -- a line `username=` and a line `password=` -- and, where the server's certificate is of the installation's own
  authority, `ca`. Any server that speaks SMTP with STARTTLS or TLS; the channel is encrypted and the server verified before any
  credential goes. The watch's way out opens 587 and 465 alone (`alerts/network.yaml`, `watch-mail-out`): a server on another port is
  reached once the installation's own patch adds it there. Run `mail-test` (below) first: credentials the server refuses fail each round
  until put right, and a server that locks an account after failed logins sees one each round.

**What a mail holds, and when it goes.** Each recipient is owed the changes it has not had: a mail goes to it at most once every 10
minutes, counted from the last mail the server answered for it, and the changes that come sooner wait and go together in the next. A
mail that fails -- the server did not answer within 30 s, refused the mail, or refused that recipient for now, a reply of 4xx to its
address -- keeps its changes, and the next round, each minute by default, tries them again with its own, sent to the recipients the
failed mail did not reach, until one goes; the 10 minutes never count from a failed try. A recipient the server refuses for good, a
reply of 5xx to its address, is dropped from that mail, and is tried again with the next; a mail no recipient takes fails. The watch's
lines count the recipients, never name one (`alerts_mailed`: the changes, the recipients taken, those refused for good and for now, and
the older changes left out; `watch_tell_failed`: the step, the server's code and its words, an address in them written `<address>`). The
changes wait in the watch's memory, the newest 200 of them, a line of the mail saying how many older ones it leaves out, each of them on
the watch's own lines: a restart of the watch loses the changes it held, and they go in no mail.

Each minute it reads what each part already exposes -- the path its readiness probe asks, a handshake's certificate, the pooler's
first byte, the runtimes' health on their sockets and the database's volume's fill (its sidecars beside the masker and the database),
one read-only statement straight to the database as the core's role, the host's `/proc/meminfo`, the node's disk, the GPUs by NVIDIA's
runtime, each database's copies' status --, and nothing on a request's path. Its rounds start one period apart, start to start, and at
least a second after the last one ended. A check past its bound two rounds in a row is an alert (`GENESYSBRAIN_WATCH_ROUNDS`) -- the
log not off the machine at its first round --; it is told again each day it stays so, and its return once it is within its bound thirty
rounds in a row (`GENESYSBRAIN_WATCH_RETURN_ROUNDS`): one that flaps, within its bound fewer rounds in a row, stays an alert, in its
status too, and sends no mail but its alert and each day's reminder. Each bound is compared on the values read, whole numbers, and a
value is shown rounded toward its alarm. A part that answers in no form its check reads is that check's alone, red as `malformed`, and
the round goes on; a check an earlier round read that a round does not read is `unknown`, and alerts, never its last green. A failure
is said by its code alone, never by a word a part answers: `refused` (nothing listens, or the database refused the watch's role),
`timeout` (no answer within 5 s, the database's read within 10 s), `reset`, `unresolved` (a host, socket, file, folder or command that is
not there), a certificate refused by one of the five below, `tls` (a handshake that failed otherwise), `status <n>` (an HTTP status other
than 200, or a command's exit status), `malformed`, `too_large` (an answer past its bound), `closed`, `other`; the copies' failures by
theirs, `store_refused`, `store_unreachable`, `store_slow`, `source_failed`, `setting_refused`, `copy_refused`, `other`.

What the watch asks over https it verifies as a client does, and no setting turns that off: the front, the masker's edge, the issuer, and
any other address it is given so. The certificate is within its dates; its chain ends at an authority the watch trusts, Node's own or one
it is given (below); the name asked is among its names -- `CORE_HOST` and `EDGE_HOST` at the front, `EDGE_HOST` at the edge, and, at the
issuer and wherever no name is given, the address's own host. One refused turns red each check that reads it: at the front, the edge and
the issuer the part's health and, whatever days it has left, its certificate's (`front.certificate` is `CORE_HOST`'s, `edge.certificate`
`EDGE_HOST`'s). Each says why, one reason at a time, so that one put right may uncover another; the certificate's end stands beside
`certificate_name` alone, as no other refusal hands it. It is put right in the installation's folder, then `kubectl apply -k` (section 7);
the issuer's, where the issuer runs:

| Reason | What it says | What to do |
|---|---|---|
| `certificate_expired` | it, or a certificate above it in its chain, is past its end | it, or the one above it, renewed; where both are within their dates, the clock of the watch's node, ahead |
| `certificate_not_yet_valid` | it, or one above it, is before its beginning | the clock of the watch's node, behind; else a certificate made again, its beginning past |
| `certificate_authority` | its chain ends at no authority the watch trusts, one of the same name and another key among them, or comes without its intermediate | the chain complete in its file, leaf first, every intermediate after it (section 1); or an authority of the installation's own given to the watch, one made again in the place of the one before (below); both right already, the certificate made again |
| `certificate_name` | the name asked is none of its names | a certificate for that name; or the name put right where the installation says it, `front.env` or the issuer's address in `core.env` |
| `certificate_refused` | anything else in it does not hold: its key, its use, an extension | a certificate made again by its authority, for a server's use |

| Check | Its bound | What to do |
|---|---|---|
| `core.health`, `masker.health`, `ner.health`, `judge.health`, `pooler.health`, `front.health`, `issuer.health` | each answers: the path its readiness probe asks, the runtimes their health, the pooler its first byte, the front by both its names, the issuer its discovery; the API every one of its processes (`GENESYSBRAIN_WATCH_CORE_PROCESSES`, 2) | `kubectl -n genesysbrain get pods`, the part's lines; a part its own probes restart is back within the two rounds |
| `database.health` | the watch's statement answered | the database's pod and its lines; its volume's fill |
| `database.locks` | a statement waiting on a lock begun within 10 s (`GENESYSBRAIN_WATCH_LOCK_WAIT_MOST_SECONDS`, half the core's 20 s statement timeout), the watch's role's own | the core's and the worker's lines: a deletion or a write that waits on another's lock |
| `worker.health` | the worker listens on each of its five channels | the worker's pod and its lines: a worker that does not listen takes no job and no deletion |
| `worker.queue` | the ingest's oldest ready job taken within 15 minutes | the worker's lines; the model provider's answers (the ingest's stages wait on them) |
| `deletions.spaces`, `deletions.projects`, `deletions.endUsers` | a mark purged within 10 minutes past its kept period (120 s a Space's and a project's, 232 s an end user's) | the worker's lines (`work_put_off` names a step put off); a deletion held is data kept past its promise |
| `deletions.erasures` | an erasure finished within an hour of its due: its confirmation, or, for an account's erasure that waits by design for the reads of its sign-ins, that wait's end | `gb erasures list --state confirmed,erasing`, which gives the ids, and `gb erasures get <erasureId>`, whose `lastFailure` keeps the last attempt's code; the worker's and the masker's lines |
| `host.memory`, `host.disk.node`, `host.disk.database` | a tenth free | the node's disk holds the pods' own folders; the database's volume its data, and its log waiting for the archive where it makes copies |
| `host.gpu.<n>.memory`, `host.gpu.<n>.temperature`, `host.gpu` | 98 % of its memory, 85 °C; the driver answering, each round; none where `GENESYSBRAIN_WATCH_GPU` is `off` | the runtimes' lines; the host's cooling; the driver's code; `unresolved`, a watch's pod not given NVIDIA's runtime: its runtime class (section 1) |
| `front.certificate`, `edge.certificate`, `issuer.certificate`, `channel-ca.certificate`, `core-channel.certificate`, `masker-channel.certificate`, `masker-keys.certificate` | 14 days left; the front's, the edge's and the issuer's one a client takes, whatever its days | the certificate renewed in the folder and `kubectl apply -k` (section 7), the issuer's where the issuer runs; the masker's key certificates by their ceremony; one refused, by its reason above: `certificate_expired`, `certificate_not_yet_valid`, `certificate_authority`, `certificate_name`, `certificate_refused` |
| `copies.<name>.health`, `copies.<name>.whole`, `copies.<name>.prune` | each database's status answering, of its form; a whole copy done within 26 hours, none failed since; the last prune of the days kept done, none failed since (`held back` shown) | the sidecar's and the database's lines (`copies_whole_failed`, `copies_prune_failed`, `copies_prune_held_back`): the place, its credentials -- a prune deletes --, the way out |
| `copies.<name>.folder` | a whole copy of the folder, none failed since, of the version the database runs | the folder copied (section 9), after its change or an upgrade; `copies_folder_failed` says why |
| `copies.<name>.archive`, `copies.archive` | the server archives its log, its queue read (`unread` and `off` are past it); the product's archive's last try archived | the database's lines (`copies_log_failed`): the place, the way out |
| `copies.<name>.orphans` | no copy with one of its two objects alone | the sidecar's lines (`copies_orphans`): a copy stopped or a record whose archive went; the days kept take it |
| `copies.<name>.unprotected` | a commit not off the machine within 300 s (`GENESYSBRAIN_WATCH_UNPROTECTED_MOST_SECONDS`), at its first round; an age shown `at least`, after a start of the sidecar (section 9), the same | the place: while it does not take the log, every commit since the instant shown, or earlier where it says so, is lost if the machine dies (section 9) |

Its checks as last read: `kubectl -n genesysbrain port-forward deploy/watch 9189` and `http://127.0.0.1:9189/status`; one round now:
`kubectl -n genesysbrain exec deploy/watch -- node /opt/genesysbrain/tools/watch/main.ts once`; one mail, to see that the alerts arrive:
the same with `mail-test`, which sends it at once, exits 0 once the server took it for at least one recipient, and 1 otherwise, its line
saying why. A mail says each change's part, state, value and bound, and the line of this table to read: never a project, a person, a
document or any value of the data. The watch's readiness (`/health`) is its last round's: unready until its first round ends, and
whenever its last ended more than its period and a minute ago, so that `kubectl -n genesysbrain get pods` shows a watch that stopped
reading as not ready.

**An authority of the installation's own.** Where the front's, the edge's or the issuer's certificate is of an authority no public client
trusts, the watch is given that authority too, as its other clients are. Until it is, the parts under it are red though they answer:
`front.health`, `masker.health` and `issuer.health`, and `front.certificate`, `edge.certificate` and `issuer.certificate`, each
`certificate_authority`. The root's certificate, an intermediate's alone not being enough, or several roots' one after another, is
`authorities.pem` in the installation's folder; a root made again under the same name takes the place of the one before, as with both
there a client may try the wrong one alone. These entries, added to the lists the installation's kustomization holds, give the file to the
watch's Deployment, which starts again once, then and at each change of it:

```yaml
configMapGenerator:
  - { name: watch-authorities, namespace: genesysbrain, files: [authorities.pem] }
patches:
  - target: { group: apps, version: v1, kind: Deployment, name: watch }
    patch: |-
      - op: add
        path: /spec/template/spec/containers/0/env/-
        value: { name: NODE_EXTRA_CA_CERTS, value: /run/watch/authorities/authorities.pem }
      - op: add
        path: /spec/template/spec/containers/0/volumeMounts/-
        value: { name: authorities, mountPath: /run/watch/authorities, readOnly: true }
      - op: add
        path: /spec/template/spec/volumes/-
        value: { name: authorities, configMap: { name: watch-authorities } }
```

**Work put off.** A piece of the worker's queued work that cannot finish is put off and tried again after a pause that doubles from 5 s
to 10 minutes, each put-off one `work_put_off` line: the work (`space_deletion`, `project_deletion`, `end_user_deletion`, `kept_names`,
`retiring_identities`, `upkeep_root`, `upkeep_table`, `upkeep_index`, `upkeep_space`), the reason, the class of the code that ended it, the attempts in a
row and the pause, never an id (`services/core/src/log/events.ts`). The reasons:

| Reason | What held the work |
|---|---|
| `lock_held` | another statement held a lock: a deletion's step asks its lock without waiting, and the upkeep waits 5 s for one. A Space's last step drops the Space's partitions of `core.passage_lexicon` and `core.record_vectors` so, and any statement holding either table puts that Space's deletion off, an operator's query among them. A vacuum that gave way to the making of a Space says so too, and an index beside which a rebuild cut short left another that could not be dropped yet (section 9, "What a deletion leaves in the database's pages") |
| `statement_bound` | a statement ran past its bound, 20 s for a deletion's step, 15 minutes for an upkeep's vacuum or the rebuild of a Space's index: a vacuum whose own work takes longer is put off at every pass and never finishes |
| `snapshot_held` | an open transaction still holds a snapshot older than the work, or, of an index to rebuild, its table: the work waits for it to end |
| `masker_unavailable`, `masker_refused` | a Space's purge that would delete the last value of a name asks the masker first, and waits until the masker answers |
| `statement` | a statement failed otherwise |

A pass that fails before it can put a piece off writes `work_pass_failed`. A person's erasure whose attempt fails writes no line: its
record keeps the failure's code, which `gb erasures get` reads (`lastFailure`); `work_put_off` names no erasure, and only a
pass of the erasures' runner that fails writes `work_pass_failed`, its `work` `erasures`.

**What it does not see.** The watch runs on the machine it watches: a machine or a cluster that stops whole stops it too, and no alert
goes, as nothing of the product checks it from outside the machine; a watch that ends alone is started again by its Deployment and says
nothing of the minutes between. It reads no folder place's free space: a share that fills is told only by the copies' failures
(`copies.<name>.archive`, `copies.<name>.whole`). It holds the folder's copy to the version the database runs and to its last outcome
alone (`tools/watch/states.ts`), so a setting or a secret changed and not copied is told by no check. The lock waits it counts are its own
role's, the core's: Postgres hides another role's waits from a role that is not granted `pg_read_all_stats`. With `GENESYSBRAIN_WATCH_GPU`
`off` it reads no GPU: one that fills its memory or heats is told by the runtimes' health alone, once they fail.
