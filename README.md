# veiled-sdk-conformance

Shared OpenAPI 3.1 + Gateway v10 behavioral conformance harness for all 12 official Veiled Bot SDKs (`veiled-official/*`).

## Contents
- `spec/bot-v10.openapi.json` — Live Veiled REST v10 OpenAPI 3.1 specification (95 paths, 162 operations).
- `spec/gateway-v10.schema.json` — Canonical Raw Gateway v10 opcodes, close codes, intents, and dispatch events.
- `CONTRACT.md` & `test/behavioral-contract.json` — Shared 18-point behavioral conformance contract (`B01`–`B18`) covering REST, Gateway v10, resilience, and lifecycle requirements.
- `server/conformance-server.mjs` — Zero-dependency Node 22 REST v10 + Raw Gateway v10 (`json` & `zlib-stream`) conformance server with control endpoints (`/__conformance/report`, `/__conformance/dispatch`, `/__conformance/reconnect`, `/__conformance/reset`).
- `runners/run-sdk.mjs` — 12-language behavioral conformance runner that boots `server/conformance-server.mjs`, executes each SDK's real test/conformance suite in sibling layout (`../veiled-sdk-conformance`), and emits a structured JSON pass/fail and contract-coverage report.
- `test/self-test.mjs` — Exercises REST v10, rate-limit retry, pagination, interactions, and governance endpoints.
- `test/gateway-v10.test.mjs` — Exercises Gateway v10 WebSocket upgrade, `HELLO`, `IDENTIFY`/`READY`, `HEARTBEAT`/`ACK`, ordered dispatch & sequence tracking, `RECONNECT`, `RESUME` + missed-event replay, `INVALID_SESSION`, auth close `4004`, and continuous `zlib-stream` framing.
- `test/contract-validation.test.mjs` — Validates `spec/bot-v10.openapi.json`, `spec/gateway-v10.schema.json`, server-to-OpenAPI route parity, `test/behavioral-contract.json`, and `test/sdk-matrix.json`.
- `test/repository-matrix.mjs` — Verifies all twelve official SDK repositories and their declared source layouts from clean shallow clones.
- `.github/workflows/behavioral-conformance.yml` — 12-language CI matrix running each SDK's real test/conformance suite side-by-side against `veiled-sdk-conformance`.

## Run
```bash
node --test test/self-test.mjs test/gateway-v10.test.mjs test/contract-validation.test.mjs
PORT=4910 node server/conformance-server.mjs
node runners/run-sdk.mjs --list
node runners/run-sdk.mjs --sdk veiled.js --sdk-dir ../veiled.js --report reports/veiled.js.json
node --test test/repository-matrix.mjs
```
