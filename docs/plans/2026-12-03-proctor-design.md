# Proctor POC — Design

- **Date:** 2026-12-03
- **Status:** Approved, ready for implementation planning

## Goal

A proof-of-concept proctoring page that watches the user's webcam and logs every change in their attention state. Two detectors run at the same time against the same camera feed — one in the browser (MediaPipe, WASM) and one on the server (the same MediaPipe model through its native library) — and each keeps its own event log, displayed side by side, so the difference in results is visible moment to moment.

**Non-goals:** authentication, persistent storage, video recording, tab-switch detection, production hardening.

## Attention states

Both detectors classify into the same five states:

| State | Meaning | Tone |
| --- | --- | --- |
| `NoFace` | No face detected | Bad |
| `MultipleFaces` | Two or more faces | Bad |
| `LookingAtScreen` | One face, head and eyes within the screen thresholds of the baseline | Good |
| `LookingAtKeyboard` | One face, head (and, in the browser, eyes) pitched down past the keyboard threshold | Neutral |
| `LookingAway` | One face, head turned past the yaw threshold or pitched up | Bad |

`NoFace` and `MultipleFaces` take priority; gaze is only classified when exactly one face is present. On the wire, states serialize as snake_case (`no_face`, `multiple_faces`, …).

## User flow

**`GET /` — Welcome.** Explains the demo, gives instructions for allowing camera access, and shows the disclaimer: frames are processed in the browser or held in server memory for this session only, and are gone when the session ends or the server restarts. A **Start session** button posts to `/proctor`, which clears any earlier session and opens a fresh one.

**`GET /proctor` — Proctor.** One page with three phases:

1. **Camera.** Request `getUserMedia`. If denied or unavailable, show how to re-enable it instead of a dead end.
2. **Calibration.** "Look at the center of your screen" with a 3-second countdown. The browser averages MediaPipe's yaw, pitch and eye-down scores over the window for its baseline. At the end it posts one frame to `POST /calibration`; the server runs MediaPipe on it and stores its own baseline in the session. If either side doesn't see exactly one face, calibration retries.
3. **Live.** Camera preview on top; below it, two columns — **Browser (MediaPipe, WASM)** and **Server (MediaPipe, native)**. Each column shows its current state badge, last-check latency, a debug readout of the raw numbers relative to baseline (e.g. `yaw +4° · pitch −18° · eyes↓ 0.6`), and its event list, newest first (thumbnail, state, time).

An **End session** button stops both detectors, posts what the page measured to `POST /proctor/summary`, and reloads. The page then shows the ended session: the camera is off, the ribbon is frozen at the end time, both event logs stay, and each column shows its totals in place of the live readout:

- **Browser:** average model time, average rate (fps), frames analyzed, events logged.
- **Server:** average server time, average round trip, frames analyzed, events logged.

The page measures the timings and frame counts; the server adds each log's event count from the last event id, so events past the 50-event cap still count. A reload keeps the ended view. **Start session** posts to `/proctor`, clearing everything and starting over with calibration.

Every page load recalibrates, since the camera must restart anyway.

## Routes and handlers

| Method | Path | Handler | Purpose |
| --- | --- | --- | --- |
| GET | `/` | `welcome::show` | Instructions and disclaimer |
| GET | `/proctor` | `proctor::show` | Proctor page; props `browserEvents`, `serverEvents`, `summary` (null while live) |
| POST | `/proctor` | `proctor::store` | Start session: clear the last session's logs, baseline, state and summary |
| POST | `/proctor/summary` | `summaries::store` | End session: store the stats, keep both logs, forget the baseline |
| POST | `/calibration` | `calibrations::store` | Compute and store the server baseline from one frame |
| POST | `/frames` | `frames::store` | Run server detection on one frame; record an event if the state changed |
| POST | `/browser-events` | `browser_events::store` | Record a state change the browser detected |

The skeleton's `/greetings/{name}` demo route and the Welcome page's WebGPU terrain demo (`resources/js/welcome/`, `vgpu` packages) are removed.

`POST` endpoints are called with Inertia v3's `useHttp` and return JSON. A full Inertia visit every 2.5 seconds would mean a redirect and page reload per frame. On page load, both event lists arrive as Inertia props, so a refresh keeps the history.

## Request payloads

Images travel as JPEG data URLs in JSON bodies, not multipart. The framework streams multipart uploads to temp files on disk; JSON bodies stay in memory (2 MB limit), which keeps the "nothing persisted" promise.

- Frames: 640×480 JPEG, roughly 40–60 KB encoded.
- Event thumbnails: 320×240 JPEG.
- Validation: the image must be a `data:image/jpeg;base64,` string under 1 MB that decodes as a JPEG; otherwise 422.

## Session storage

`SESSION_DRIVER=memory` (in `.env` and `.env.example`): sessions live in process memory and vanish on restart. A deploy that needs more than one process can switch to the `database` or `redis` driver.

| Key | Value |
| --- | --- |
| `proctor.browser_events` | `Vec<ProctorEvent>`, capped at 50, oldest dropped |
| `proctor.server_events` | `Vec<ProctorEvent>`, capped at 50, oldest dropped |
| `proctor.server_baseline` | Baseline yaw and pitch ratios from calibration |
| `proctor.server_state` | Last server-detected state |
| `proctor.summary` | The ended session's stats; present only once it has ended |

`ProctorEvent` is `{ id, state, capturedAt, image }`, where `id` is unique within its list and `image` is the thumbnail data URL. The browser keeps its own baseline in page memory; the server never needs it.

**Request serialization.** The framework saves the whole session after each request, with no documented locking. If a browser-event post and a frame post overlap, the later save can drop the earlier one's event. The frontend routes every request through a single queue so only one is in flight at a time (at most ~100 ms of waiting), which removes the race.

## Server detection

**Stack:** the [`mediapipe`](https://crates.io/crates/mediapipe) crate (Rust bindings to the MediaPipe Tasks C API), `image` (JPEG decode, resize, encode), `base64`. Model: the same `face_landmarker.task` the browser loads, from `resources/models/`, embedded with `include_bytes!`. Phase 2 used YuNet through `ort`; phase 4 replaced it so both columns run the same model.

- The crate `dlopen`s Google's prebuilt `libmediapipe` (0.10.35) instead of linking it. On first use it downloads the library (about 50 MB) from the official MediaPipe PyPI wheel, checks a pinned SHA-256, and caches it under `~/.cache/mediapipe-rs/`. Prebuilt copies exist for macOS arm64 and Linux x86_64; elsewhere, point `MEDIAPIPE_LIB` at a library built from source. On Linux the library needs OpenGL ES and EGL even on the CPU (`libgles2` and `libegl1` on Debian or Ubuntu), so CI and any server install them.
- The browser grabs a frame every 2.5 seconds and posts it to `POST /frames`. If the previous request is still in flight, that tick is skipped.
- The server decodes the JPEG and runs the face landmarker in **image mode**, with `num_faces = 2`, blendshapes and transformation matrices on. Image mode keeps no tracking state, so one landmarker, behind a mutex, serves every session.
- The face count gives `NoFace` / `MultipleFaces`. For a single face, yaw and pitch come from the transformation matrix and the eye-down score from the `eyeLookDown` blendshapes, exactly as in the browser.
- `src/proctoring/pose.rs` mirrors `resources/js/proctor/browserPose.ts`: same thresholds, same keyboard rule combining head and eyes. Change one, change the other.
- If the state differs from `proctor.server_state`, a thumbnail of the frame is appended to `proctor.server_events`. The response is `{ state, event, faces, offset, elapsedMs }`, where `offset` is the pose relative to the baseline (`yaw`, `pitch`, `eyesDown`).
- No debounce beyond the 2.5-second sampling; requiring two matching samples would delay events by 5 seconds. That lag versus the browser is part of what the demo shows.
- The landmarker loads once as a `#[singleton]`, and building and inference both run on blocking threads, so neither the library download nor a frame stalls the async runtime.
- `POST /frames` without a stored baseline returns 409; the page returns to calibration.

What still differs between the columns: the browser runs about 15 times a second in video mode (tracking between frames) and holds a state for a second before logging it; the server runs once every 2.5 seconds in image mode and logs immediately. The browser's baseline is the median over the countdown; the server's comes from the single frame posted at its end.

## Browser detection

**Stack:** `@mediapipe/tasks-vision` 1.3 `FaceLandmarker` (Apache-2.0), WASM with GPU delegate and CPU fallback. The WASM loader, WASM binary and `face_landmarker.task` model (committed under `resources/models/`) are imported with Vite's `?url`, so the app serves them itself and visitors' browsers never contact Google or a CDN. The module is loaded with a dynamic import, so it doesn't delay the page.

- Configured with `numFaces: 2`, `outputFacialTransformationMatrixes: true`, `outputFaceBlendshapes: true`, in VIDEO mode, throttled to ~15 fps.
- Face count gives `NoFace` / `MultipleFaces`. For a single face, yaw and pitch come from the transformation matrix, and the eye-down score is the average of `eyeLookDownLeft` and `eyeLookDownRight`; all are compared against the browser baseline.
  - **Keyboard:** head and eyes add up: `max(0, Δpitch) / 20° + max(0, ΔeyesDown) / 0.45 ≥ 1`. The head well down, the eyes well down, or half of each all count.
  - **Away:** head turned past the yaw threshold or pitched up.
  - **Screen:** otherwise.
- **Debounce:** a candidate state must hold for 1 second before it is committed. On commit, the browser snapshots a 320×240 JPEG from the video and posts `{ state, image }` to `POST /browser-events`.
- If MediaPipe fails to load (e.g. no WebGL), the browser column shows "unavailable"; the server column carries on.
- **Calibration:** the browser samples every frame during the countdown and takes the median pose, as long as most frames saw exactly one face. Its baseline only takes effect once the server has calibrated too, so neither logs on its own.
- **Face size:** MediaPipe's detector is Google's short-range model. Faces narrower than about 70 px in a 640-wide frame (roughly 11% of the width) go unseen, whatever the confidence settings. A second person close behind the test taker is caught; someone across the room is not. Since phase 4 the server runs the same model, so it has the same limit.

## Classifiers and tuning

Both classifiers are pure functions (measurements + baseline → state) with their thresholds as named constants at the top of the module. Thresholds are expected to need hand tuning; the per-column debug readout exists to make that possible.

## Error handling

- Camera denied or missing: instructions panel replaces the live view.
- MediaPipe unavailable: browser column shows "unavailable".
- Frame request fails: server column shows an error badge and retries on the next tick.
- Frame before calibration: 409, page returns to calibration.
- Bad or undecodable image: 422.

## Testing

- **Pure classifier tests** (Rust): hand-built transformation matrices and a baseline in, a state out, mirroring the browser's tests. Covers screen, keyboard and away exactly, with no model involved.
- **HTTP feature tests** (`#[laravel::test]`): welcome and proctor pages render; `/proctor` carries both lists; image validation returns 422; frames before calibration return 409; calibration stores a baseline or returns 422 with no face; a state change records an event and a repeated state doesn't; both lists cap at 50; browser events append; End session clears everything.
- **Fixture photos:** public-domain NASA photos, framed at 640×480 like camera frames, used only for face counting (0, 1, 2). Gaze states are too fragile to assert from real photos and are covered by the pure classifier tests.
- **Frontend:** `npm run types:check` and `npm run check`; the browser classifier is a set of pure functions (pose from the matrix, classify, baseline, hold-before-logging) unit-tested with `npm test` (Vitest via Vite+); end-to-end behaviour is verified by hand in Chrome.

## Phases

### Phase 1 — Plumbing with fakes

Stand up the whole loop without a camera or models, to see real payload sizes, latency and session behaviour before the detection work.

- Welcome page (instructions, disclaimer, Start) and Proctor page (two columns, badges, event lists, End session).
- `SESSION_DRIVER=memory`; remove the greetings route and terrain demo.
- A placeholder frame is drawn on a canvas (e.g. gradient plus timestamp) and encoded to a 640×480 JPEG data URL — the same canvas → JPEG path Phase 2 uses for video frames.
- **Server column:** polls `POST /frames` every 2.5 seconds. The server validates and decodes the JPEG for real, then a stand-in detector returns a deterministic state sequence that changes every few frames. It compares against the last state, thumbnails the frame and records the event.
- **Browser column:** a stand-in detector changes state at random intervals and posts to `POST /browser-events`, so the two-list layout and the request queue are exercised before real detection.
- Tests: page renders, payload validation, change/no-change recording, list caps, browser events, End session.

### Phase 2 — Server detection

- Camera phase (`getUserMedia`, denied state); frames now come from the video element.
- Calibration phase and `POST /calibration` (server baseline only).
- `ort` + YuNet singleton, keypoint pose classifier, debug readout; `POST /frames` returns 409 before calibration.
- The browser column shows a "not wired yet" placeholder rather than fake data next to real results.
- Tests: pure classifier tests, calibration tests, frame tests with fixture photos.

### Phase 3 — Browser detection

- `@mediapipe/tasks-vision` `FaceLandmarker`, with the WASM and model self-hosted (decided at the start of the phase).
- Browser baseline added to the calibration step; classifier, 1-second debounce, snapshot, `POST /browser-events`; debug readout; "unavailable" state.
- Verification: `npm test`, `npm run types:check`, `npm run check`, manual testing in Chrome.

### Phase 4 — The same model on the server

- Replace YuNet and `ort` with the `mediapipe` crate running `face_landmarker.task`, so the server reads head pose and eyes like the browser.
- Port the browser classifier to `src/proctoring/pose.rs`; the server readout shows yaw, pitch and eyes down in the same units.
- Remove the YuNet model and keypoint-pose code; fixtures become 640×480 frames, with a closer two-face crop since MediaPipe misses small faces.

## Risks and open items

- The `mediapipe` crate is young (0.1.0, one maintainer). It loads a native library at runtime, so a missing or mismatched `libmediapipe` shows up on first detection, not at build time.
- The first detection on a fresh machine downloads `libmediapipe` (about 50 MB). Deployments should warm the cache or set `MEDIAPIPE_LIB`; there is no prebuilt library for Linux arm64.
- The classifier lives twice, in Rust and TypeScript; their thresholds must change together.
- Thresholds on both sides need hand tuning.
- Both detectors miss small, distant faces (see Browser detection).
- The `memory` session driver is per-process; multi-instance deploys need `database` or `redis`.
