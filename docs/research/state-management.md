# Research: App & game-state management (state library + React↔engine sync)

- **Feeds:** ADR [0003](../adr/0003-app-and-game-state-management.md)
- **Status:** Done (desk research)
- **Type:** Desk research

## Goal

Pick the state library React uses for meta/session state (menus, HUD, score, run lifecycle) and the
pattern by which the engine — running its own `requestAnimationFrame` loop — publishes state to React.
The hard constraint: cheap, frequent score/HUD updates must never trigger a re-render of the game world,
and the engine must never re-render React per frame.

## Questions to answer

- Which state library fits a small app with frequent HUD updates: Zustand, Redux Toolkit, React
  Context, or XState/Jotai?
- How does the engine (its own rAF loop) push state to React without a render every frame — throttled
  store writes, refs + imperative DOM, or an event bus?
- What sync cadence keeps the HUD live but the world untouched by React?
- Does it hold up under React 19's concurrent rendering (tearing safety)?

## Options considered

- **Zustand 5.0.14** — minimal hook store, selector-based subscriptions, `useSyncExternalStore` under
  the hood, usable outside React (`store.getState()` / `store.setState()`).
- **Redux Toolkit 2.12.0** — reducers/actions/slices, DevTools, RTK Query. Full React 19 peer support.
- **React Context** — built in, zero deps; any context value change re-renders all consumers.
- **Jotai (~3.5 kB)** — atomic; components subscribe per-atom, so unrelated atoms don't re-render.
- **XState** — statecharts; excellent for the *run lifecycle* (idle → playing → paused → over) but
  overkill as the general store.

## Findings

| Option | Bundle (min+gz) | Boilerplate | React 18/19 fit | Selective subs | DX | Fit for game HUD |
|---|---|---|---|---|---|---|
| **Zustand 5** | ~1.1 kB | Very low | Excellent (built on `useSyncExternalStore`, tearing-safe) | Yes (selectors) | Excellent | **Best** — read/write from engine without React |
| Redux Toolkit 2 | ~11 kB | High (slices/actions/thunks) | Good (v2.5+ peer-supports 19) | Yes (`useSelector`) | Verbose for this scope | Overkill for a 24 h game |
| React Context | 0 kB | Low | Fine | **No** — all consumers re-render | Simple | Poor for frequent score updates |
| Jotai | ~3.5 kB | Low | Excellent | Yes (per-atom) | Good | Good, but atom sprawl vs one store |
| XState | ~15 kB core | Medium | Good | via selectors | Great for FSMs | Use *only* for run lifecycle, not HUD |

**The React↔engine boundary (the load-bearing part).** The game world lives entirely inside the engine
and draws to its own canvas via its own rAF loop; React must not participate per frame. Three cooperating
channels:

1. **Refs / imperative, per-frame (60 fps):** continuously-changing values (blade path, entity
   positions, the fingertip cursor) stay in the engine and are drawn to canvas directly. They never
   enter React state. This is the documented "keep position in a ref, write straight to the DOM/canvas"
   game-loop pattern — React stays out of the hot path.
2. **Store writes, event-driven or throttled (the HUD channel):** discrete gameplay events — a slice
   scored, a combo, a life lost, run start/end — call `store.setState()` from *outside* React. React HUD
   components subscribe with narrow selectors (`useStore(s => s.score)`) and re-render only that widget.
   Because Zustand uses `useSyncExternalStore`, these reads are tearing-safe under React 19 concurrency.
3. **Continuous HUD values (timer, animated score) — throttle, don't stream:** the engine batches these
   and flushes to the store on a fixed low cadence, **not** every frame.

**Recommended cadence:** push discrete events immediately (they are rare and cheap); coalesce continuous
HUD values and flush at **~8–10 Hz (every ~100–125 ms)**. That is well below the 60 fps sim, imperceptible
to the player for a score/timer readout, and caps HUD re-renders at ~10/s regardless of frame rate. Do
this with the engine writing to a mutable object and a single throttled `setState`, or a tiny event bus
the store adapter drains on an interval — either way React sees a trickle, not a firehose. Keep the
**run lifecycle** as an explicit small state machine (a `phase` field in the same store, or XState if it
grows) so menus/overlays switch on discrete transitions, never on frame data.

## Recommendation

**Zustand 5** as the single app/session store (score, combo, lives, `phase`, settings), with a plain
`phase` enum for the run lifecycle (promote to XState only if transitions get complex). Sync via the
three-channel boundary above: per-frame motion stays in engine refs on the canvas and never touches
React; discrete events write to the store immediately; continuous HUD values are throttled to ~8–10 Hz.
This is the lightest option that satisfies "cheap frequent updates without re-rendering the world,"
matches the fixed React + Vite + TS stack, is tearing-safe on React 19.2, and is buildable well within
24 h. Redux Toolkit and Context are rejected (too heavy / no selective subscriptions respectively);
Jotai is a fine alternative but adds atom sprawl over one small store.

## Sources

- [zustand — npm](https://www.npmjs.com/package/zustand) (v5.0.14)
- [@reduxjs/toolkit — npm](https://www.npmjs.com/package/@reduxjs/toolkit) (v2.12.0)
- [React Versions](https://react.dev/versions) (React 19.2 stable, July 2026)
- [useSyncExternalStore — React docs](https://react.dev/reference/react/useSyncExternalStore)
- [Isolating React component updates with useSyncExternalStore](https://philparsons.co.uk/blog/isolating-react-component-updates-with-usesyncexternalstore/)
- [Concurrent React, External Stores, and Tearing — InterBolt](https://interbolt.org/blog/react-ui-tearing/)
- [Stopped Using React for the Game Loop — DEV](https://dev.to/nyaomaru/run-away-from-work-stopped-using-react-for-the-game-loop-3e0k)
- [React State Management Comparison 2026 — Salman Izhar](https://www.salmanizhar.com/blog/modern-state-management-comparison)
- [Zustand vs Redux Toolkit vs Jotai — Better Stack](https://betterstack.com/community/guides/scaling-nodejs/zustand-vs-redux-toolkit-vs-jotai/)
