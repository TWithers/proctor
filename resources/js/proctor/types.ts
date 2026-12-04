export type AttentionState =
    | 'looking_at_screen'
    | 'looking_at_keyboard'
    | 'looking_away'
    | 'no_face'
    | 'multiple_faces';

export type Tone = 'good' | 'watch' | 'flag';

export interface ProctorEvent {
    id: number;
    state: AttentionState;
    capturedAt: string;
    image: string;
}

export interface Reading {
    state: AttentionState | null;
    events: ProctorEvent[];
    error: string | null;
    details: { label: string; value: string }[];
}

/** What the browser measured over a session, sent when it ends. */
export interface BrowserMeasurements {
    frames: number;
    averageFps: number | null;
    averageModelMs: number | null;
}

/** What the page measured of the server over a session, sent when it ends. */
export interface ServerMeasurements {
    frames: number;
    averageServerMs: number | null;
    averageRoundTripMs: number | null;
}

/** An ended session's stats; the server adds each log's event count. */
export interface Summary {
    endedAt: string;
    browser: (BrowserMeasurements & { events: number }) | null;
    server: ServerMeasurements & { events: number };
}

export const MAX_EVENTS = 50;

export const attentionStates: Record<AttentionState, { label: string; tone: Tone }> = {
    looking_at_screen: { label: 'Looking at the screen', tone: 'good' },
    looking_at_keyboard: { label: 'Looking at the keyboard', tone: 'watch' },
    looking_away: { label: 'Looking away', tone: 'flag' },
    no_face: { label: 'No one in frame', tone: 'flag' },
    multiple_faces: { label: 'More than one person', tone: 'flag' },
};

export const toneClasses: Record<Tone, { fill: string; text: string; border: string }> = {
    good: { fill: 'bg-good', text: 'text-good', border: 'border-good' },
    watch: { fill: 'bg-watch', text: 'text-watch', border: 'border-watch' },
    flag: { fill: 'bg-flag', text: 'text-flag', border: 'border-flag' },
};

export function appendEvent(events: ProctorEvent[], event: ProctorEvent): ProctorEvent[] {
    return [...events, event].slice(-MAX_EVENTS);
}
