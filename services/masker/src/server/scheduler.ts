// The server's timers: what runs again and again, and what bounds a call. A suite hands in its own and moves them by hand (custody/testing/material.ts,
// manualScheduler), as services/core/src/http/server.ts injects its deadline's. The real ones are unref'd: the keys' sweep and the certificates'
// check are no reason for a process to stay alive, and a timer that holds it delays an exit a stop has already decided.

/** Arms a timer that calls `fire` after `ms`, and returns what disarms it. */
export type DeadlineTimer = (ms: number, fire: () => void) => () => void;

export const SYSTEM_TIMER: DeadlineTimer = (ms, fire) => {
    const timer = setTimeout(fire, ms);
    timer.unref();
    return () => clearTimeout(timer);
};

/** What the real scheduler hands back: its timer's cancel, and whether the timer would hold the process. */
export type RepeatingTimer = { readonly cancel: () => void; readonly holdsTheProcess: () => boolean };

/** A scheduler (custody/cache.ts) on setInterval, each timer unref'd. */
export const SYSTEM_SCHEDULER: { readonly repeat: (everyMs: number, task: () => void) => RepeatingTimer } = {
    repeat(everyMs, task) {
        const timer = setInterval(task, everyMs);
        timer.unref();
        return { cancel: () => clearInterval(timer), holdsTheProcess: () => timer.hasRef() };
    },
};
