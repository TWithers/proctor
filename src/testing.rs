use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use image::{DynamicImage, Rgb, RgbImage};
use laravel::Application;
use laravel::foundation::ApplicationBuilder;

use crate::proctoring::{AttentionState, ProctorEvent, frame};

/// Create a fresh application for tests, reading `.env.testing` or `.env` with the overrides below.
pub fn create() -> Application {
    configure().create()
}

pub fn configure() -> ApplicationBuilder {
    crate::configure()
        .for_testing(env!("CARGO_MANIFEST_DIR"))
        .with_envs([
            ("APP_ENV", "testing"),
            ("APP_DEBUG", "true"),
            ("BCRYPT_ROUNDS", "4"),
            ("BROADCAST_CONNECTION", "discard"),
            ("CACHE_STORE", "memory"),
            ("FEATURE_STORE", "memory"),
            ("INERTIA_SSR", "false"),
            ("MAIL_MAILER", "log"),
            ("OTEL_SDK_DISABLED", "true"),
            ("QUEUE_CONNECTION", "sync"),
            ("SEARCH_ENGINE", "database"),
            ("SESSION_DRIVER", "memory"),
            ("SMS_SENDER", "log"),
            ("WORKFLOW_STORE", "memory"),
        ])
        .refresh_database()
}

/// A real JPEG of the given size, encoded as a data URL the way the browser sends frames.
pub fn jpeg_data_url(width: u32, height: u32) -> String {
    let image = DynamicImage::ImageRgb8(RgbImage::from_pixel(width, height, Rgb([40, 90, 160])));

    frame::encode(&image).expect("a solid-colour image encodes as JPEG")
}

/// A photo from `tests/fixtures`, as a JPEG data URL.
pub fn fixture_data_url(name: &str) -> String {
    let path = format!("{}/tests/fixtures/{name}", env!("CARGO_MANIFEST_DIR"));
    let bytes = std::fs::read(&path).unwrap_or_else(|error| panic!("missing fixture {path}: {error}"));

    format!("{}{}", frame::DATA_URL_PREFIX, STANDARD.encode(bytes))
}

/// Events numbered from 1, for seeding a session's event log.
pub fn proctor_events(count: u64, state: AttentionState) -> Vec<ProctorEvent> {
    (1..=count)
        .map(|id| ProctorEvent {
            id,
            state,
            captured_at: laravel::now().timestamp(),
            image: jpeg_data_url(32, 24),
        })
        .collect()
}
