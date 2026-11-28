# Agent routes (agent overview dashboard)

One owner per lane. Every helper reads RULES-BOARD.md first and before each batch of edits; its report ends with "board read up to #N".

| Area | Owns | Does NOT own | Source of truth | Current helper | Status |
|---|---|---|---|---|---|
| Page UI | web/ (rows, panels, settings, sections, styles) and its server endpoints for page features | hooks/ | RULES-BOARD | Fable design-pass helper | idle: design pass on expanded views done and checked, uncommitted (handoff: HANDOFF-page-ui.md) |
| Hooks / data | hooks/ (what sessions record), live/lib data shaping | page look | RULES-BOARD | — | idle |
| Sync fixes | the desync list from the 2026-11-24 audit | new features | RULES-BOARD + audit | — | idle |
| QA | checks in QA-CHECKLIST.md, RCA on request | any edits | RULES-BOARD + QA-CHECKLIST.md | — | idle |
