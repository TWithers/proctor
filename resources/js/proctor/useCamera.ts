import { useEffect, useRef, useState } from 'react';

export type CameraStatus = 'starting' | 'ready' | 'blocked' | 'unavailable';

/** Opens the front camera into the returned video element, and closes it when the page goes away. */
export function useCamera() {
    const video = useRef<HTMLVideoElement>(null);
    const [status, setStatus] = useState<CameraStatus>('starting');
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let cancelled = false;
        let stream: MediaStream | null = null;

        const request = navigator.mediaDevices
            ? navigator.mediaDevices.getUserMedia({
                  video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
                  audio: false,
              })
            : Promise.reject(new Error('This browser has no camera access here.'));

        request
            .then(async (media) => {
                stream = media;

                if (cancelled || !video.current) {
                    media.getTracks().forEach((track) => track.stop());
                    return;
                }

                video.current.srcObject = media;
                await video.current.play();

                setStatus('ready');
            })
            .catch((error: unknown) => {
                if (cancelled) {
                    return;
                }

                setStatus(
                    error instanceof DOMException && error.name === 'NotAllowedError' ? 'blocked' : 'unavailable',
                );
            });

        return () => {
            cancelled = true;
            stream?.getTracks().forEach((track) => track.stop());
        };
    }, [attempt]);

    const retry = () => {
        setStatus('starting');
        setAttempt((count) => count + 1);
    };

    return { video, status, retry };
}
