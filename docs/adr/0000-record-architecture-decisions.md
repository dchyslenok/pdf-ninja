# 0000. Record architecture decisions

- **Status:** Accepted
- **Track:** Meta
- **Priority:** P0
- **Deciders:** Team
- **Date:** 2026-07-10
- **Depends on:** —

## Context and problem statement

This is a 24-hour hackathon build with three parallel tracks (Web, Backend, Design) and multiple
contributors — humans and AI. Decisions must be made fast but stay legible: anyone (or any future Claude
Code session) should be able to see *what* was decided, *why*, and *what was traded away*, without
reconstructing it from chat history or code.

## Decision drivers

- Decisions must be discoverable and durable across sessions.
- Overhead must be minimal — we are on a clock.
- Decisions should be grounded in research, not vibes.

## Considered options

- **MADR-style Markdown ADRs in the repo** — lightweight, versioned with the code, reviewable in PRs.
- **A wiki / Confluence page** — separate from the code, easy to drift out of sync.
- **No formal record** — fastest, but decisions get lost and re-litigated.

## Decision

Use **MADR-style ADRs** stored in `docs/adr/`, one file per decision, sequentially numbered. Each ADR is
grounded in research (desk research or a time-boxed spike tracked in `docs/research/`). ADRs are created
and changed via pull request, like all other changes. Documentation language is English.

## Consequences

- **Good:** decisions live next to the code, are reviewed in PRs, and survive across sessions.
- **Trade-offs:** a small per-decision writing cost.
- **Follow-ups:** copy `template.md` for each new ADR; keep the backlog table in `README.md` current.
