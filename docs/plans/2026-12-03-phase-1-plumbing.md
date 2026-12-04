# Phase 1 — Plumbing with Fakes: Implementation Plan

**Goal:** The full welcome → proctor loop running end to end with stand-in detectors, no camera and no models.

**Architecture:** The Proctor page draws a placeholder frame on a canvas and encodes it as a JPEG data URL. A server poller posts it to `POST /frames` every 2.5 s, where the server decodes and thumbnails it for real, asks a deterministic stand-in detector for a state, and records an event in the session when the state changes. A stand-in browser detector posts random state changes to `POST /browser-events`. Every request goes through one client-side queue. Both event logs live in a `memory` session.

**Tech stack:** Laravel for Rust 0.1.5, `image` (JPEG only) + `base64` crates, Inertia v3 + React + Tailwind. Requests use Inertia's `http` client (re-exported from `@inertiajs/react`), which sends the XSRF header and `Accept: application/json`, so validation failures come back as 422 JSON and never flash the image into the session as old input.

Design reference: `docs/plans/2026-12-03-proctor-design.md`.

---

## Task 1: Branch and skeleton cleanup

- `git switch -c phase-1-plumbing`
- `.env`, `.env.example`: `SESSION_DRIVER=memory`.
- Remove the greetings demo: `src/http/handlers/greetings.rs`, its route, `tests/greetings.rs`.
- Remove the terrain demo: `resources/js/welcome/`, `wgslVitePlugin` in `vite.config.ts`, the `vgpu` and `@vgpu/wgsl` packages, and any assets or tsconfig entries only it used.
- Add crates: `image` (default features off, `jpeg`) and `base64`.

**Verify:** `cargo test`, `npm run types:check` pass (Welcome still compiles until Task 6 replaces it).

## Task 2: Proctoring domain module

**Create:** `src/proctoring/mod.rs`, `src/proctoring/frame.rs`, `src/proctoring/detector.rs`; register `pub mod proctoring` in `src/lib.rs`.

- `AttentionState` enum (`NoFace`, `MultipleFaces`, `LookingAtScreen`, `LookingAtKeyboard`, `LookingAway`), snake_case on the wire, derives `Enum` so it validates as input.
- `Detector` enum (`Browser`, `Server`), mapping to session keys `proctor.browser_events` / `proctor.server_events`.
- `ProctorEvent { id, state, captured_at, image }`, camelCase on the wire; `id` is last id + 1 within its list.
- Session log functions: `events(session, detector)`, `record(session, detector, state, image) -> ProctorEvent` (appends, keeps the newest 50), `clear(session)` (forgets `proctor`).
- `frame.rs`: parse a `data:image/jpeg;base64,` URL → decoded image (error if base64 or JPEG decoding fails); `thumbnail(image) -> String` (fit within 320×240, JPEG, data URL).
- `detector.rs` (stand-in): `detect(image, frame_number) -> AttentionState` walking a fixed cycle (screen, keyboard, screen, away, no face, multiple faces), advancing every 3 frames. Phase 2 replaces the body.

**Tests:** none here; the cap, id sequencing and decoding are covered through the HTTP tests in Tasks 3–4.

## Task 3: `POST /frames`

**Create:** `src/http/handlers/frames.rs`; route in `src/routes/web.rs`. **Test:** `tests/frames.rs`.

- Input `StoreFrame { image }`: `required`, `starts_with("data:image/jpeg;base64,")`, `max_length` ≈ 1 MB encoded. Decode failure → `invalid!(image => …)`.
- Reads and bumps `proctor.server_frames`, runs `detect`, compares with `proctor.server_state`; on change, records an event with a thumbnail of the frame.
- Responds `{ state, event, elapsedMs }` (`event` is `null` when unchanged).
- Test-only helper in `src/testing.rs`: `jpeg_data_url(width, height)` builds a real JPEG data URL.

**Tests (write first, watch fail, implement):**
- First frame records a `looking_at_screen` event with a JPEG thumbnail.
- A second frame in the same session (cookies carried) records nothing.
- The fourth frame records the next state in the cycle.
- Missing image, wrong prefix, and undecodable base64/JPEG each return 422 on `image`.
- With 50 server events seeded in the session, a state change keeps the list at 50 and drops the oldest.

## Task 4: `POST /browser-events`

**Create:** `src/http/handlers/browser_events.rs`; route. **Test:** `tests/browser_events.rs`.

- Input `StoreBrowserEvent { state: AttentionState, image }`, same image rules; image must decode, stored as sent (already thumbnail-sized).
- Responds `{ event }`.

**Tests:** records an event; unknown state → 422; bad image → 422; caps at 50.

## Task 5: `GET /proctor` and `DELETE /proctor`

**Create:** `src/http/handlers/proctor.rs`; routes. **Test:** `tests/proctor.rs`. **Modify:** `src/http/handlers/welcome.rs` (drop the `laravelVersion` prop), `tests/welcome.rs` (assert the `Welcome` component).

- `show` renders `Proctor` with `browserEvents` and `serverEvents` from the session.
- `destroy` clears the session's proctor data and redirects to `/proctor`.

**Tests:** empty page has both lists empty; seeded session renders both lists; delete clears everything and redirects.

## Task 6: Frontend

Load the `inertia-frontend` skill and `frontend-design:frontend-design` for visual direction.

**Create:** `resources/js/pages/Proctor.tsx`, and in `resources/js/proctor/`:
- `types.ts` — `AttentionState`, `ProctorEvent`, labels and tones (good / neutral / bad).
- `requestQueue.ts` — `send<T>(method, url, data)`: chains every request on one promise so only one is in flight; uses `http.getClient().request` with `Accept: application/json`; parses JSON; rejects with status and validation errors on failure.
- `placeholderFrame.ts` — draws an animated placeholder on a canvas (gradient + timestamp) and encodes 640×480 / 320×240 JPEG data URLs.
- `useServerDetector.ts` — 2.5 s interval, skips a tick while a request is in flight, tracks state, round-trip and server ms, error, and the server event list.
- `useFakeBrowserDetector.ts` — every 4–10 s picks a different random state, snapshots a 320×240 thumbnail, posts to `/browser-events`, tracks state and the browser event list.
- `DetectorColumn.tsx` — title, state badge, latency line, event list newest first (thumbnail, state, time).

**Replace:** `resources/js/pages/Welcome.tsx` — what the demo does, camera instructions (for Phase 2), the privacy disclaimer, Start → `/proctor`.

`Proctor.tsx`: the placeholder canvas as the "camera" preview, the two columns, an End session button (`router.delete('/proctor')`), and a note that Phase 1 uses stand-in detectors.

## Task 7: Verify

- `cargo fmt`, `cargo clippy --all-targets`, `cargo test`
- `npm run types:check`, `npm run check`, `npm run build`
- Run the app and check in Chrome: welcome → proctor, server events appear about every 7.5 s, browser events appear at random, End session clears both, a refresh keeps the lists, no request overlap in the network panel.

## Evaluation checklist (for the pause)

- Frame payload size and round-trip time per poll.
- Event cadence in both columns; list cap; refresh persistence; End session.
- Overall layout before real detection lands in Phase 2.
