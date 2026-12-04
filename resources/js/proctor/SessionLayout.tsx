import { Head } from '@inertiajs/react';
import type { ReactNode } from 'react';

export const outlineButton =
    'rounded-sm border-2 border-current px-4 py-2 font-semibold transition-colors hover:bg-ink hover:text-paper focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-good disabled:cursor-wait disabled:opacity-60';

export const solidButton =
    'rounded-sm bg-ink px-4 py-2 font-semibold text-paper transition-colors hover:bg-good focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-good';

export const browserDetector = {
    title: 'In the browser',
    method: 'MediaPipe in WebAssembly, about 15 frames a second',
};

export const serverDetector = {
    title: 'On the server',
    method: 'MediaPipe’s native library, one frame every 2.5 seconds',
};

interface Props {
    description: ReactNode;
    action: ReactNode;
    /** What fills the camera frame: the live video, or a note once it's off. */
    stage: ReactNode;
    ribbon: ReactNode;
    /** The two detector columns. */
    children: ReactNode;
}

export default function SessionLayout({ description, action, stage, ribbon, children }: Props) {
    return (
        <>
            <Head title="Proctor session" />

            <div className="min-h-screen bg-paper text-ink">
                <main className="mx-auto flex max-w-6xl flex-col gap-10 px-6 py-10 sm:px-10">
                    <header className="flex flex-wrap items-start justify-between gap-6">
                        <div className="flex max-w-2xl flex-col gap-2">
                            <h1 className="text-3xl font-extrabold tracking-tight sm:text-4xl">Proctor session</h1>
                            <p className="text-graphite">{description}</p>
                        </div>

                        {action}
                    </header>

                    <div className="grid items-center gap-8 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                        <div className="relative aspect-4/3 w-full overflow-hidden rounded-sm bg-ink">{stage}</div>
                        {ribbon}
                    </div>

                    <div className="grid gap-12 md:grid-cols-2">{children}</div>
                </main>
            </div>
        </>
    );
}
