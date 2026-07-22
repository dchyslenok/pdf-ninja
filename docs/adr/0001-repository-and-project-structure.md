# 0001. Repository and project structure

_(Historical — the repository has since been flattened (the `web/` project moved to the repo root) and the backend removed for the open-source client-only release; this ADR records the original multi-project decision.)_

- **Status:** Accepted
- **Track:** Foundation
- **Priority:** P0
- **Deciders:** Team
- **Date:** 2026-07-10
- **Depends on:** 0000

## Context and problem statement

The product is three heterogeneous projects — **web** (React SPA / Vite), **backend**
(Express + TypeScript + Drizzle), and **design** (branding and asset authoring, not
yet created) — that ship from one repository and, for web+backend, as **one container**
(ADR 0002, 0011). How do we lay these out, and with what workspace tooling, so a
24-hour hackathon team can move fast without fighting the build?

## Decision drivers

- **Hackathon speed** — minimal setup and near-zero tooling learning curve; `git clone`
  → one command → running.
- **No shared code — by design.** The three projects share neither dependencies nor code
  (web is React/Vite, backend is Express/Drizzle, design is assets), and — deliberately —
  **no shared types**: web talks to the backend only over the HTTP contract (ADR 0014),
  never by importing backend TypeScript. The usual payoffs of a workspace (hoisting shared
  deps, linking shared packages) therefore buy this project nothing.
- **Single-container build parity** — the `Dockerfile` builds each project in its own
  multi-stage step (`COPY package*.json`, `COPY backend/package*.json`). A flat
  per-project layout maps 1:1 to those stages; deploy must match local (ADR 0002).
- **Native optional binaries** — Vite 8 pulls a platform-specific rolldown binary via
  `optionalDependencies`; the Docker web stage already drops the lockfile to resolve the
  Linux binary. Workspace hoisting/symlinking would amplify this class of problem.
- **Testability** — each project runs and is tested in isolation (ADR 0016).

## Considered options

- **Plain directories + npm per project + a thin root orchestrator (chosen)** — each of
  `web/`, `backend/`, (`design/`) is a self-contained npm package with its own
  `package.json` and lockfile; a root `package.json` only orchestrates via
  `npm --prefix <dir>` and `concurrently`.
- **npm / pnpm workspaces** — one install, hoisted `node_modules`, symlinked local
  packages. But hoisting/symlink semantics fight the per-stage Docker `COPY` and the
  native-binary lockfile workaround, for a marginal benefit given no shared packages.
- **Turborepo / Nx** — task-graph orchestration and remote caching; real value at scale,
  but extra config and concepts that don't pay off for three projects in 24 hours.

## Decision

**Plain directories with per-project npm and a thin root orchestration package.** We
**deliberately forgo a monorepo toolchain** (npm/pnpm workspaces, Turborepo, Nx): this
project derives no benefit from one because there is no shared code and no shared types
between projects (see drivers). Each buildable project is a standalone npm package; the
root `package.json` carries no app dependencies — only scripts that delegate into the
projects.

```
/                 root: orchestration package.json, compose.yml, Dockerfile, .env.example
  web/            React SPA (Vite) — own package.json + lockfile + node_modules
  backend/        Express + TS + Drizzle — own package.json + lockfile + node_modules
  design/         (planned, ADR 0015) standalone asset-authoring project
  docs/           adr/ · research/
  .github/        CI/CD workflows
```

Root scripts orchestrate with `npm --prefix` + `concurrently`: `install:all`, `setup`
(install + Postgres + migrate), `dev`/`start` (backend + web together), and the `db:*`
helpers. The `Dockerfile` has **one build stage per buildable project** (web → SPA,
backend → `dist`), then a runtime stage where Express serves both (ADR 0011). This keeps
local `docker compose` and the cloud image identical (ADR 0002).

## Consequences

- **Good:** Zero workspace tooling to learn; each project fully isolated (deps, lockfile,
  build, test); the layout maps 1:1 to the Docker multi-stage build; onboarding is a
  single `npm run setup`; a project can be reasoned about — or deleted — on its own.
- **Bad / trade-offs:** No dependency hoisting — duplicated `node_modules` across
  projects (more disk, slower cold installs); no unified task caching. (There is *no*
  cross-project type sharing to lose: it's an explicit non-goal — the web↔backend seam is
  the HTTP contract, ADR 0014.)
- **Follow-ups:** Add `design/` as a sibling directory when the design track starts
  (ADR 0015). We don't anticipate needing workspaces; should that ever change, the plain
  layout is a strict subset of a workspace, so adopting one later would be additive.

## Research / open questions

- Grounded by the working repository: the `npm --prefix` orchestration and the
  multi-stage `Dockerfile` are validated end to end (`docker compose up` boots app +
  Postgres; split dev runs Vite + backend). The shape mirrors a reference service.
- Open: none blocking. Revisit only if a genuinely shared package emerges.
