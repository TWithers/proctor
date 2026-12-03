import { Head, router } from '@inertiajs/react';
import { useCallback, useEffect, useRef } from 'react';

import DetectorColumn from '../proctor/DetectorColumn';
import {
    FRAME_HEIGHT,
    FRAME_WIDTH,
    THUMBNAIL_HEIGHT,
    THUMBNAIL_WIDTH,
    drawPlaceholder,
    toJpegDataUrl,
} from '../proctor/placeholderFrame';
import StateRibbon from '../proctor/StateRibbon';
import type { ProctorEvent } from '../proctor/types';
import { useFakeBrowserDetector } from '../proctor/useFakeBrowserDetector';
import { useServerDetector } from '../proctor/useServerDetector';

interface Props {
    browserEvents: ProctorEvent[];
    serverEvents: ProctorEvent[];
}

const PREVIEW_REDRAW_MS = 100;

export default function Proctor({ browserEvents, serverEvents }: Props) {
    const preview = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        const redraw = () => preview.current && drawPlaceholder(preview.current, new Date());
        const interval = window.setInterval(redraw, PREVIEW_REDRAW_MS);

        redraw();

        return () => window.clearInterval(interval);
    }, []);

    const captureFrame = useCallback(
        () => (preview.current ? toJpegDataUrl(preview.current, FRAME_WIDTH, FRAME_HEIGHT) : null),
        [],
    );

    const captureThumbnail = useCallback(
        () => (preview.current ? toJpegDataUrl(preview.current, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT) : null),
        [],
    );

    const browser = useFakeBrowserDetector(browserEvents, captureThumbnail);
    const server = useServerDetector(serverEvents, captureFrame);

    const endSession = () => router.delete('/proctor', { preserveState: false });

    return (
        <>
            <Head title="Proctor session" />

            <div className="min-h-screen bg-paper text-ink">
                <main className="mx-auto flex max-w-6xl flex-col gap-10 px-6 py-10 sm:px-10">
                    <header className="flex flex-wrap items-start justify-between gap-6">
                        <div className="flex max-w-2xl flex-col gap-2">
                            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Proctor session</h1>
                            <p className="text-graphite">
                                Both detectors are stand-ins for now, and the camera stays off. The frame below is
                                generated in your browser and sent to the server every 2.5 seconds.
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={endSession}
                            className="rounded-sm border-2 border-ink px-4 py-2 font-semibold transition-colors hover:bg-ink hover:text-paper focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-good"
                        >
                            End session
                        </button>
                    </header>

                    <div className="grid items-center gap-8 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                        <canvas
                            ref={preview}
                            width={FRAME_WIDTH}
                            height={FRAME_HEIGHT}
                            aria-label="Generated stand-in for the camera"
                            className="aspect-4/3 w-full rounded-sm bg-graphite"
                        />

                        <StateRibbon
                            channels={[
                                { label: 'Browser', events: browser.events },
                                { label: 'Server', events: server.events },
                            ]}
                        />
                    </div>

                    <div className="grid gap-12 md:grid-cols-2">
                        <DetectorColumn
                            title="In the browser"
                            method="MediaPipe face landmarks (stand-in: random, a change every 4–10 s)"
                            reading={browser}
                        />
                        <DetectorColumn
                            title="On the server"
                            method="YuNet face detection (stand-in: fixed sequence, a change every 7.5 s)"
                            reading={server}
                        />
                    </div>
                </main>
            </div>
        </>
    );
}
