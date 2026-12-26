# Agent routes (agent overview dashboard)

One owner per lane. Every helper reads RULES-BOARD.md first and before each batch of edits; its report ends with "board read up to #N".

| Area | Owns | Does NOT own | Source of truth | Current helper | Status |
|---|---|---|---|---|---|
| Page UI | web/ (rows, panels, settings, sections, styles) and its server endpoints for page features | hooks/ | RULES-BOARD + mockup (design/live-map-mockup) | Opus page builder 4 (2026-12-26, from design/live-map-mockup/HANDOFF-page-ui-2.md), branch live-map-rework | active: #81; #61–81 uncommitted |
| Hooks / data | hooks/ (what sessions record), live/lib data shaping | page look | RULES-BOARD | — | idle |
| Sync fixes | the desync list from the 2026-11-24 audit | new features | RULES-BOARD + audit | — | idle |
| QA | checks in QA-CHECKLIST.md, RCA on request | any edits | RULES-BOARD + QA-CHECKLIST.md | — | idle |
| Audit: page performance | read-only audit of web/ runtime and build (renders, live refresh, motion, bundle) | any edits | RULES-BOARD | Opus audit helper (2026-12-25) | idle: done (scratchpad/audit) |
| Audit: server performance | read-only audit of live/ (file reads, parsing, caches, polling, ws, big files) | any edits | RULES-BOARD | Opus audit helper (2026-12-25) | idle: done (scratchpad/audit) |
| Audit: data plumbing | read-only audit of hooks → live → web data flow (desync, races, stale state) | any edits | RULES-BOARD + 2026-11-24 audit | Opus audit helper (2026-12-25) | idle: done (scratchpad/audit) |
| Audit: code hygiene | read-only audit of dead code, duplication, leftovers after the rework, CSS/token drift | any edits | RULES-BOARD | Opus audit helper (2026-12-25) | idle: done (scratchpad/audit) |
| Motion | web/ animation and transitions (CSS keyframes, transitions, motion JS) | layout, data | RULES-BOARD (#55 motion) | Fable motion helper (2026-12-26) | done: overhaul #84 (repaints 184→4/s) |
| Server performance | live/ speed fixes (file reads, caches, polling, inbox growth) | web/, hooks/ | RULES-BOARD + 2026-12-25 server audit | Opus server-perf helper (2026-12-26) | done: 7 fixes, restart 20s→1.8s, inbox 66MB→≤2MB |
