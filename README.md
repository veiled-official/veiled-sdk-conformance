# veiled-sdk-conformance

Shared OpenAPI 3.1 + Gateway v10 conformance harness for all 12 official Veiled Bot SDKs (`veiled-official/*`).

## Contents
- `spec/bot-v10.openapi.json` — Live Veiled REST v10 OpenAPI 3.1 specification (95 paths, 162 operations).
- `spec/gateway-v10.schema.json` — Canonical Raw Gateway v10 opcodes, close codes, intents, and dispatch events.
- `server/conformance-server.mjs` — Zero-dependency Node 22 REST v10 + Raw Gateway v10 (`json` & `zlib-stream`) conformance server.
- `test/repository-matrix.mjs` — Verifies all twelve official SDK repositories and their declared source layouts from clean shallow clones.

## Run
```bash
node --test test/self-test.mjs
PORT=4910 node server/conformance-server.mjs
node --test test/repository-matrix.mjs
```
