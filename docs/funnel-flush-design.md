# Server-side funnel telemetry: the flush path, and why it stays off

2026-09-16 (autopilot cycle 6). Backlog item: *"Server-side funnel telemetry.
`lib/funnel.ts` is localStorage-only, so nobody can see where users drop off."*

Read this before setting `NEXT_PUBLIC_FUNNEL_FLUSH=on`. The flush is built and it is
**off**, and the reason it is off is a blocker, not caution.

**Updated 2026-09-17 (cycle 7).** §4's finding stands and the endpoint it asked for now
exists: `POST /api/funnel`, §8 below. The flush points at it and succeeds against the
real handler in a test. **The flag is still unset**, because the reason it is off was
never the transport — it is §5, and that is still the owner's.

**Updated 2026-12-27.** The owner approved a notice and what it promises is now built: §10.
It replaces §2's gate, §5's paragraph and §6's checklist, which stay as the record of how
it got here. **The flag is still unset, and the notice's facts are blank.**

## 1. The gap, verified rather than assumed

`lib/funnel.ts`'s header says its events "leave the device solely through the gated
`/api/sync` pipeline". Every part of that pipeline exists: `lib/sync-payload.ts` puts
`funnelEvents` in the payload, `app/api/sync/route.ts` upserts them into
`funnel_events`, `supabase/schema.sql` has the table.

Nothing ever posted it. Every `/api/sync` call site in the tree, on `main` at 8d08aad:

```
$ grep -rn 'fetch("/api/sync"' --include=*.ts --include=*.tsx . | grep -v node_modules
./app/ops/page.tsx:168:      const resp = await fetch("/api/sync", {
./app/ops/page.tsx:440:  const resp = await fetch("/api/sync", {
```

Both are `/ops`, and `/ops` is unreachable to anyone who is not the owner sitting at a
keyboard:

- `proxy.ts` matches `/ops/:path*`, and `internalAccessDecision` returns `not-found`
  in production unless `INTERNAL_TOOLS_USER` **and** `INTERNAL_TOOLS_PASSWORD` are set
  — so `/ops` is a 404, which `npm run smoke` asserts (`ok GET /ops -> 404`);
- the POST additionally needs `SUPABASE_SYNC_TOKEN` typed into the page.

So every real user's funnel data has been written to their own browser and read by
nobody, ever. Five cycles of drop-off instrumentation — `scan_opened`,
`camera_blocked`, `camera_interrupted`, `care_viewed`, `checkin_opened`,
`share_landed` — have all landed in a store with no reader.

## 2. What shipped this cycle

`lib/funnel-flush.ts`, mounted once by `app/components/funnel-flush.tsx` in the root
layout. It flushes on mount (draining an earlier visit) and on `visibilitychange` to
hidden.

`funnelFlushActive()` reads `NEXT_PUBLIC_FUNNEL_FLUSH === "on"` — exact, same shape as
`affiliateDisclosureActive()`, so `true`/`1`/whitespace cannot open an egress path by
accident. **Unset, `flushFunnelEvents` returns `disabled` before touching the
network**, so nothing about any browser changes until the owner sets it.

One trap worth recording, because the first draft of this module fell into it and every
test stayed green. The read must be the literal `process.env.NEXT_PUBLIC_FUNNEL_FLUSH`,
never `process.env[FUNNEL_FLUSH_FLAG]`. Next inlines public env through webpack's
DefinePlugin, and `getNextPublicEnvironmentVariables` in
`node_modules/next/dist/lib/static-env.js` (Next 16.2.9) builds each define key as
`` `process.env.${key}` `` — an exact expression. The dynamic form is not that
expression, so it is never replaced and reads `undefined` in every client bundle: the
flag could not have been turned on at all — and only in the browser, where no test in this repo
runs. `tests/funnel-flush.test.ts > reads the flag through a literal Next can inline`
pins the literal by source scan, which is the only way to see it from node.

## 3. What the flush must not do

The rule: **no selfies, no free text, no identifier beyond the existing anonymous
visitor/session id.** Three mechanisms hold it, because one would not.

**(a) The payload is built from scratch, not from `buildLocalSyncPayload()`.** That
helper — what `/ops` posts — reads `getCropSamples()`, i.e. consented face images as
base64 data URLs, plus labels, pilot notes and the consent audit log. Those travel on
an operator's deliberate action behind a typed token. Reusing it here would put face
crops on a path that fires automatically in a consumer browser.
Cycle 6 kept the `GyeolSyncPayload` shape with those four arrays pinned literally
empty, and `tests/funnel-flush.test.ts` seeds all four in storage first so the
assertion fails if the builder is ever swapped. **Cycle 7 went one better**: now that
the destination is `/api/funnel` rather than `/api/sync`, the body is
`buildFunnelFlushBody` — `{ schemaVersion, events }` — which has no
field for a label, a crop, a pilot note or a consent event at all. Swapping in
`buildLocalSyncPayload()` is a type error rather than a silently larger payload, and
`/api/funnel` reads nothing but `events` on the other end.

**(b) Each event is reconstructed field by field, never spread.** A stored event is
JSON that sat in a browser ARU does not control; `{ ...event }` would forward whatever
a future version, a bug or a hand-edited localStorage entry put on it. Five fields
survive — `id`, `kind`, `visitorId`, `sessionId`, `ts` — plus `props`. That is exactly
the column set `funnel_events` has.

**(c) Prop KEYS are allowlisted per kind.** `sanitizeProps` in `lib/funnel.ts` bounds
value *types* (primitives, strings capped at 40 chars) and that is what keeps a blob or
an object out. It cannot bound keys: a future call site recording a survey completion
with a `{ note: freeText }` prop passes it intact. On-device that is a contained
mistake; on a flush it is an egress of free text. So `FUNNEL_PROP_KEYS` lists what each
kind may send and the test scans every call site in `app/` and `lib/` against it.

### The audit the item asked for: does the coercion hold for everything `FUNNEL_ORDER` now carries?

Yes. Enumerated from the tree rather than from memory — 15 call sites pass an explicit
props object:

| kind | prop keys | where |
|---|---|---|
| camera_blocked | `reason` | `app/scan/page.tsx` ×3 (`unsupported`, `busy`/`notfound`/`permission`, `attach`) |
| camera_interrupted | `reason` | `app/scan/page.tsx` (`muted`/`ended`/`backgrounded`) |
| commerce_clicked | `placement`, `merchant` | `app/care/page.tsx`, `app/components/product-card.tsx`, `app/report/page.tsx` |
| reco_viewed | `scanApplied`, `picks` | `app/report/page.tsx` |
| scan_completed | `retake`, `source` | `app/scan/use-capture-analysis.ts` |
| scan_started | `mode` | `app/scan/use-capture-analysis.ts` |
| share_clicked | `surface`, `mode` | `app/scan/page.tsx`, `app/studio/page.tsx` |
| survey_completed | `concerns`, `hasScan` | `app/survey/page.tsx` |
| survey_viewed | — | `app/survey/page.tsx` |
| share_landed | — | `app/components/mood-from-link.tsx` |

The four remaining kinds — `home_viewed`, `scan_opened`, `care_viewed`,
`checkin_opened` — go through `useFunnelPageView(kind)`, which takes no props argument
at all, so they are structurally propless.

Every value above is a closed vocabulary (`reason`, `merchant`, `source`, `mode`,
`surface`, `placement`), a boolean, or a small count. The two added last cycle —
`camera_blocked.reason` and `camera_interrupted.reason` — are string literals chosen in
the call site from a fixed set, which is what the item wanted checked. None of them is
user input, and none is derived from a device or user attribute.

`visitorId` and `sessionId` are `crypto.randomUUID()` values generated on-device and
stored in localStorage/sessionStorage. They are not derived from anything about the
person or the hardware, so they identify a browser, not a human — but they are still
pseudonymous identifiers once they reach a server, which is §5 below.

## 4. The flush cannot authenticate, and that is this cycle's finding

`POST /api/sync` requires `SUPABASE_SYNC_TOKEN` (`hasValidSyncToken`, via
`Authorization: Bearer` or `x-gyeol-sync-token`). **A browser cannot hold that token.**
Anything a page can send, a visitor can read: put it in `NEXT_PUBLIC_*` and it is
inlined into the client bundle and published to everyone; fetch it from an endpoint and
that endpoint is the unauthenticated ingest you were trying to avoid, now handing out a
service-role-adjacent secret. So the honest state is:

> **The flush as built cannot succeed against `/api/sync`. Posting a funnel-only
> payload without the token returns 401.**

Pinned, against the real route handler, so nobody discovers it in production:

```
tests/funnel-flush.test.ts > the flush cannot authenticate against /api/sync
  ✓ is refused 401 when posted without the sync token
```

`npm run smoke` asserts the same thing from the outside (`ok POST /api/sync -> 401`).

**`navigator.sendBeacon` does not rescue this, and it is worth saying why**, because it
is the obvious tool for a page-hide flush and it would fail silently. From the W3C
Beacon specification's own source (`w3c/beacon`, `gh-pages/index.html`, fetched
2026-09-16 via `raw.githubusercontent.com`, `http=200 bytes=115132` — `www.w3.org` and
MDN both refuse this network):

> "Beacon API does not provide a response callback. The server is encouraged to omit
> returning a response body for such requests (e.g. respond with 204 No Content)."

> "…since the actual data transfer happens asynchronously, this method does not provide
> any information whether the data transfer has succeeded or not."

A beacon flush therefore cannot tell 200 from 401, so it would advance the cursor over
the refusal and delete exactly the events it was meant to deliver. The transport here is
`fetch(..., { keepalive: true })` and `markFunnelEventsFlushed` runs only after a 2xx;
`tests/funnel-flush.test.ts` pins that a 401 leaves the cursor untouched.

### What the next cycle should build — built, 2026-09-17

A separate ingest endpoint, `POST /api/funnel`, that accepts **only** a funnel-event
array, unauthenticated, with its own rate limit — `createRateLimiter` in
`lib/server/request-guard.ts` is the existing piece — a hard body cap well under the
5 MB `/api/sync` allows, server-side re-validation of kind and prop keys (the client
allowlist is a courtesy, not a control, once the endpoint is public), and an origin
guard. It writes `funnel_events` with `metadata.source` set to `public-funnel`, so
operator syncs and public ingest stay distinguishable in the table.

All of that is §8. `FUNNEL_FLUSH_ENDPOINT` is now `/api/funnel` and the flush reaches
202 against the real route handler in `tests/funnel-ingest.test.ts`. The 401 above is
still pinned, because it is still true: `/api/sync` is not the flush's door and never
could be.

Transport working is not permission to switch the flag on. §5 is.

## 5. Does PIPA require consent before this is switched on?

**Stated up front: this is recalled law, not verified law.** `law.go.kr` and
`www.pipc.go.kr` both refuse this network —

```
--- https://www.law.go.kr/
curl: (56) CONNECT tunnel failed, response 403
--- https://www.pipc.go.kr/
curl: (56) CONNECT tunnel failed, response 403
```

— so no article number is cited here, because a cited article nobody could open is
worse than an honest summary. The owner or a lawyer should check it against the text.

The analysis, such as it can be given:

- A random `visitorId` stored in a browser is not by itself a name or a resident
  registration number, but PIPA's definition of 개인정보 reaches information that can
  identify a person *in combination with other information readily available*. A
  persistent pseudonymous id held next to behavioural records on ARU's own server, in a
  product that separately collects consented email addresses for re-engagement, is the
  combination case. Treating it as 개인정보 is the safe reading, and the cheap one.
- The events carry **no sensitive information** (민감정보). Skin levels are not in the
  funnel — they live in the URL fragment for sharing and in the report, and no prop
  above carries one. This matters: had `reco_viewed` carried the levels, the analysis
  would be a different and much harder one, since a facial-skin reading is at least
  arguably health-adjacent. Keep it that way.
- ARU already runs a consent model with two separate streams (`ai_analysis`,
  `learning_crop`) and an audit log, and `/privacy` already describes on-device
  analytics. An automatic server transfer is a **new purpose**, not covered by either
  existing stream, and guardrail 4 forbids merging them.

**Conclusion, and the loop stops here as instructed:** switching this on plausibly
requires either a consent step or a defensible reliance on legitimate-interest-style
grounds, and which of those applies is an owner decision informed by an actual reading
of the statute, not a loop decision. No new consent kind and no new consent flow was
invented this cycle. What the loop did do is the disclosure half, which is required
under any reading: `/privacy` gains a paragraph, rendered **only while the flag is on**,
in the same way `CommerceDisclosure` switches its wording on its own flag — a page must
state what is true at the time it is read.

The Korean line, and its four translations (`lib/i18n/{en,ja,zh,ar}.ts`, or
`tests/i18n-coverage.test.ts` fails):

> 화면 이동과 버튼 누름 같은 이용 기록이 ARU 서버로 전송돼요. 사진, 직접 입력한 내용,
> 이름이나 연락처는 보내지 않고, 이 기기에서 만든 무작위 방문자·세션 번호만 함께
> 저장돼요.

## 6. Checklist before `NEXT_PUBLIC_FUNNEL_FLUSH=on`

1. ~~The ingest endpoint of §4 exists, with its own rate limit and server-side
   validation.~~ **Done 2026-09-17** — §8.
2. The PIPA question of §5 has an owner's answer. **Open. Owner's.**
3. ~~`FUNNEL_FLUSH_ENDPOINT` points at that endpoint, not at `/api/sync`.~~
   **Done 2026-09-17.**
4. A real flush has been observed end to end against a staging Supabase. **Not done** —
   no Supabase credentials exist in this environment, so the end-to-end test drives the
   real route handler with the Supabase client mocked and asserts the exact rows it
   would write. That is one layer short of a real round trip and is stated as such.

Step 2 is the one that keeps the flag off, and it was never a technical step.

**The current list is in §10.**

## 7. A defect found on the same path

Hunting the route for what an ingest endpoint would inherit turned one up.
`funnelEvents` is optional (it arrived with `sync.v2`), and it is the only array in the
payload with no `Array.isArray` check. `payload.funnelEvents ?? []` accepts any truthy
value; `"abc".length` is 3, so the route passes validation, enters the upsert branch,
and calls `.map` on a string. Reproduced against the real handler with
`SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_SYNC_TOKEN` all set, which is
the only configuration that reaches the upsert:

```
PROBE THREW TypeError funnelEvents.map is not a function
```

Uncaught, so a 500 where every other malformed array is a 400. Fixed in
`app/api/sync/route.ts` by adding the optional-array clause to the same validation
block; pinned by `tests/api-json-boundaries.test.ts > rejects a non-array funnelEvents
before it reaches the upsert`, which reports that exact TypeError when the clause is
deleted. It matters more than it looks: the ingest endpoint of §4 will hand this route
— or a sibling of it — bodies from the open internet.

## 8. `POST /api/funnel` — the ingest endpoint (cycle 7, 2026-09-17)

`app/api/funnel/route.ts`. The first unauthenticated write surface ARU has, which is
why it was sized as its own item rather than bolted onto cycle 6's flush.

It is deliberately **not** "`/api/sync` without the token check". Everything that route
can take for granted because the caller proved it holds a secret, this route has to
establish for itself, and in two places the honest answer is "it cannot".

### 8.1 What an attacker can do, and what the route does about each

Written as the attacker's list first, then made true. Every row is a test in
`tests/funnel-ingest.test.ts`.

| they send | the route | test |
|---|---|---|
| 10 MB of JSON | 413 on `content-length`, and again on real bytes, at **32 KB** — 1/160th of `/api/sync`'s 5 MB | `refuses a body over the cap…` |
| 10,000 requests | 429 from **its own** limiter bucket (20/min/key), run *before* the body is read | `runs its own limiter bucket…` |
| 10,000 events in one body | 400 on the count, before anything iterates the array | `refuses more events in one body…` |
| a body from another site | 403 — same-origin by default, no env needed | `refuses another site's origin…` |
| a POST with no `Origin` | 403 (§8.2) | `refuses a request that carries no Origin at all` |
| a `GyeolSyncPayload` with a face crop | 400 — there is no field here but `events` | `cannot be handed a GyeolSyncPayload…` |
| a crop smuggled beside `events` | ignored; only `funnel_events` is ever written | same test |
| a kind that does not exist | dropped by `redactFunnelEvent`; never reaches SQL | `drops a kind that is not in FUNNEL_ORDER` |
| a prop key that is free text | dropped; only `FUNNEL_PROP_KEYS[kind]` survives, checked for **every** kind | `keeps only the declared prop keys…` |
| a 500-character prop value | truncated to 40, the same cap the device applies | `truncates a prop value…` |
| `ts` of 0, or ninety days out | dropped, so `funnel_events (kind, ts)` stays queryable | `drops a timestamp no clock…` |
| an empty `visitorId` | dropped — `not null` accepts `""`, and a row in no session counts towards no ratio | `drops an event with no visitor or session id` |
| `metadata.source: "ops-local"` | ignored; the marker is a route constant | `marks the row public-funnel whatever the body claims` |
| an id that already exists | `ignoreDuplicates: true` — the write can only ADD | `can only add a row, never modify one that exists` |
| **a forged `visitorId`** | **nothing. See §8.3.** | — |

The `ignoreDuplicates` row is the one place where copying `/api/sync`'s upsert would
have been a real hole rather than a stylistic one: a plain `onConflict: "id"` upsert
reached through an unauthenticated door lets anyone who guesses a row id rewrite an
operator's row.

### 8.2 The origin guard, and the spec claim under it

`/api/sync`'s guard defaults to allow-all when `SUPABASE_SYNC_ALLOWED_ORIGINS` is
unset. Defensible behind a token; not here. So `/api/funnel` defaults to the request's
own host and `FUNNEL_INGEST_ALLOWED_ORIGINS` only widens it.

Refusing a request that carries no `Origin` at all rests on a claim, so the claim was
checked against a primary source rather than recalled. The WHATWG Fetch Standard's own
source — `whatwg/fetch`, `fetch.bs`, fetched 2026-09-17 through
`raw.githubusercontent.com` (`http=200 bytes=444022`; `www.w3.org` and MDN both refuse
this network), algorithm "append a request `Origin` header":

> Otherwise, if request's method is neither `GET` nor `HEAD`, then: … Append
> (`Origin`, serializedOrigin) to request's header list.

Unconditional for a POST, same-origin included. So a POST arriving with no `Origin` did
not come from a page fetch.

The same algorithm has two branches that set the value to the literal `null`: a
`no-referrer` referrer policy, and the `strict-origin` family on an https→http
downgrade. Neither reaches ARU's own flush — `next.config.ts` ships
`Referrer-Policy: strict-origin-when-cross-origin` and the flush is a same-origin https
POST — and `new URL("null")` throws, so that case is refused with everything else
unparseable. Pinned by `refuses the literal null origin`.

What the guard is not: authentication. curl can send any `Origin` it likes. It is a
CSRF boundary — it stops another site's page posting on a visitor's behalf — and the
rate limiter is what answers a caller who is not a browser at all.

### 8.3 What this route cannot do, said plainly

`visitor_id` and `session_id` are `crypto.randomUUID()` values the device generated and
the device sent. On an unauthenticated endpoint a caller can put any string there,
including one read off a shared device or simply guessed. **The route cannot prevent
this and does not pretend to.** What it does instead:

- `metadata.source` is `public-funnel`, always, chosen by the route and never read from
  the body, so these rows are separable from `ops-local` ones in any query;
- `metadata.receivedAt` is ARU's own clock, so a skewed or forged `ts` is recoverable;
- the write can only add.

The consequence for whoever reads `funnel_events`: treat `public-funnel` rows as a
**population**, not as evidence about any one visitor. `supabase/schema.sql` says so on
the column, and there is now a `(metadata->>'source', ts)` index so an operator can ask
for one population without the other.

### 8.4 One allowlist, not two

The client's `FUNNEL_PROP_KEYS` became worthless the moment the endpoint went public —
anyone can POST without running a line of ARU's client code. The server has to
re-derive the same answer, and two copies of an allowlist drift.

So there is one copy. `lib/funnel-contract.ts` holds `FUNNEL_PROP_KEYS`, the value
caps, the event-count cap and `redactFunnelEvent`; it imports nothing that touches
`window`, `localStorage`, `process.env` or the network, which is what lets a route
handler import it. `lib/funnel-flush.ts` re-exports rather than restates.
`tests/funnel-ingest.test.ts > is imported by the route, not re-declared in it` fails
if the route ever grows its own copy, and `keeps only the declared prop keys, for every
kind there is` walks `FUNNEL_ORDER` mechanically, so a kind added later is covered
without editing the test.

### 8.5 A defect on the flush cursor, found hunting this path

`markFunnelEventsFlushed` was called with the ids of the **redacted** events. Two ways
that left a device re-POSTing the same events on every page-hide forever:

- `redactFunnelEvent` truncates an id to 64 characters, so a longer id was acknowledged
  under a prefix `pendingFunnelEvents` never matches;
- an event the redactor drops outright — a retired kind, a 1970 timestamp — never
  reached the cursor at all, so it was offered, dropped, and offered again. While it was
  the only thing pending, the flush returned `empty` and the device's real events behind
  it never moved either.

On-device this was a wasted write. Against a public endpoint with a 20/min budget, a
device could spend its whole budget re-sending one undeliverable event. Fixed by
marking the ids as this device stores them, and by retiring an undeliverable event
rather than re-offering it. Two new cases in `tests/funnel-flush.test.ts`.

### 8.6 Still off

`NEXT_PUBLIC_FUNNEL_FLUSH` is unset, in code and in every config in this repository.
The transport now works end to end against the real handler. §5 is why the flag is
still off, it is unchanged, and it is not the loop's to resolve.

## 9. The read side (cycle 8, 2026-09-17)

Cycles 6 and 7 built the write path. Nothing read it. `/ops` builds its funnel panel
from `readSnapshot()` → `summarizeFunnel()` over `lib/funnel.ts`, which is
`localStorage` — the operator's own browser. So with the flag on and rows arriving,
the only thing `/ops` would show is the operator's own session: the product would
collect data and still show nobody anything.

`lib/funnel-aggregate.ts` plus a token-gated field on `GET /api/funnel` is the read.

### 9.1 Where it lives, and the auth it does not invent

Same shape `/api/sync`'s GET already uses for `commerceOverrides`: `hasValidSyncToken(request)`,
and the field is simply absent when the token is missing or wrong. No second secret,
no query-string key, no cookie. `/ops` already collects that token and already sends
it on a GET, so the screen needed one more fetch and no new input.

It is on `/api/funnel` rather than `/api/sync` for two reasons. That route owns the
table and owns the source vocabulary. And `/api/sync`'s GET is a pure env-status
handler that `/ops` re-fetches on a debounce whenever the token field changes — a
database query behind that is a query per edit of a password field.

The token check runs **before** the query, so an unauthenticated caller costs this
route exactly what it cost before: no database work, and no new surface to rate-limit.
`tests/funnel-aggregate.test.ts` asserts the query never ran, not merely that the
field is absent, and `scripts/smoke-test.mjs` now asserts from outside the process
that an unauthenticated `GET /api/funnel` body does not contain `aggregate`.

### 9.2 Split by source, because the schema says so

`SYNC_SOURCES` is `["ops-local", "public-funnel"]` and `supabase/schema.sql` says on
the `metadata` column itself not to pool them. One is an operator uploading their own
device's log behind a typed token; the other is an unauthenticated write whose
`visitor_id` nobody can vouch for. A screen that added them would count an operator's
own test session alongside the open internet.

So: one query per source, filtered on `metadata->>source` — the expression
`funnel_events_source_ts_idx` is declared on — and the response is a **list**, never a
total. There is no field anywhere in the payload that spans both sources except
`tableRows`, which is the table's own row count and therefore not the sum of the
panels either (see §9.4). `/ops` renders two cards side by side, each with the
provenance of its marker written next to its numbers.

### 9.3 Aggregate counts only

The schema comment says to treat a `public-funnel` row as evidence about a population,
not about a visitor. A per-visitor timeline view is the thing that quietly turns that
into tracking, so the read is built so that one cannot be assembled from it:

- the select list is `kind, session_id, ts` and nothing else. No `visitor_id`, no
  `props`, never `*`. The test asserts that against every query the route issues;
- the counters it calls (`summarizeFunnel`, `funnelDropoff`) now take `FunnelCountable`
  — `Pick<FunnelEvent, "kind" | "sessionId">`. Neither has ever read `visitorId`;
  naming that is what lets the route select without the column instead of selecting it
  and promising not to look;
- the response carries counts and ratios. No row, no id, no ordering. A test
  serialises the whole aggregate and asserts no session id appears in it.

### 9.4 The three states that are normal today, decided rather than defaulted

Each of these is the state this repository is actually in, and each has a failure mode
where a screen renders `NaN`, a blank, or a zero that reads as a measurement.

| state | what the API returns | what `/ops` shows |
|---|---|---|
| Supabase unconfigured | `{ available: false, reason: "not-configured" }` | "Supabase is not configured — funnel_events cannot be read", and the sentence "This is not a count of zero." |
| query errored | `{ available: false, reason: "query-failed" }` | a different sentence, naming the service role key and the schema |
| table empty | `available: true`, `tableRows: 0`, both sources at `totalRows: 0` | both cards, each saying "No rows from this source", plus why nothing has been written yet |
| one source empty | both sources present, one at `totalRows: 0` | **both** cards render. An absent card would let the card that is there be read as the whole table |

Unconfigured and errored are separate branches because they need different actions
from an operator, and rendering either as an empty panel would read as "nobody used
the product" — a different and much worse claim than "this deploy has no database".

`NaN` cannot reach the screen from the arithmetic: `summarizeFunnel` already guards
every division and returns `0` for an empty denominator. But `0` is the wrong *string*:
"0% of scan opens reached the shutter" is a measurement of total failure and "no scan
opens recorded" is no measurement at all. The on-device panel already made that
distinction for its two camera rows; `ratioOf` in `app/ops/page.tsx` makes it for
every ratio in the new panel.

Three more things the read reports rather than swallows:

- **truncation.** The aggregate runs in Node over returned rows rather than as a SQL
  `GROUP BY`, because `summarizeFunnel` counts distinct sessions per kind over set
  intersections and reimplementing that in SQL would be a second definition of every
  number `/ops` already shows — the two would drift and the panels would stop being
  comparable, which is the point of putting them side by side. The cost is a
  5,000-row cap per source, ordered newest first. When it bites, `truncated` is true,
  the card says "showing the most recent N of M", and it says that session counts
  undercount any session whose events straddle the cut.
- **rows carrying neither marker.** A legacy row written before `metadata` existed is
  in the table and in neither panel. One head count of the whole table makes
  `unattributedRows` derivable, and it is stated on the screen. It is `null` — and the
  screen says the figure is unavailable — when a source was truncated, because the
  subtraction would then be a made-up number.
- **kinds this build has no step for.** `supabase/schema.sql` deliberately has no
  CHECK on `kind` so a new event kind syncs without a migration, which means an older
  deploy reading a newer table sees kinds it has no step for. They count towards rows
  and sessions and towards no step, so the card names them; otherwise the two numbers
  look inconsistent for no visible reason.

### 9.5 research — is `count: "exact"` the total, or the page?

The truncation report above is only honest if `count` is the number of rows that
MATCHED, not the number returned under `limit`. Checked against both ends rather than
recalled.

PostgREST's own documentation source (`PostgREST/postgrest-docs`,
`docs/references/api/pagination_count.rst`, fetched 2026-09-17 through
`raw.githubusercontent.com`, `http=200 bytes=4518`) — a request for 25 rows with an
exact count:

```
curl "http://localhost:3000/bigtable" -I \
  -H "Range-Unit: items" \
  -H "Range: 0-24" \
  -H "Prefer: count=exact"

HTTP/1.1 206 Partial Content
Range-Unit: items
Content-Range: 0-24/3573458
```

25 rows returned, `3573458` after the slash. And the client half, read out of the
copy this repository actually installs (`@supabase/postgrest-js` 2.108.2,
`dist/index.cjs`):

```js
const countHeader = this.headers.get("Prefer")?.match(/count=(exact|planned|estimated)/);
const contentRange = res.headers.get("content-range")?.split("/");
if (countHeader && contentRange && contentRange.length > 1) count = parseInt(contentRange[1]);
```

`contentRange[1]` is the part after the slash — the total — not `data.length`. So
`count > data.length` is a sound truncation test. (MDN and `www.rfc-editor.org` are
both still refused by this network; `raw.githubusercontent.com` and the installed
package are what was reachable.)

### 9.6 Still off, and still not the loop's call

`NEXT_PUBLIC_FUNNEL_FLUSH` is unset, in code and in every config in this repository,
and a test in `tests/funnel-aggregate.test.ts` fails if any file this cycle touched
sets it. §5 is unchanged: the PIPA consent basis is the owner's decision, no consent
kind was invented, and no consent flow was added. Building somewhere for the data to
be read is not permission to start collecting it.

## 10. The notice, and what makes each sentence of it true (2026-12-27)

The owner approved the wording on /privacy and seven code changes under it. Measurement is
off as shipped, and it takes two separate things to start: `NEXT_PUBLIC_FUNNEL_FLUSH=on`, and
every fact in `lib/measurement-facts.ts`. With either missing, the browser sends nothing,
`POST /api/funnel` answers 409 and /privacy says nothing is sent.

`lib/measurement.ts` turns the two dates into three states. The server goes by midnight in
Korea. A browser west of Korea also waits until the effective date has begun where it is, so
that "only records made from that date on" holds for the visitor reading it:

| State | From | /privacy | Home and `/t/{lang}` | Sending |
|---|---|---|---|---|
| off | until `noticeDate` | "지금은 이 기록을 외부로 보내지 않아요" | nothing | none |
| announced | `noticeDate` | the notice, the off switch, the advance notice on top | the advance notice with a link to the switch | none |
| on | `effectiveDate`, at least 7 days later | the notice and the switch; the sentences that were only true before are swapped | nothing | records made from that day on |

| The notice says | What makes it true |
|---|---|
| Only records made from the effective date on | `pendingFunnelEvents(events, since)` in the browser, `redactFunnelEvent(event, now, since)` on the server, by the server's clock. A browser told 409 drops what it offered: a clock running days fast had made it think measurement had begun |
| No photo reading, answer, type, pick or typed name | `FUNNEL_PROP_KEYS` is what is sent. `FUNNEL_DEVICE_ONLY_KEYS` is recorded and stays: `mode`, `retake`, `source`, `concerns`, `hasScan`, `scanApplied`, `picks` |
| The visitor number stays in the browser | `SentFunnelEvent` has no field for it. The column is `not null`, so the route writes the constant `not-collected` |
| Off means off, also after "delete everything", and what was recorded while off is never sent | `setUsageSending` / `usageSendingOff` in `lib/funnel-flush.ts`. The key `aru_usage_sending_v1` is outside `DEVICE_DATA_KEYS` on purpose. Switching on marks everything recorded so far as handled |
| Deleted within 60 days of being stored | `/api/crops/expire` deletes `public-funnel` rows 50 days after `receivedAt`, daily. The route stores nothing while `CRON_SECRET` is missing, because that job could not run. A browser stops offering a record at the same age: one whose tab closed during a send offers it again on the next visit |
| Which week it is since the first log | `log_saved { week }`, on the first save of a week only |

**The week-four rate on /ops.** Of the browsers whose first weekly record fell in a given set of
weeks, the share that logged in their fourth. Two head counts, `week = 1` and `week = 4` three
weeks later; no row is read. The first number comes four whole weeks after the first Monday on
or after the effective date. Rows live 50 days, so it covers the newest three or four weeks of
newcomers and the older numbers have to be written down by hand. Nothing links the two records
of one browser: somebody who switched sending on after their first week counts only in the
fourth. This is the number `docs/redesign-2026-12.md` keeps or stops the weekly log on.

### How to turn it on

1. Get the answer to the two legal questions: whether Article 15(1)6 covers these records, and
   which item of Article 28-8(1) covers the companies abroad. An answer that consent is needed
   means this notice cannot be used.
2. Write down, on one dated page, why the measurement is needed and what it costs a visitor.
3. Fill in `lib/measurement-facts.ts`. `/ops` names whatever is still blank.

   | Fact | Where to find it |
   |---|---|
   | `noticeDate`, `effectiveDate` | the day this is deployed, and at least 7 days later |
   | `operator`, `officer`, `contactEmail` | the owner decides; the mailbox has to be read |
   | `transferItem` | step 1 |
   | `hostingCountries` | the region of the functions (Vercel > Settings > Functions) and the company's own country |
   | `databaseCountry` | Supabase > Project Settings > General > Project region |
   | `databaseLogCountries`, `databaseSupportCountries` | Supabase's data processing agreement |
   | `hostingSubprocessors`, `databaseSubprocessors` | the two companies' subprocessor pages; open each before pasting it |

4. Check that `CRON_SECRET` is set in Vercel, and in the log that `/api/crops/expire` ran.
5. Set `NEXT_PUBLIC_FUNNEL_FLUSH=on` in Vercel and deploy on `noticeDate`. Sending starts by
   itself on `effectiveDate`.
6. The same day, change the Play Console answers (`docs/play-store/data-safety.md`, "측정을 켜는 날").
7. After `effectiveDate`: one visit from a phone, then `/ops` shows rows under `public-funnel`.
   No real Supabase has been written to from this repository's tests.

**To stop:** remove the flag and deploy, and leave the facts filled in. Browsers stop at their
next page load, the server refuses the rest at once, and the daily job keeps deleting what is
there. Until the facts are blanked, /privacy keeps saying that sent records are deleted within 60
days and whom to ask. Blank them 60 days after stopping, and change the Play Console answers back.

**To change what is sent:** change the notice first, in five languages, and give it new dates.
`tests/privacy-usage-notice.test.ts` fails if a kind or a key is sent that the notice does not name.

`vercel.json` puts the functions in Seoul (`icn1`). A region the plan does not include fails the
deployment before it builds ([Vercel documentation](https://vercel.com/docs/functions/configuring-functions/region),
read as a search excerpt).
