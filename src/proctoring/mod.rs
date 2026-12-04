pub mod detector;
pub mod frame;
pub mod pose;

use laravel::prelude::*;
use laravel::time::Timestamp;
use serde::{Deserialize, Serialize};

use self::pose::HeadPose;

const MAX_EVENTS: usize = 50;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Enum)]
#[serde(rename_all = "snake_case")]
pub enum AttentionState {
    NoFace,
    MultipleFaces,
    LookingAtScreen,
    LookingAtKeyboard,
    LookingAway,
}

#[derive(Clone, Copy, Debug)]
pub enum Detector {
    Browser,
    Server,
}

impl Detector {
    fn events_key(self) -> &'static str {
        match self {
            Self::Browser => "proctor.browser_events",
            Self::Server => "proctor.server_events",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProctorEvent {
    pub id: u64,
    pub state: AttentionState,
    pub captured_at: Timestamp,
    pub image: String,
}

/// What each detector measured, kept once the session ends so the page can show it alongside both logs.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub ended_at: Timestamp,
    /// Missing when the in-browser detector never started.
    pub browser: Option<BrowserStats>,
    pub server: ServerStats,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BrowserStats {
    pub frames: u64,
    pub average_fps: Option<f64>,
    pub average_model_ms: Option<f64>,
    pub events: u64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerStats {
    pub frames: u64,
    pub average_server_ms: Option<f64>,
    pub average_round_trip_ms: Option<f64>,
    pub events: u64,
}

pub fn events(session: &Session, detector: Detector) -> Vec<ProctorEvent> {
    session.get(detector.events_key()).unwrap_or_default()
}

pub fn record(session: &Session, detector: Detector, state: AttentionState, image: String) -> ProctorEvent {
    let mut events = events(session, detector);

    let event = ProctorEvent {
        id: events.last().map_or(1, |last| last.id + 1),
        state,
        captured_at: laravel::now().timestamp(),
        image,
    };

    events.push(event.clone());

    let overflow = events.len().saturating_sub(MAX_EVENTS);
    events.drain(..overflow);

    session.put(detector.events_key(), events);

    event
}

pub fn server_baseline(session: &Session) -> Option<HeadPose> {
    session.get("proctor.server_baseline")
}

/// Stores the server's baseline pose and forgets its last state, so the first live frame records an event.
pub fn calibrate_server(session: &Session, baseline: HeadPose) {
    session.put("proctor.server_baseline", baseline);
    session.forget("proctor.server_state");
}

/// Remembers the server's latest state, returning whether it differs from the one before.
pub fn server_state_changed(session: &Session, state: AttentionState) -> bool {
    let previous: Option<AttentionState> = session.get("proctor.server_state");

    session.put("proctor.server_state", state);

    previous != Some(state)
}

/// How many events a detector has logged this session, counting those dropped past the cap.
pub fn events_logged(session: &Session, detector: Detector) -> u64 {
    events(session, detector).last().map_or(0, |last| last.id)
}

pub fn summary(session: &Session) -> Option<Summary> {
    session.get("proctor.summary")
}

/// Keeps both logs with the summary, and forgets the baseline so the server reads no more frames.
pub fn end(session: &Session, summary: &Summary) {
    session.put("proctor.summary", summary);
    session.forget("proctor.server_baseline");
    session.forget("proctor.server_state");
}

pub fn clear(session: &Session) {
    session.forget("proctor");
}
