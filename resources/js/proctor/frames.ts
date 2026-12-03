export const FRAME_WIDTH = 640;
export const THUMBNAIL_WIDTH = 320;

/** The video's current frame as a JPEG data URL at the given width, keeping its aspect ratio and not mirrored. */
export function captureJpeg(video: HTMLVideoElement, width: number): string | null {
    if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth === 0) {
        return null;
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = Math.round((video.videoHeight / video.videoWidth) * width);
    canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height);

    return canvas.toDataURL('image/jpeg', 0.8);
}

export function dataUrlBytes(dataUrl: string): number {
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);

    return Math.floor((base64.length * 3) / 4);
}
