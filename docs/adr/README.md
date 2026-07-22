# Architecture Decision Records

We record every significant decision as an ADR (see [0000](0000-record-architecture-decisions.md)).
Each decision is grounded in research — desk research or a time-boxed spike tracked in
[`../research/`](../research/). All documentation is in English.

- **Format:** MADR-style, one file per decision — copy [`template.md`](template.md).
- **Numbering:** sequential, zero-padded (`0001-...`). Never reuse a number.
- **Lifecycle:** `Proposed` → `Accepted`; a later ADR may mark an old one `Superseded`.
- **Status of the backlog below:** `Accepted` — all except **0006** (game loop & simulation),
  intentionally left **`Proposed`/open** to be finalized alongside implementation, plus
  implementation-phase ADRs (e.g. 0021). Later ADRs may still revise or `Supersede` earlier ones as
  implementation proceeds.

## Backlog

Priority: **P0** = decide before the critical path · **P1** = soon after · **P2** = later/lightweight.

### Meta & Foundation
| # | Decision | Prio |
|---|---|---|
| [0000](0000-record-architecture-decisions.md) | Record architecture decisions | P0 |
| [0001](0001-repository-and-project-structure.md) | Repository & project structure | P0 |

### Web / Game
| # | Decision | Prio |
|---|---|---|
| [0003](0003-app-and-game-state-management.md) | App & game-state management **[React]** | P0 |
| [0004](0004-render-layer-boundary.md) | Render layer boundary (swappable `GameRenderer`) | P0 |
| [0005](0005-concrete-render-engine.md) | Concrete render engine | P0 |
| [0006](0006-game-loop-and-simulation-architecture.md) | Game loop & simulation architecture | P1 |
| [0007](0007-physics-and-slice-detection.md) | Physics & slice detection | P1 |
| [0008](0008-input-abstraction-layer.md) | Input abstraction layer | P1 |
| [0021](0021-legendary-avatars.md) | Legendary-avatar bonus items **[rare, explode-not-slice]** | P2 |

### Gesture / Vision
| # | Decision | Prio |
|---|---|---|
| [0009](0009-hand-tracking-library.md) | Hand-tracking library (spike first) | P0 |
| [0010](0010-gesture-input-mapping-and-calibration.md) | Gesture → input mapping & calibration | P0 |

### Design
| # | Decision | Prio |
|---|---|---|
| [0015](0015-design-tooling-and-asset-pipeline.md) | Design tooling & asset pipeline | P1 |

### Cross-cutting
| # | Decision | Prio |
|---|---|---|
| [0016](0016-testing-strategy.md) | Testing strategy | P0 |

**Critical path (P0):** 0000 → 0001 → 0003/0004 → 0005 → **0009 spike** → 0016.
Once 0001 lands, the Web and Design tracks can run in parallel.
