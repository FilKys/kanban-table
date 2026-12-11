<!--
Sync Impact Report
- Version change: 1.0.0 → 1.0.1
- Modified principles: none
- Added sections: none
- Removed sections: none
- Follow-up TODOs: none
- Amendment: an explicit request may commit and push only `specs/` and
  `roadmap.json` to `main`. A slice commit on `main` stays forbidden.
-->

# Brello Constitution

## Core Principles

### I. Clean Architecture and SOLID

Domain code MUST NOT import Spring, JDBC, the servlet API, or the page.
Use cases depend on ports. Adapters implement those ports.
A class MUST have one reason to change.
A use case MUST be callable without starting the web server.

### II. Server-owned order

The server MUST be the only place that decides card and column order.
Two moves of one card MUST leave one card and one order for every reader.
An edit of a card field and a move of that card MUST both remain.
After a dropped connection the reader MUST receive the current board,
matching what is stored.

### III. Test-first

A behavior change MUST start from a failing test, then the implementation
that makes it pass.
The race in Principle II MUST be covered by automated tests before the
slice is called done.
Production code MUST NOT be edited to weaken a test so that it passes.

### IV. Races run on Postgres

The four race cases MUST run against PostgreSQL, not an in-memory fake:
two concurrent moves of one card, two concurrent moves of different cards
in one column, a description edit concurrent with a move, and a reader
that still holds an older board view.
A unit test of a pure function does not replace these.

### V. One deployable

The product MUST stay one application plus PostgreSQL.
New services, queues, and a second database MUST NOT be added to meet
this board.
Scope beyond boards, columns, cards, labels, filter, move, and live
updates MUST NOT be built.

## Technology constraints

The server MUST be Kotlin on Spring Boot, with JDBC and Liquibase.
Persistence MUST be PostgreSQL. JPA MUST NOT be used.
The page MUST be TypeScript, React, and Vite, styled from `UI.md`.
`docker compose up` MUST start the stack with demo data and no extra setup.
Data MUST survive a container restart.
A password login MUST protect the board. Demo passwords MUST be visible
on the login screen.
A live API document MUST be served by the running application.
GitHub Actions MUST run the linter and the tests.

## Delivery workflow

ZCode MUST implement in `.worktrees/<slice>/` on a branch `feat/<slice>`
taken from `main`, and MUST open a pull request into `main`.
A slice MUST NOT be reported done without the pull request URL.
If `gh` is missing or GitHub rejects the request, ZCode MUST stop and say so.
A commit on `main` MUST NOT be made by an agent.
An explicit request to push specs is the exception: that commit MUST
contain only `specs/` and `roadmap.json`, and MAY be pushed to `main`.
Review of a slice checks the diff against the spec, the build, and the
tests. The reviewer MUST NOT patch the slice.
`UI.md` MUST be satisfied by the page slice.
The short conveyor skill in this repository describes the steps.
The Spektr conveyor MUST NOT be copied in place of it.

## Governance

This constitution overrides conflicting habits in a slice.
An amendment updates this file, raises the version, and states what
changed. MAJOR removes or redefines a principle. MINOR adds a principle
or a section. PATCH clarifies wording.
A pull request is checked against the principles it touches.
`AGENTS.md` and `ARCHITECTURE.md` carry the working rules. They MUST
stay consistent with this file.

**Version**: 1.0.1 | **Ratified**: 2026-12-10 | **Last Amended**: 2026-12-11
