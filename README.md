# veiled-sdk-conformance

Shared OpenAPI 3.1 and Gateway v10 specifications and executable SDK smoke contracts for the 12 official Veiled Bot SDKs (`veiled-official/*`).

## Contents
- `spec/bot-v10.openapi.json` — Live Veiled REST v10 OpenAPI 3.1 specification (95 paths, 162 operations).
- `spec/gateway-v10.schema.json` — Canonical Raw Gateway v10 opcodes, close codes, intents, and dispatch events.
- `server/conformance-server.mjs` — Zero-dependency Node 22 REST v10 + Raw Gateway v10 (`json` & `zlib-stream`) conformance server.
- `test/repository-matrix.mjs` — Verifies all twelve official SDK repositories and their declared source layouts from clean shallow checkouts of the pinned commits.
- `test/live-sdk-contracts.mjs` and `test/probes/` — Load or compile each SDK and exercise authenticated current-user lookup, message create/edit/delete, 429 retry and unauthorized error handling against a fresh server. Python, Rust, .NET, Java, Go, PHP, Ruby, Kotlin and Elixir also check compressed Gateway identify, heartbeat acknowledgement and resume on a fresh connection. JavaScript checks native Socket.IO authentication, event acknowledgement, reconnect and an ephemeral deferred command reply with duplicate acknowledgement rejection. C and C++ include socket drivers on the pinned candidate branches. Check the live probe results for transport coverage. The Elixir probe uses JSON with zlib-stream because the local server does not decode ETF frames. Durable recovery against production infrastructure remains outside these smoke contracts.

## Run
```bash
node --test test/self-test.mjs
PORT=4910 node server/conformance-server.mjs
node --test test/repository-matrix.mjs
SDK_ROOT=/path/to/sdk-checkouts node --test test/live-sdk-contracts.mjs
```

Name each checkout as in `test/sdk-matrix.json`. Build JavaScript with `npm ci && npm run build` and install Python with `python -m pip install .` in the environment used by the runner. Other probes require Go, Rust, .NET 8, JDK 21, C/C++ compilers with libcurl/OpenSSL/zlib development headers, PHP 8.3, Ruby 3.3, Gradle 8.14 with JDK 21, and Elixir 1.17. `SDK_NAMES` selects a comma-separated subset. Without `SDK_ROOT`, live cases are explicitly skipped. Set `CARGO_TARGET_DIR` to reuse a Rust build cache.

CI runs live probes in separate language jobs against immutable release PR commits pinned in `test/sdk-matrix.json`. The CI jobs build and consume candidate distributions through npm tarballs, Python wheels, Rust crates, NuGet packages, Java JARs, Kotlin Maven artifacts, Go module ZIPs, Composer archives, Ruby gems, Hex archives and C/C++ CMake installations. These are local candidate artifacts, and public registry installation still requires post-release verification. The checkout is verified against the pin. These smoke contracts do not establish exhaustive REST, Gateway, interaction, voice or Discord migration parity. Repository layout checks and each SDK's own suite provide separate evidence.

After merging a release PR, replace its `sha` with the verified merge commit, update the release matrix and rerun all live jobs. Keep the full 40-character SHA and update the `pr` reference when preparing a new candidate. Use `node test/sdk-pin.mjs` to validate the manifest and `node test/sdk-pin.mjs <sdk>` to inspect a pin.

Each live CI job records the exact SDK commit and conformance commit in its job summary. Set `REQUIRE_LIVE_SDK=1` with `SDK_ROOT` and `SDK_NAMES` to fail if the live configuration is missing. The server records rejected authentication separately and the runner requires that scenario for every SDK.

After publishing, update `test/registry-targets.json` to the intended versions and run `node test/verify-registry.mjs`. The command exits nonzero for unavailable or unverifiable artifacts. Run `node --test test/verify-registry.test.mjs` for offline tests.

See [Public release procedure](RELEASE_RUNBOOK.md) for credentials, ordering and post-release verification.

## Live specification drift

Run `node test/verify-live-spec.mjs` to compare all operation definitions and
shared OpenAPI sections with the public bot API. The weekly workflow reports
drift and network failures. This compares published specifications, and does not
prove runtime behavior for every operation.
