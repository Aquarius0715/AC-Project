# Load test

The load test measures the Core API, and the web apps in front of it, against the launch size of [backend architecture §13](backend-architecture.md#13-non-functional-targets-proposed): read p95 ≤ 300 ms, write p95 ≤ 600 ms, errors below 1%, with 600 customers, 3,000 units and 300 concurrent users. Those targets are PROPOSED; a run produces **measurements on the machine it ran on** (the lab server for a real run), not a guarantee of production performance. IR691.

## What exists, and what does not

| Phase | Scope | State |
|---|---|---|
| 1 | The Core API through the gateway: `smoke`, `load`, `stress`; the launch-size data (`cmd/loadseed`); the throwaway stack `ac-load`; the manual workflow `load.yml` | built (IR691) |
| 2 | The web layer: the customer, partner and technician apps (OIDC code flow with PKCE, the BFF session, the server-rendered pages) with `web-smoke`, `web`, `spike` and the 2-hour `soak` | built (IR692) |
| 3 | The IoT path: telemetry (target 330 batches a second, freshness p95 ≤ 10 s) and the command round trip (p95 ≤ 5 s) through the stack's own broker, with `iot-smoke`, `iot` and `iot-design` | built (IR693) |

## Running it

- By hand on a machine with Docker: `sh deploy/load/run.sh smoke` (also `load`, `stress`, and the web scenarios `web-smoke`, `web`, `spike`, `soak`, and the IoT scenarios `iot-smoke`, `iot`, `iot-design`). It builds the Go images tagged `load`, starts the compose project `ac-load`, fills it, runs k6 inside its network and removes everything. The results are in `load-out/`: `summary.json`, `k6.log`, `postgres.csv` (connections and CPU every 10 seconds), `compose-logs.txt` after a failure. `KEEP_STACK=1` leaves the stack up and `REUSE_STACK=1` runs only k6 against it, to try a scenario again.
- On GitHub: Actions > Load test > Run workflow (`.github/workflows/load.yml`, manual only, never on a schedule). The runner `github` (default, IR951) is a machine of its own for each run, so nobody else notices and several scenarios can run side by side; its four cores are shared by k6 and the whole stack. The runner `lab` is the shared lab server: it has the concurrency group `e2e-lab-server`, so one stack runs there at a time, and the shared test environment (`ac-test`) and the server's own services share its CPU and memory. Run it when they are idle.
- k6 exits with status 99 when a threshold is breached, and the script exits with it.
- `TIME_SCALE` and `VU_SCALE` (for example `TIME_SCALE=0.05 VU_SCALE=0.2`) shorten or shrink a scenario to try the script. The report then says "SHORTENED RUN ... not a measurement"; a real run leaves both at 1. Every scenario honours them except `smoke` and `web-smoke`, whose fixed minute with 3–4 users is already the smallest check (their report never says SHORTENED); the IoT scenarios scale their virtual users and the generator's time (IR837).

## What a run does

1. **Stack.** `deploy/load/compose.load.yaml` on top of `compose.yaml`: PostgreSQL (database `ac_load`), Valkey, LocalStack, Keycloak with a realm copy, a broker (nobody connects to it, except in the IoT scenarios), the gateway, the five domain services and the workers; for the web scenarios also the customer, partner and technician apps (images built in the run, one at a time); for the IoT scenarios also the bridge and the generator of item 7. No admin app, no device simulator. Nothing is published on the host and the script fails if a container publishes a port or names the real MQTT broker.
2. **Accounts and realm.** `loadseed -manifest-only` writes the account manifest before the stack starts. `deploy/load/realm.py` copies `docker/keycloak/realm-ac.json` (which is never changed) into a realm with the client `ac-load` (password grant; the Core API takes it as its app client) and one user per account. HQ accounts sign in through `ac-admin-web`, whose password grant is switched on in the copy only, because the Core API takes HQ's memberships from that client alone (IR510). The accounts have no one-time code device. The three web apps sign in with `ac-load` too (the authorization code flow with PKCE, redirect addresses of the load stack), so the tokens they get are the ones the Core API accepts.
3. **Data.** `loadseed` applies, on top of the demo seed, 600 customers with a property, two spaces, five units, a contract, three invoices and two maintenance requests each (3,000 units, 1,200 jobs, 300 of them offered to one of 10 contractor companies), and 300 accounts. It reuses `internal/seed`, so the IDs, tables and constraints are the seed's own. It refuses every database but `ac_load`, before connecting and again by `current_database()` after.
4. **Scenarios** (`service/web/load`, TypeScript run by k6; each virtual user is one account, so the 60-writes-a-minute limit per membership stays on and is met per person):
   - `smoke`: 4 virtual users for 1 minute, one account of each kind; no error at all is allowed.
   - `load`: 300 virtual users for 15 minutes (ramp 2 minutes), one account each; the §13 thresholds.
   - `stress`: 100 up to 1,500 virtual users in steps; it only records. It reads only, because accounts would be shared between virtual users and one membership's write limit could not be told from a slowdown.
5. **Web scenarios** (285 virtual users, one account each: the 300 accounts less HQ's 15, because HQ's sign-in needs a one-time code and the admin app is not part of the load stack):
   - `web-smoke`: 3 virtual users (a customer, a partner, a technician) for 1 minute; no error at all is allowed.
   - `web`: 285 virtual users for 15 minutes (ramp 2 minutes).
   - `spike`: 60 people at work, and at minute 3, 225 more sign in at the same moment, then work like the others (11 minutes). The report has a row for before, during and after the spike, so the time to come back to the earlier speed can be read.
   - `soak`: 285 virtual users for 2 hours, reported in windows of a quarter of an hour; a drift in page time or errors from the first window to the last shows in the table, and `postgres.csv` has the connections and the CPU and memory of every container every 10 seconds, to see a leak.
   Each virtual user is one browser: it signs in through the BFF's sign-in route `/bff/auth/login` and the identity provider's page, the one sign-in screen since IR790 (the BFF's session cookie is kept for all its visits), then opens the app's main pages one after the other with 2–5 seconds of think time. Only each page's HTML is fetched (the scripts and styles are static files a CDN serves in production, and no script runs), so what is measured is the BFF and the server-side rendering with the Core API calls behind them. The scenarios read only: a Server Action cannot be called without a browser, so the writes stay in the API scenarios. Section 13 names no target for the web layer: the only threshold is the error rate (below 1%; the spike allows 5%, `web-smoke` none), and page and sign-in times are recorded to be read and to decide a target from.
6. **Calls (API scenarios).** Each visit is the reads of a role's main screens (the primary queries in `docs/03-uiux/screen-catalog.csv`) with 1–3 seconds of think time, and one write: `preferences.update` for everyone, `jobs.create` for a customer about every fifth visit.
7. **IoT scenarios** (IR693). The stack's own broker, the **bridge** (`cmd/iotbridge`, the stand-in for AWS IoT rules: it takes each telemetry batch, heartbeat and acknowledgement from the broker and posts it to the Core API's demo trigger, and it polls the requested commands and publishes them) and a generator, `cmd/iotload`, which plays the 3,000 devices `loadseed` registered (two sensors each, temperature and power; `loadseed` writes the devices and their links to `links.json`, which the bridge and the generator read). The generator sends a telemetry batch from each device every interval, spread evenly over it, a heartbeat every minute, and acknowledges each command at once. k6 runs beside it:
   - `iot-smoke`: 90 seconds of 3,000 devices a minute (50 batches a second), 20 customers sending setpoint commands one after the other; no error is allowed.
   - `iot`: 10 minutes of the same, the launch size: each device reports every minute.
   - `iot-design`: 10 minutes at a batch from each device every 9 seconds, about 333 batches a second, the rate of messages of the design capacity of §13 (20,000 batches a minute).
   Two things are measured. **Commands:** a customer posts `commands.create` (a setpoint) and polls the command until it is `acknowledged`; the time is `ac_command_duration` (threshold p95 < 5 s, errors < 1%; a command not acknowledged within 20 seconds is an error). **Telemetry:** 60 probe devices send one batch a minute and the generator polls the database for each reading until it is stored; the time from publishing to storing is the freshness of the whole path (p95 within 10 s). (A probe looks its reading up by the module's sequence number, and the API numbers a reading after the latest it holds, so after one lost reading every later one of that probe counts as lost too: a failing run overstates the loss; a run with none lost is exact.) When the run ends the generator waits up to a minute for the backlog and counts the readings stored against those sent. A sensor keeps one reading per minute, so a batch after the first in a minute adds no row, and the count is of sensor-minutes, not of batches. `deploy/load/iot_check.py` judges it: the freshness, no probe lost, the generator kept 95% of its pace, nothing dropped or refused, 99% of the readings stored. The run also fails if the broker logged `Outgoing messages are being dropped` (the bridge could not keep up). The exit status is 97 then.

## Reading the result

- The latency trends (`ac_read_duration`, `ac_write_duration`) hold **successful answers only**. A refusal takes a few milliseconds, so counting it in would make percentiles look better the more the system fails. Errors are counted on their own (`ac_errors`, `ac_status{class}`, `ac_rate_limited`); a 429 fails the run, because the accounts are separate and no virtual user should meet the limit.
- The report prints, per kind (read, write, sign-in), the requests, the error percentage and the p50, p95, p99 and max of the successful answers, then the status classes seen and the median speed of the error answers. A run with errors is read from that table, not from the percentiles.
- A page that sends the person back to the sign-in page (a lost session) counts as an error, as does a sign-in whose home page does not come back.
- The run also fails if any service logged `write limit not checked`: with Valkey unreachable the Core API lets the write through without checking the limit (it fails open) after about 1.8 seconds, which would make a run look as if there were no limit.
- Postgres connections (`pg_stat_activity` of `ac_load`) and the CPU of each container are in `postgres.csv`. `max_connections` is 200 in the compose stack, and each service's pool has its operations' connections (`pool_max_conns`, else the larger of 4 and the number of CPUs) and 11 more for internal queries and principals (IR951).

## Assumptions to confirm

- The mix of users (customer 70%, partner 15%, technician 10%, HQ 5%) is a placeholder: there is no usage data. The 300 accounts follow it, and the work of a visit is the same for every account of a kind.
- HQ has no web scenario, and the admin app is not measured.
- The data has no telemetry history, no alerts and no devices of its own (the demo seed's few units have some), so telemetry and energy queries are not part of the mix yet.
- The lab server shares its CPU with k6 and with its other services, and its IoT path is the bridge and `demo.trigger`, not IoT Core and its rules: the production IoT path is not measured. The bridge works on 32 workers, a device always on the same one, so one device's messages stay in order (IR694).
- `iot-design` reaches the design's rate of messages with 3,000 devices, not with the 20,000 of §13, so it stores about 105 readings a second where 20,000 devices a minute would store about 667: a sensor keeps one reading a minute, and later batches of a minute are recognised as repeats. The database has not been measured at the design's rate of rows.
- The command scenario uses 20 customers, one command at a time each; the real rate of commands is unknown.
- Device behaviour is the simulator's (the telemetry module of `internal/devicesim`): every device is online, answers at once and never loses its connection.

## Results

| Run | Where | Result |
|---|---|---|
| `smoke` (IR691, 2026-11-09) | a developer's Mac, Docker Desktop, the Go images built there | 0 errors in 139 answers; read p95 43 ms, write p95 11 ms. This checks that the script and the stack work; it is **not a measurement** of the system |
| `web-smoke` (IR692, 2026-11-09) | a developer's Mac | 0 errors in 63 pages and 3 sign-ins; page p95 99 ms, sign-in p95 266 ms. A check of the script and the stack, not a measurement |
| `spike`, `soak`, shortened (`TIME_SCALE` 0.3 / 0.03, `VU_SCALE` 0.3 / 0.2) | a developer's Mac | They ran to the end with 0 errors and printed the window tables; the numbers are of a shortened run on a laptop and are not given here |
| `iot-smoke` (IR693, 2026-11-09) | a developer's Mac | 0 errors in 562 commands; command p95 2.0 s; probe readings stored p95 27 ms, 0 of 109 lost; 10,887 of 10,887 readings stored. A check, not a measurement |
| `iot`, shortened (`TIME_SCALE` 0.2: 2 min 20 s), 3,000 devices a minute | a developer's Mac | 0 errors in 789 commands, round trip p50 1.0 s / p95 2.0 s; probe readings p95 23 ms, 0 of 140 lost; 13,860 of 13,860 readings stored; the broker dropped nothing |
| `iot-design`, 10 minutes, about 330 batches a second (IR694) | a developer's Mac | Every check passes: 3,851 commands with no error, round trip p95 2.0 s; reads p95 5.5 ms, writes p95 7.1 ms; 202,518 batches of 202,534 asked; 65,300 of 65,300 readings stored; probes p95 28 ms, none of 620 lost; the broker dropped nothing. Postgres CPU peaked at 242% (mean 92%). This has the design's rate of messages, **not its rate of rows** (see below). Before IR694 the same scenario failed: 93.5% of the commands and 6.1% of the readings were lost |
| `load` (IR951, 2026-12-03) | GitHub's runner (4 cores) | Passes: 0 errors in 127,692 answers; read p95 31 ms, write p95 26 ms. Before the fix of IR951: 17% errors, read p95 29.5 s |
| `stress`, to 1,500 users (IR951) | GitHub's runner | 0 errors in 340,332 answers; read p50 7.6 ms, p95 3.4 s, with the machine's CPU nearly used up |
| `web`, 285 users (IR951) | GitHub's runner | Passes its only limit, 0 errors in 23,390 answers, but pages are slow: p50 5.9 s, p95 15.5 s, sign-in p95 10.7 s. The machine's CPU was nearly used up, so this does not say how fast the apps are on a larger one |
| `spike` (IR951) | GitHub's runner | Passes: 0 errors; pages p50 2.2 s, p95 5.9 s, sign-in p95 30 s, on a busy CPU |
| `soak`, 285 users for 2 hours (IR951) | GitHub's runner | Passes: 0 errors in 218,940 pages and 285 sign-ins. Pages are slow, as in `web` (p50 4.8 s, p95 11.6 s, CPU nearly used up), but no slower at the end than at the start: p95 13.3 s in the first quarter of an hour, 10.6 s in the last. Database connections stayed at 46–47, and no container's memory kept growing noticeably |
| `iot`, 3,000 devices a minute (IR951) | GitHub's runner | Passes: 0 errors, command round trip p95 2.0 s, probe readings p95 27 ms |
| `iot-design` (IR951) | GitHub's runner | Fails one check: 8 of 619 probe readings were not stored; commands had 0 errors, round trip p95 4.2 s |
| `iot-design` (IR951) | the lab server | Passes: all 65,299 readings and 619 probes stored, probes p95 29 ms; commands 0 errors, round trip p95 2.0 s |
| every other scenario | the lab server | not run yet |

§13 stays PROPOSED until `load` has been run on the lab server and its numbers have been read.
