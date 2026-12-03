import { Head, Link, usePage } from '@inertiajs/react';

import { attentionStates, toneClasses, type AttentionState } from '../proctor/types';

const steps = [
    'Sit about an arm’s length from your camera, facing your screen.',
    'When your browser asks to use the camera, choose Allow.',
    'Look at the center of your screen for three seconds while both detectors calibrate.',
];

export default function Welcome() {
    const { status } = usePage<{ status?: string | null }>().props;

    return (
        <>
            <Head title="Proctor" />

            <div className="min-h-screen bg-paper text-ink">
                <main className="mx-auto flex max-w-3xl flex-col gap-14 px-6 py-16 sm:px-10 sm:py-24">
                    {status && (
                        <p role="status" className="border-l-4 border-ink pl-5 font-semibold">
                            {status}
                        </p>
                    )}

                    <header className="flex flex-col gap-6">
                        <h1 className="text-5xl leading-[1.05] font-extrabold tracking-tight sm:text-6xl">
                            Two ways to watch a test taker
                        </h1>
                        <p className="max-w-[62ch] text-lg leading-relaxed text-graphite">
                            This demo watches your webcam and notes each time your attention changes. Two detectors run
                            side by side, one in your browser and one on the server, so you can see where they agree and
                            where they don’t.
                        </p>
                    </header>

                    <section aria-labelledby="states-heading" className="flex flex-col gap-5">
                        <h2 id="states-heading" className="text-xl font-extrabold tracking-tight">
                            What each detector reports
                        </h2>
                        <ul className="flex flex-col border-t border-rule">
                            {(Object.keys(attentionStates) as AttentionState[]).map((state) => {
                                const { label, tone } = attentionStates[state];

                                return (
                                    <li key={state} className="flex items-center gap-4 border-b border-rule py-3">
                                        <span
                                            aria-hidden
                                            className={`h-5 w-1.5 rounded-full ${toneClasses[tone].fill}`}
                                        />
                                        <span className="font-semibold">{label}</span>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>

                    <section aria-labelledby="start-heading" className="flex flex-col gap-5">
                        <h2 id="start-heading" className="text-xl font-extrabold tracking-tight">
                            Before you start
                        </h2>
                        <ol className="flex flex-col gap-3">
                            {steps.map((step, index) => (
                                <li key={step} className="flex gap-4 leading-relaxed">
                                    <span className="w-5 shrink-0 font-extrabold text-graphite tabular-nums">
                                        {index + 1}
                                    </span>
                                    <span className="max-w-[60ch]">{step}</span>
                                </li>
                            ))}
                        </ol>
                    </section>

                    <aside className="flex flex-col gap-2 border-l-4 border-good pl-5">
                        <h2 className="font-extrabold">Nothing is kept</h2>
                        <p className="max-w-[62ch] leading-relaxed text-graphite">
                            Frames are analyzed in your browser or held in the server’s memory for this session only.
                            Nothing is written to disk, and everything is gone when you end the session or the server
                            restarts.
                        </p>
                    </aside>

                    <div>
                        <Link
                            href="/proctor"
                            className="inline-block rounded-sm bg-ink px-6 py-3 text-lg font-semibold text-paper transition-colors hover:bg-good focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-good"
                        >
                            Start session
                        </Link>
                    </div>
                </main>
            </div>
        </>
    );
}
