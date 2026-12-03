use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageFormat};

pub const DATA_URL_PREFIX: &str = "data:image/jpeg;base64,";

/// Roughly 1 MB of JPEG once base64-encoded.
pub const MAX_DATA_URL_LENGTH: usize = 1_400_000;

const THUMBNAIL_WIDTH: u32 = 320;
const THUMBNAIL_HEIGHT: u32 = 240;
const JPEG_QUALITY: u8 = 70;

#[derive(Debug, thiserror::Error)]
pub enum FrameError {
    #[error("the image isn't a JPEG data URL")]
    NotJpegDataUrl,
    #[error("the image isn't valid base64")]
    Base64(#[from] base64::DecodeError),
    #[error("the image isn't a readable JPEG")]
    Image(#[from] image::ImageError),
}

pub fn decode(data_url: &str) -> Result<DynamicImage, FrameError> {
    let encoded = data_url
        .strip_prefix(DATA_URL_PREFIX)
        .ok_or(FrameError::NotJpegDataUrl)?;

    let bytes = STANDARD.decode(encoded)?;

    Ok(image::load_from_memory_with_format(&bytes, ImageFormat::Jpeg)?)
}

pub fn thumbnail(image: &DynamicImage) -> Result<String, FrameError> {
    encode(&image.thumbnail(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT))
}

pub fn encode(image: &DynamicImage) -> Result<String, FrameError> {
    let mut bytes = Vec::new();

    JpegEncoder::new_with_quality(&mut bytes, JPEG_QUALITY).encode_image(&image.to_rgb8())?;

    Ok(format!("{DATA_URL_PREFIX}{}", STANDARD.encode(bytes)))
}
