# veiled-sdk-conformance

Shared OpenAPI 3.1 and Gateway v10 specifications with Node-based server smoke tests and a repository integrity matrix for the 12 official Veiled Bot SDKs (`veiled-official/*`).

## Contents
- `spec/bot-v10.openapi.json` — Live Veiled REST v10 OpenAPI 3.1 specification (95 paths, 162 operations).
- `spec/gateway-v10.schema.json` — Canonical Raw Gateway v10 opcodes, close codes, intents, and dispatch events.
- `server/conformance-server.mjs` — Zero-dependency Node 22 REST v10 + Raw Gateway v10 (`json` & `zlib-stream`) conformance server.
- `test/repository-matrix.mjs` — Verifies all twelve official SDK repositories exist and contain their declared top-level source layouts using clean shallow clones.

The CI workflow tests the Node conformance server and repository presence/layout. It does not execute the twelve SDKs against the server and does not establish cross-language REST, Gateway, interaction, or voice parity. Each SDK repository's CI verifies that SDK independently.

## Run
```bash
node --test test/self-test.mjs
PORT=4910 node server/conformance-server.mjs
node --test test/repository-matrix.mjs
```
