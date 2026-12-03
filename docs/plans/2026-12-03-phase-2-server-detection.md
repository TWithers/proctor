# Phase 2 — Server Detection: Implementation Plan

**Goal:** Real camera frames, a calibration step, and real server-side detection with YuNet, replacing the server stand-in. The browser column shows a "not wired yet" note until Phase 3.

**Architecture:** The Proctor page opens the camera, runs a 3-second calibration that posts one frame to `POST /calibration`, then polls `POST /frames` every 2.5 s with frames from the video. The server letterboxes each frame to 640×640, runs YuNet through `ort`, decodes faces and their five keypoints, estimates head pose from keypoint geometry, and classifies it against the calibrated baseline. End session stops the camera and returns to the welcome page with a "Session ended" notice.

**Tech stack:** `ort` 2.0.0-rc.15 (ONNX Runtime 1.31, binaries downloaded at build time), YuNet `face_detection_yunet_2023mar.onnx` (MIT, embedded with `include_bytes!`), `image`.

Design reference: `docs/plans/2026-12-03-proctor-design.md`. Phase 1: `docs/plans/2026-12-03-phase-1-plumbing.md`.

---

## Model facts (probed)

- Input `input`: `[1, 3, 640, 640]` float32, BGR, 0–255, no normalisation.
- Outputs per stride 8 / 16 / 32: `cls_N` and `obj_N` `[1, cells, 1]`, `bbox_N` `[1, cells, 4]`, `kps_N` `[1, cells, 10]`, with `cells = (640 / N)²`.
- Decoding (as OpenCV's `FaceDetectorYN`): score = √(clamp(cls)·clamp(obj)); centre = (col + dx, row + dy)·stride; size = exp(dw, dh)·stride; keypoint = (kx + col, ky + row)·stride. Then greedy NMS (IoU 0.3).
- Keypoint order: right eye, left eye, nose tip, right mouth corner, left mouth corner.

## Task 1: Face detector service

**Create:** `src/proctoring/detector.rs` (replaces the stand-in).

- `FaceDetector` holds `Mutex<Session>` (ONNX Runtime sessions need `&mut` to run); registered with `#[singleton]`, model embedded with `include_bytes!`.
- `detect(image) -> Vec<Face>` runs on `task::spawn_blocking`: letterbox (fit within 640, pad bottom/right), BGR planar tensor, run, decode all three strides, NMS, map back to original image coordinates.
- `Face { score, bounds, landmarks }`.

**Tests:** via HTTP tests with fixture photos (Task 4).

## Task 2: Head pose and classification

**Create:** `src/proctoring/pose.rs`. **Test:** `tests/pose.rs`.

- `HeadPose { yaw, pitch }` from landmarks: level the eye line (undo roll), then yaw = nose offset from the eye midpoint ÷ interocular distance; pitch = nose height ÷ mouth height (both measured from the eye line).
- `classify(pose, baseline)`: away if |Δyaw| > `YAW_AWAY` or Δpitch < −`PITCH_UP`; keyboard if Δpitch > `PITCH_DOWN`; otherwise screen. Starting thresholds from a simple face model: `YAW_AWAY` 0.20 (~27°), `PITCH_DOWN` 0.10 (~19° down), `PITCH_UP` 0.08 (~15° up).
- `assess(faces, baseline) -> Assessment { state, offset }`: 0 faces → no face, 2+ → multiple faces, 1 → classify; `offset` is the pose relative to baseline, for the debug readout.

**Tests (pure):** frontal = screen; head down = keyboard; turned or tilted up = away; roll alone stays screen; face counts map to no face / multiple faces.

## Task 3: `POST /calibration`

**Create:** `src/http/handlers/calibrations.rs`; route. **Test:** `tests/calibrations.rs`.

- Same image rules as frames. Exactly one face required, else 422 on `image` ("We need to see exactly one face to calibrate. We saw N.").
- Stores `proctor.server_baseline`, forgets `proctor.server_state` so the first live frame records an event. Responds `{ baseline }`.

**Tests:** one-face fixture stores a baseline; three-face fixture and a blank frame return 422; bad image returns 422.

## Task 4: Real `POST /frames`

**Modify:** `src/http/handlers/frames.rs`, `src/proctoring/mod.rs` (drop the frame counter; add baseline helpers). **Test:** rewrite `tests/frames.rs`.

- No baseline → 409. Otherwise detect, assess, record on change. Responds `{ state, event, elapsedMs, faces, offset }`.

**Tests:** 409 before calibration; after calibrating on the one-face fixture, the same photo reads as `looking_at_screen` and records an event; a repeat records nothing; three faces → `multiple_faces`; blank → `no_face`; the 50-event cap; image validation.

## Task 5: End session → welcome

**Modify:** `proctor::destroy` redirects to `/` with a flashed status; `tests/proctor.rs`; `Welcome.tsx` shows the shared `status` prop as a notice.

## Task 6: Frontend

- `frames.ts` (replaces `placeholderFrame.ts`): capture a JPEG from the video at 640 px wide (320 for thumbnails), keeping aspect ratio.
- `useCamera.ts`: requests the camera (640×480, front-facing, no audio); status `starting | ready | blocked | unavailable`; retry; stops tracks on unmount.
- `useCalibration.ts`: 3-second countdown → capture → `POST /calibration`; status `counting | checking | failed | done`; retry.
- `useServerDetector.ts`: polls only once calibrated; readout adds faces and Δyaw / Δpitch; a 409 sends the page back to calibration.
- Remove `useFakeBrowserDetector.ts`; the browser column shows "Arrives in phase 3".
- `Proctor.tsx`: mirrored live preview with overlays for camera permission, calibration countdown and failures; End session.

## Task 7: Verify

- `cargo fmt`, `cargo clippy --all-targets`, `cargo test`; `npm run types:check`, `npm run check`, `npm run build`.
- Headless Chrome with a fake camera feed (`--use-fake-device-for-media-stream`) to drive permission → calibration → live polling; real-camera behaviour is for the user to evaluate.

## Evaluation checklist (for the pause)

- Calibration: does it pass with one face, fail clearly otherwise?
- Live: screen / keyboard / away / no face / multiple faces — which trigger reliably, and what do the Δyaw / Δpitch readouts show for each?
- Latency per frame (server ms) and how far behind the server lags real changes.
- End session stops the camera light and lands on the welcome notice.
