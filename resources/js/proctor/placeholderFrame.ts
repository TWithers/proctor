export const FRAME_WIDTH = 640;
export const FRAME_HEIGHT = 480;
export const THUMBNAIL_WIDTH = 320;
export const THUMBNAIL_HEIGHT = 240;

let noise: HTMLCanvasElement | null = null;

/** Draws a generated stand-in for a camera frame. Sensor-like noise keeps the JPEG close to a real frame's size. */
export function drawPlaceholder(canvas: HTMLCanvasElement, now: Date): void {
    const context = canvas.getContext('2d');

    if (!context) {
        return;
    }

    const sweep = (now.getTime() / 6000) % 1;
    const centerX = FRAME_WIDTH * (0.3 + 0.4 * Math.sin(sweep * Math.PI * 2));

    const background = context.createLinearGradient(0, 0, FRAME_WIDTH, FRAME_HEIGHT);
    background.addColorStop(0, '#2b3646');
    background.addColorStop(1, '#5b6676');
    context.fillStyle = background;
    context.fillRect(0, 0, FRAME_WIDTH, FRAME_HEIGHT);

    const subject = context.createRadialGradient(centerX, 210, 20, centerX, 210, 170);
    subject.addColorStop(0, 'rgba(243, 245, 247, 0.85)');
    subject.addColorStop(1, 'rgba(243, 245, 247, 0)');
    context.fillStyle = subject;
    context.fillRect(0, 0, FRAME_WIDTH, FRAME_HEIGHT);

    context.globalAlpha = 0.08;
    context.drawImage(noiseCanvas(), 0, 0);
    context.globalAlpha = 1;

    context.fillStyle = '#f3f5f7';
    context.font = '600 22px "Public Sans", sans-serif';
    context.fillText('Generated frame', 28, FRAME_HEIGHT - 52);
    context.font = '400 18px "Public Sans", sans-serif';
    context.fillText(now.toLocaleTimeString(), 28, FRAME_HEIGHT - 26);
}

export function toJpegDataUrl(source: CanvasImageSource, width: number, height: number): string {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d')?.drawImage(source, 0, 0, width, height);

    return canvas.toDataURL('image/jpeg', 0.8);
}

export function dataUrlBytes(dataUrl: string): number {
    const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);

    return Math.floor((base64.length * 3) / 4);
}

function noiseCanvas(): HTMLCanvasElement {
    if (noise) {
        return noise;
    }

    noise = document.createElement('canvas');
    noise.width = FRAME_WIDTH;
    noise.height = FRAME_HEIGHT;

    const context = noise.getContext('2d');
    const pixels = context?.createImageData(FRAME_WIDTH, FRAME_HEIGHT);

    if (!context || !pixels) {
        return noise;
    }

    for (let index = 0; index < pixels.data.length; index += 4) {
        const value = Math.random() * 255;
        pixels.data[index] = value;
        pixels.data[index + 1] = value;
        pixels.data[index + 2] = value;
        pixels.data[index + 3] = 255;
    }

    context.putImageData(pixels, 0, 0);

    return noise;
}
