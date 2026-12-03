use image::DynamicImage;

use super::AttentionState;

const FRAMES_PER_STATE: u64 = 3;

const CYCLE: [AttentionState; 6] = [
    AttentionState::LookingAtScreen,
    AttentionState::LookingAtKeyboard,
    AttentionState::LookingAtScreen,
    AttentionState::LookingAway,
    AttentionState::NoFace,
    AttentionState::MultipleFaces,
];

/// Stand-in until real detection lands: walks a fixed cycle of states, ignoring the image...
pub fn detect(_image: &DynamicImage, frame_number: u64) -> AttentionState {
    let step = (frame_number / FRAMES_PER_STATE) % CYCLE.len() as u64;

    CYCLE[step as usize]
}
