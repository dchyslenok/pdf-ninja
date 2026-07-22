# 0003. App and game-state management

- **Status:** Accepted
- **Track:** Web
- **Priority:** P0
- **Deciders:** Team
- **Date:** 2026-07-10
- **Depends on:** 0001

## Context and problem statement

React drives the app shell — menus, HUD, run lifecycle, score, local records — but the
game runs a 60 fps simulation + render loop (ADR 0006) that React must **not** re-render
per frame. We need to decide (a) which state library holds React-side app/session state
and (b) the contract by which React and the engine exchange state without dragging
per-frame simulation data through React's render cycle.

## Decision drivers

- **No per-frame React renders.** Positions, physics, and slice trails change every frame;
  routing them through React state would tank the frame rate. React must only re-render on
  *discrete* events (score changed, life lost, screen changed).
- **Engine reachable outside React.** The game loop lives outside the component tree
  (ADR 0004/0006); it must read settings and dispatch events without hooks.
- **Hackathon ergonomics.** Minimal boilerplate; easy to add a slice of state; small bundle.
- **Testability.** Store logic testable without mounting React (ADR 0016).

## Considered options

- **Zustand (chosen)** — a small store usable both as a React hook *and* as a vanilla
  store (`store.getState()` / `subscribe`) outside React. No provider, no boilerplate,
  selector-based subscriptions avoid over-rendering.
- **Redux Toolkit** — predictable and tooled, but action/reducer boilerplate and a
  provider tree that's overkill for a 24h game; still needs extra glue to touch from the
  engine.
- **React Context + `useReducer`** — zero deps, but Context re-renders every consumer on
  any change and isn't meant for frequent updates or out-of-tree access.

## Decision

**Zustand is the single source of truth for React-side app/session state**, split into
small slices:

- `session` — run lifecycle (`idle → countdown → playing → paused → over`), current run id.
- `score` — current score, combo, lives; `best` from local records (localStorage).
- `settings` — input mode (pointer vs webcam, ADR 0008), audio, difficulty.

**The engine does not store its simulation state in Zustand.** It owns a plain mutable
buffer (entities, positions, velocities, blade trail) that only the renderer reads
(ADR 0004/0005). The React↔engine contract is **event- and command-grained, never
per-frame** — and the engine→React direction follows the shape the PoC (`/lab/pdf-ninja`)
proved:

- **Engine → React: a single `onState(GameState)` callback, pushed only on change.** The
  engine emits a small snapshot — PoC shape `{ phase, mode, score, lives, level, focus }` —
  whenever it changes, and **quantizes** HUD-frequency values (the PoC rounds `focus` to
  1/20) so a slow-moving meter doesn't re-render React at 60 Hz. A thin adapter maps that
  snapshot into the Zustand slices; continuous per-frame values never cross the boundary.
- **React → Engine:** user intents (`start`, `pause`, `resume`, `restart`, settings changes)
  are handed to the engine via an imperative handle it acts on at frame boundaries. The
  engine reads `settings` from the vanilla store at run start.
- **Engine subsystems (sound, events/achievements) attach via injected optional
  interfaces** — a "seam, not a bus" (PoC `GameSounds`/`GameEvents`): the engine calls a
  small interface if one was provided, rather than emitting onto a global event bus. Keeps
  subsystems decoupled without a pub/sub layer.

Rule of thumb: **if it changes every frame, it lives in the engine; if a human reacts to
it, it lives in Zustand.**

## Consequences

- **Good:** No per-frame re-renders; the engine stays framework-agnostic and unit-testable
  headless; adding a state slice is a few lines; tiny runtime cost.
- **Bad / trade-offs:** Two state homes (Zustand for meta, engine buffer for simulation) —
  the boundary must be respected by discipline; a careless per-frame `setState` would
  reintroduce the very problem this avoids. Code review watches for that.
- **Follow-ups:** Define the concrete engine handle / command-queue shape in ADR 0006, and
  the renderer's read access to the simulation buffer in ADR 0004.

## Research / open questions

- Grounded in the working PoC (`/lab/pdf-ninja`): `Game.onState` (`Game.ts`) pushes a
  `GameState` snapshot **only on change** with `focus` quantized to 1/20, and subsystems are
  injected interfaces (`GameSounds`, `GameEvents`), not a bus. The PoC itself uses no store
  (single-player, no backend); we keep **Zustand for app-shell state** for menus, settings,
  and local records — the store is orthogonal to the game→React bridge.
- Open: exact quantization/throttle for HUD values — tune during play-testing; non-blocking.
