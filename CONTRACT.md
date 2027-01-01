# Veiled Bot SDK 18-Point Behavioral Conformance Contract

Every official Veiled Bot SDK in `veiled-official/*` (JavaScript, Python, Rust, .NET, Java, Kotlin, Go, C++, C, PHP, Ruby, Elixir) is verified against this shared behavioral contract using the live local conformance server (`server/conformance-server.mjs`) and the canonical specifications (`spec/bot-v10.openapi.json` and `spec/gateway-v10.schema.json`).

Repository-layout checks alone are **not** conformance. Each SDK must execute real behavioral tests covering the 18 areas below (machine-readable definition in [`test/behavioral-contract.json`](test/behavioral-contract.json)).

## Contract Matrix

| ID | Area | Category | Conformance Server Scenarios | Acceptance Criteria |
| --- | --- | --- | --- | --- |
| `B01` | Client initialization | Lifecycle | `auth`, `get_me` | Constructs client with bot token, custom REST base URL, Gateway URL, and intents without touching production hosts. |
| `B02` | Bot authentication headers | REST | `auth`, `audit_log_reason` | Sends `Authorization: Bot <token>`, passes `X-Audit-Log-Reason` when requested, and surfaces HTTP `401`. |
| `B03` | REST paths & HTTP methods | REST | `get_me`, `get_guild`, `get_channel` | Uses canonical `/api/v10/...` paths and HTTP methods declared in `spec/bot-v10.openapi.json`. |
| `B04` | Serialization & decoding | REST | `create_message`, `delete_message`, `multipart_upload`, `data_uri_avatar` | Encodes/decodes JSON, `multipart/form-data`, `data:image/*` avatars, and empty `204 No Content` responses. |
| `B05` | Message CRUD & pagination | REST | `create_message`, `get_message`, `list_messages`, `edit_message`, `delete_message` | Supports creating, fetching, paginating (`limit`/`before`/`after`), editing, and deleting messages. |
| `B06` | Room / lane / role / member ops | REST | `get_guild`, `get_channel`, `list_roles`, `create_role`, `list_channels`, `create_channel`, `guilds_join`, `patch_member`, `bulk_ban`, `guild_prune`, `audit_logs`, `automod_create`, `soundboard_create`, `stage_create` | Exercises guild (room), channel (lane), role, member, moderation, and soundboard REST endpoints. |
| `B07` | Application commands | REST | `register_commands`, `command_permissions_v2` | Registers global/guild application commands and updates v2 command permissions. |
| `B08` | Interaction ack / defer / edit / followup | REST | `interaction_callback`, `interaction_get_original`, `interaction_edit_original`, `interaction_delete_original`, `webhook_execute` | Acknowledges/defers interactions via callback, edits/fetches/deletes `@original`, and sends webhook followups. |
| `B09` | Error normalization | Resilience | `oversized_id_400` | Normalizes 4xx/5xx API responses (including `code: 50035` on >20-digit snowflakes) into structured SDK errors. |
| `B10` | 429 rate-limit retry | Resilience | `rate_limit_retry` | Honors HTTP `429`, `Retry-After` / `retry_after`, and `X-RateLimit-*` bucket headers and automatically retries. |
| `B11` | Permission bitfields & large ints | REST | `list_roles`, `create_role`, `oversized_id_400` | Preserves 64-bit snowflakes and permission bitfields safely without precision loss or integer overflow. |
| `B12` | Gateway HELLO / IDENTIFY / heartbeat / ACK | Gateway | `gateway_identify`, `gateway_heartbeat` | Upgrades WebSocket, reads `HELLO` (op 10), sends `IDENTIFY` (op 2) -> `READY`, and exchanges `HEARTBEAT` (op 1) / `HEARTBEAT_ACK` (op 11). |
| `B13` | Dispatch ordering & sequence tracking | Gateway | `gateway_dispatch`, `gateway_request_members` | Preserves event arrival order and monotonically tracks `s` across `READY`, `GUILD_MEMBERS_CHUNK`, and live dispatches. |
| `B14` | Reconnect / RESUME / INVALID_SESSION | Gateway | `gateway_reconnect`, `gateway_resume`, `gateway_invalid_session` | Handles `RECONNECT` (op 7), sends `RESUME` (op 6) with `session_id` + `seq` to replay missed events + `RESUMED`, and handles `INVALID_SESSION` (op 9). |
| `B15` | Intents & event routing | Gateway | `gateway_intents`, `gateway_dispatch` | Encodes Gateway v10 intent bitfields in `IDENTIFY` and routes dispatch events to typed handlers. |
| `B16` | Compression (`zlib-stream`) | Gateway | `gateway_zlib_stream` | Supports continuous `zlib-stream` sync-flush (`0x00 0x00 0xff 0xff`) inflation across consecutive binary frames. |
| `B17` | Explicit unsupported errors | Resilience | `gateway_auth_failed` | Surfaces explicit errors on unsupported features, invalid states, and fatal close codes (`4004`) instead of failing silently. |
| `B18` | Timeouts & cleanup | Lifecycle | `gateway_heartbeat` | Enforces request/socket timeouts and cleanly releases HTTP pools, WebSockets, and heartbeat timers on shutdown. |

## Standard Environment Variables

When invoked via `runners/run-sdk.mjs` or `.github/workflows/behavioral-conformance.yml`, the harness provides:

- `VEILED_CONFORMANCE_DIR` — Absolute path to the `veiled-sdk-conformance` checkout (also mounted side-by-side at `../veiled-sdk-conformance`).
- `VEILED_CONFORMANCE_SERVER` — Absolute path to `server/conformance-server.mjs`.
- `VEILED_CONFORMANCE_BASE_URL` — Live local REST v10 URL (`http://127.0.0.1:<port>/api/v10`).
- `VEILED_CONFORMANCE_GATEWAY_URL` — Live local Gateway v10 URL (`ws://127.0.0.1:<port>/?v=10&encoding=json&compress=zlib-stream`).
- `VEILED_CONFORMANCE_GATEWAY_JSON_URL` — Live local Gateway v10 plain JSON URL (`ws://127.0.0.1:<port>/?v=10&encoding=json`).
- `VEILED_CONFORMANCE_REPORT_URL` — Live report endpoint (`http://127.0.0.1:<port>/__conformance/report`).
- `VEILED_CONFORMANCE_CONTROL_URL` — Live control endpoint (`http://127.0.0.1:<port>/__conformance`).
- `VEILED_CONFORMANCE_PORT` — Ephemeral port bound by the live conformance server.
- `VEILED_CONFORMANCE_TOKEN` — Conformance bot token (`100001.test-secret`).
