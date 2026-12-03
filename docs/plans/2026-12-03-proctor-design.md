# Proctor POC — Design

- **Date:** 2026-12-03
- **Status:** Approved, ready for implementation planning

## Goal

A proof-of-concept proctoring page that watches the user's webcam and logs every change in their attention state. Two detectors run at the same time against the same camera feed — one in the browser (MediaPipe, WASM) and one on the server (YuNet via `ort`) — and each keeps its own event log, displayed side by side, so the difference in results is visible moment to moment.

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

**`GET /` — Welcome.** Explains the demo, gives instructions for allowing camera access, and shows the disclaimer: frames are processed in the browser or held in server memory for this session only, and are gone when the session ends or the server restarts. A **Start** button goes to `/proctor`.

**`GET /proctor` — Proctor.** One page with three phases:

1. **Camera.** Request `getUserMedia`. If denied or unavailable, show how to re-enable it instead of a dead end.
2. **Calibration.** "Look at the center of your screen" with a 3-second countdown. The browser averages MediaPipe's yaw, pitch and eye-down scores over the window for its baseline. At the end it posts one frame to `POST /calibration`; the server runs YuNet and stores its own baseline in the session. If either side doesn't see exactly one face, calibration retries.
3. **Live.** Camera preview on top; below it, two columns — **Browser (MediaPipe)** and **Server (YuNet)**. Each column shows its current state badge, last-check latency, a debug readout of the raw numbers relative to baseline (e.g. `yaw +4° · pitch −18° · eyes↓ 0.6`), and its event list, newest first (thumbnail, state, time).

An **End session** button clears both logs and the baseline from the session, stops the camera, and returns to the welcome page with a "Session ended" notice.

Every page load recalibrates, since the camera must restart anyway.

## Routes and handlers

| Method | Path | Handler | Purpose |
| --- | --- | --- | --- |
| GET | `/` | `welcome::show` | Instructions and disclaimer |
| GET | `/proctor` | `proctor::show` | Proctor page; props `browserEvents`, `serverEvents` |
| DELETE | `/proctor` | `proctor::destroy` | End session: clear logs, baseline and last state |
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

`ProctorEvent` is `{ id, state, capturedAt, image }`, where `id` is unique within its list and `image` is the thumbnail data URL. The browser keeps its own baseline in page memory; the server never needs it.

**Request serialization.** The framework saves the whole session after each request, with no documented locking. If a browser-event post and a frame post overlap, the later save can drop the earlier one's event. The frontend routes every request through a single queue so only one is in flight at a time (at most ~100 ms of waiting), which removes the race.

## Server detection

**Stack:** `ort` (ONNX Runtime bindings), `image` (JPEG decode, resize, encode), `base64`. Model: YuNet `face_detection_yunet_2023mar.onnx` from the OpenCV Zoo (MIT, ~230 KB), committed under `resources/models/`.

- The browser grabs a frame every 2.5 seconds and posts it to `POST /frames`. If the previous request is still in flight, that tick is skipped.
- The server decodes the JPEG, runs YuNet, decodes boxes and the five keypoints (eyes, nose tip, mouth corners), and drops low-confidence detections with NMS. The face count gives `NoFace` / `MultipleFaces`.
- For a single face, head pose comes from keypoint geometry, compared against the calibrated baseline:
  - **Yaw ratio:** horizontal offset of the nose from the eye midpoint, divided by the interocular distance.
  - **Pitch ratio:** vertical position of the nose between the eye line and the mouth line.
- If the state differs from `proctor.server_state`, a thumbnail of the frame is appended to `proctor.server_events`. The response is `{ state, event?, elapsedMs, readout }`.
- No debounce beyond the 2.5-second sampling; requiring two matching samples would delay events by 5 seconds. That lag versus the browser is part of what the demo shows.
- The YuNet session loads once as a `#[singleton]` and inference runs on a blocking thread so it doesn't stall the async runtime.
- `POST /frames` without a stored baseline returns 409; the page returns to calibration.

The server sees head pose only, not eye gaze, so eye-only glances at the keyboard are invisible to it. That is an expected difference, not a bug.

## Browser detection

**Stack:** `@mediapipe/tasks-vision` `FaceLandmarker` (Apache-2.0), WASM with GPU delegate and CPU fallback.

- Configured with `numFaces: 2`, `outputFacialTransformationMatrixes: true`, `outputFaceBlendshapes: true`, in VIDEO mode, throttled to ~15 fps.
- Face count gives `NoFace` / `MultipleFaces`. For a single face, yaw and pitch come from the transformation matrix, and the eye-down score is the average of `eyeLookDownLeft` and `eyeLookDownRight`; all are compared against the browser baseline.
  - **Keyboard:** head pitched well down, or pitched moderately down with eyes clearly looking down.
  - **Away:** head turned past the yaw threshold or pitched up.
  - **Screen:** otherwise.
- **Debounce:** a candidate state must hold for 1 second before it is committed. On commit, the browser snapshots a 320×240 JPEG from the video and posts `{ state, image }` to `POST /browser-events`.
- If MediaPipe fails to load (e.g. no WebGL), the browser column shows "unavailable"; the server column carries on.

## Classifiers and tuning

Both classifiers are pure functions (measurements + baseline → state) with their thresholds as named constants at the top of the module. Thresholds are expected to need hand tuning; the per-column debug readout exists to make that possible.

## Error handling

- Camera denied or missing: instructions panel replaces the live view.
- MediaPipe unavailable: browser column shows "unavailable".
- Frame request fails: server column shows an error badge and retries on the next tick.
- Frame before calibration: 409, page returns to calibration.
- Bad or undecodable image: 422.

## Testing

- **Pure classifier tests** (Rust): hand-built keypoints and a baseline in, a state out. Covers screen, keyboard and away exactly, with no model involved.
- **HTTP feature tests** (`#[laravel::test]`): welcome and proctor pages render; `/proctor` carries both lists; image validation returns 422; frames before calibration return 409; calibration stores a baseline or returns 422 with no face; a state change records an event and a repeated state doesn't; both lists cap at 50; browser events append; End session clears everything.
- **Fixture photos:** public-domain photos (Wikimedia Commons) used only for face counting (0, 1, 2). Gaze states are too fragile to assert from real photos and are covered by the pure classifier tests.
- **Frontend:** `npm run types:check` and `npm run check`; the browser classifier is a pure function; end-to-end behaviour is verified by hand in Chrome.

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

- `@mediapipe/tasks-vision` `FaceLandmarker`; decide in planning whether to self-host the WASM and model files or load them from a CDN.
- Browser baseline added to the calibration step; classifier, 1-second debounce, snapshot, `POST /browser-events`; debug readout; "unavailable" state.
- Verification: `npm run types:check`, `npm run check`, manual testing in Chrome.

## Risks and open items

- YuNet's raw output (per-stride score, box and keypoint maps) must be decoded by hand, plus NMS — roughly 100 lines.
- `ort` downloads ONNX Runtime binaries at build time by default; the first build is slower and needs network access.
- Pose from five keypoints may be too coarse for reliable keyboard detection. Fallback: add a dedicated head-pose model (e.g. 6DRepNet, ONNX).
- Thresholds on both sides need hand tuning.
- The `memory` session driver is per-process; multi-instance deploys need `database` or `redis`.
