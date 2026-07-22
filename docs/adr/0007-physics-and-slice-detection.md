# 0007. Physics and slice detection

- **Status:** Accepted
- **Track:** Web
- **Priority:** P1
- **Deciders:** Team
- **Date:** 2026-07-10
- **Depends on:** 0006

## Context and problem statement

How do we model projectile motion and detect a blade slicing through a document — with a
**real cut that follows the blade's trajectory**, pieces that **split along that trajectory**,
and halves that can be **re-sliced**? The genuinely hard part is not the split geometry but
**landing fast swipes**: at high hand speed the tracker jitters, drops frames, and the measured
path cuts corners, so a swipe that visually crosses a document must still register. This ADR is
grounded in the working PoC (`/lab/pdf-ninja`), whose slicing feels right; the constants below
are its proven values.

## Decision drivers

- **Land fast swipes** despite tracker jitter/dropout and corner-cutting — the make-or-break
  quality of the feature.
- **Faithful cut** — the split follows the actual blade path across the object, with a visible
  slice trail; not a canned axis-through-centre.
- **Re-sliceable pieces**, without letting them be farmed for score.
- **No object–object collisions** (Fruit-Ninja model) → no physics engine needed.
- **Cheap and robust** over pixel-perfect; runs every frame inside the loop (ADR 0006).

## Considered options

- **Hand-rolled ballistic physics + segment-vs-circle collision + a curved *visual* cut mask
  (chosen)** — as proven in the PoC.
- **Polygon-vs-segment collision (slice the actual polygon, collide against it)** — tempting for
  "realism", but heavier and *more* fragile on fast swipes; the PoC deliberately keeps collision
  circle-based and uses the polygon only as a visual mask. Rejected.
- **Pre-authored sprite halves** — canned; can't follow the trajectory or be re-sliced. Rejected.
- **Matter.js / Planck.js** — solve collisions/constraints we don't have. Overkill.

## Decision

**Hand-rolled 2D physics, no engine.** Every body (files, halves, particles) integrates with
**semi-implicit Euler** and the same gravity (`GRAVITY ≈ 1100 px/s²`): `v.y += g·dt;
pos += v·dt; rot += spin·dt`. Spawns are **solved from a target apex** (rise height → `vy`,
airtime → `vx` toward the opposite side), which is time-scale invariant. There are **no
inter-object collisions**; the only interaction is blade↔object.

**Collision is segment-vs-circle with a *padded* blade.** The blade is not a zero-width line: a
tip radius (`≈ min(w,h)·0.02`, ~16 px @800) pads every test. Each frame, only the blade's **last
trail segment** is tested against every unsliced object's circle (`radius·pad + bladeRadius`),
and a cut only counts if blade **speed ≥ `SLICE_SPEED ≈ 600 px/s`** (a resting hand never cuts).
The collider stays a **circle**; the polygon (below) is purely visual.

**The blade is a damped spring, and that same inertial point is what collides.** The tip chases
the fingertip via an under-damped spring (`≈7 Hz`, damping `≈0.62`, sub-stepped at `1/240` for
stability) — the only fixed-timestep in the sim (ADR 0006). The spring position drives **both**
the visible ribbon **and** collision, so what you see is what cuts. The blade keeps a timestamped
`trail` aged to `≈150 ms`.

**Landing fast swipes (the critical mechanics):**
- **Dropout bridging** — on tracking loss then quick re-acquire (`≤ ≈420 ms`) where the implied
  gap speed ≥ `SLICE_SPEED`, splice the vanish point back into the trail so the swipe still lands
  (hand input only; a mouse that leaves the field went *around*, not *through*).
- Complemented on the tracker side (ADR 0009/0010): lowered tracking confidence and a hot One
  Euro `beta` + short lookahead so motion blur doesn't drop the lock or cut corners.

**Cut geometry — split along the real trajectory, mask-based.** On a hit, capture the blade's
actual contiguous **polyline through the object** and a stable **swing direction** (averaged over
the last ~50 px of trail); render the split as two **complementary polygon masks** along that
curved path (with a cooling "hot edge" and bleed droplets from the real cut edge), plus a straight
fallback for punch/fly-through cuts. Halves inherit the parent's motion plus a separation impulse
along the cut normal and curvature-derived spin.

**Re-slicing** — a half older than `≈0.15 s` can be cut again (at a reduced radius, `≈0.55×`) and
**bursts into confetti for no score** (so pieces can't be farmed). Scoring/combo: a cut scores and
extends the **combo** if the same continuous swipe cuts another object within a short window;
slicing a "bad" document (bomb) costs **one life** (not an instant game-over).

**Determinism is a non-goal here.** The PoC uses `Math.random` directly and is not
input-deterministic; that's fine because "replay" is a **visual killcam** of recorded frames, not
an input replay (ADR 0006/0016). Tests target the pure helpers (segment↔circle, apex solve,
combo, cut-path) rather than full reproducibility.

## Consequences

- **Good:** Fast swipes land (spring + dropout bridging + speed gate + padded blade); cuts look
  real and follow the blade; halves are re-sliceable but un-farmable; a dependency-free core whose
  hot path is circle math + a visual mask.
- **Bad / trade-offs:** The fast-swipe robustness is a bundle of interacting constants
  (`SLICE_SPEED`, blade radius, spring freq/damp, bridge window, tracker confidence) that must be
  tuned together; the curved-mask cut needs careful UV/clip work on the Pixi side (ADR 0005),
  including a HiDPI shader-units caveat; circle collision is coarse for very non-round art.
- **Follow-ups:** Carry the PoC constants as defaults and re-tune on target hardware; if we ever
  want input-deterministic tests, add a seeded RNG (the PoC lacked one); ADR 0008 supplies the
  blade point + presence, ADR 0010 the smoothing/lookahead/dropout thresholds.

## Research / open questions

- Grounded in the working PoC (`/lab/pdf-ninja`): `Game.ts` (`integrateBlade`, `activeCut`,
  `collide`, `bridgeDropout`, `cutPathThrough`, `cutAngle`, `resliceHalves`, `segmentHitsCircle`),
  `effects.ts` (half/particle integration, bleed), `PixiRenderer.ts` (cut masks, hot edge).
- Open (non-blocking): final constants per target hardware; whether any object ever needs
  polygon-accurate collision (so far: no); seeded RNG only if deterministic tests are wanted.
