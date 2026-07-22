# 0004. Render layer boundary (swappable GameRenderer)

- **Status:** Accepted
- **Track:** Web
- **Priority:** P0
- **Deciders:** Team
- **Date:** 2026-07-10
- **Depends on:** 0003

## Context and problem statement

Rich visual **effects are a core pillar** of this product, so we build on a WebGL engine
(PixiJS) from the start (ADR 0005) rather than staging up from a trivial renderer. Even so,
the drawing layer must stay **isolated** from game logic, physics, input, and React — for
headless testability (ADR 0016), clean separation from React (ADR 0003), and to keep the
engine **replaceable** as insurance. That requires a stable boundary — a port — between the
simulation and whatever draws it. This ADR fixes the shape of that boundary; ADR 0005 picks
the concrete engine behind it.

## Decision drivers

- **Isolation from React (ADR 0003).** The renderer is imperative and owns a canvas; React
  only mounts/unmounts it and never re-renders it per frame.
- **Headless testability (ADR 0016).** Engine + physics must run against a null/mock
  renderer with no DOM — the port makes the WebGL engine substitutable in tests.
- **Replaceability as insurance.** We commit to PixiJS (ADR 0005), but the port keeps that
  choice reversible if the engine ever disappoints, without rewriting game logic.
- **Cheap, plain per-frame contract.** The frame object should be small plain data the game
  builds each tick; heavy display objects are **pooled on the renderer side**, not allocated
  per frame. Immediate-mode (renderer keeps no state) also buys a **free killcam** — recorded
  frames can be replayed straight back through `render()`.

## Considered options

- **Port/adapter — a `Renderer` interface the loop drives with a per-frame `Scene` of plain
  drawables (chosen).**
- **Engine owns the loop *and* the game state** (Phaser-Scene style) — fastest to start,
  but couples game logic to the engine; swapping means rewriting logic and it's hard to
  test headless. Rejected: violates the swappable constraint.
- **React-reconciler renderer** (react-three-fiber / react-konva) — declarative and pleasant,
  but drives drawing through React's render cycle, which ADR 0003 forbids for the 60 fps
  action loop. Fine for menus, not for the game surface.

## Decision

Define a **`Renderer` port** (the GameRenderer boundary). The game loop (ADR 0006) owns the
simulation and, each frame, builds a plain **`Scene`** and hands it to the renderer, which is
a pure sink that draws it. The concrete engine (ADR 0005) is an *adapter* implementing this
port. The signature is the one proven in the PoC (`/lab/pdf-ninja`, `src/render/Renderer.ts`):

```ts
interface Renderer {
  init(): Promise<void>;                 // async GPU setup + one-time texture baking
  resize(w: number, h: number): void;    // DPR handled internally (resolution + autoDensity)
  render(scene: Scene): void;            // draw ONE frame from plain data; keeps no state
  destroy(): void;
  setBackground?(url: string | null): void;            // optional
  setMenuBackdrop?(spec: MenuBackdrop | null): void;   // optional (menu director)
}
```

`Scene` is **plain data in canvas-pixel coordinates** — e.g.
`{ width, height, files, effects, pops, trails, slowmo, replay, hurt, menu? }` — describing
the current frame's drawables. The renderer is **immediate-mode**: it keeps no simulation
state and draws whatever `Scene` it is given (heavy display objects are pooled internally,
keyed and reconciled each frame). The game builds a fresh `Scene` per tick; when it wants a
snapshot (the killcam), it deep-clones the `Scene` itself.

Boundary rules:

- The renderer holds **no game logic and no authoritative state**; it never reads input,
  never mutates simulation state, never touches React.
- **The game owns the `requestAnimationFrame` loop** (Pixi runs with `autoStart:false`);
  `render()` is called manually once per frame — which is exactly what lets recorded scenes
  be re-fed for the killcam.
- **Swapping engines = providing a different `Renderer`.** Loop, physics, input, and React
  are unchanged.
- **No `viewport()` / logical-coordinate transform.** `Scene` is already in canvas pixels and
  input samples are normalized `0..1` mapped by the game as `x·width` (ADR 0008), so there is
  no DOM↔world transform for the renderer to expose; DPR is handled internally.

## Consequences

- **Good:** Engine + physics test headless against a mock renderer; React is fully
  decoupled; the immediate-mode `Scene` contract gives the killcam for free; the PixiJS
  choice stays reversible as insurance (ADR 0005); a debug/overlay renderer can run alongside.
- **Bad / trade-offs:** The `Scene` must expose everything every adapter needs; growing it
  ripples to all adapters, and a badly-scoped `Scene` either leaks engine internals or
  starves the renderer (the PoC's `Scene` absorbed a whole menu-director feature via an
  optional `menu?` field without changing `render()` — good sign, but watch the growth).
- **Follow-ups:** ADR 0005 implements the Pixi adapter; ADR 0006 owns the loop and any
  interpolation (the PoC uses none); ADR 0008 maps normalized input into canvas pixels.

## Research / open questions

- Grounded in the working PoC (`/lab/pdf-ninja`): the `Renderer` interface + `Scene` contract
  (`src/render/Renderer.ts`), the `PixiRenderer` adapter (`src/render/PixiRenderer.ts`), and
  `Game.render()` building a fresh `Scene` then pushing it to the killcam buffer.
- Open: none blocking on the boundary itself; the loop/interpolation question lives in ADR
  0006 (still open).
