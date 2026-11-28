# Request from Caleb, via the Titanfall orchestrator (2026-11-27)

Caleb's new orchestration system (see "Orchestration system" in ~/.claude/CLAUDE.md) gives every project three files in its root folder, next to AGENTS.md:
- `RULES-BOARD.md`: numbered rules, each tagged CALEB (with a quote) or PROPOSED, with struck-through replaced rules and a source-of-truth order at the top.
- `AGENT-ROUTES.md`: a routing table with one row per lane. Columns: Area | Owns | Does NOT own | Source of truth | Current helper | Status.
- `QA-CHECKLIST.md`: yes/no checks.

Live example: /Users/caleb/Library/Application Support/Onlook Studio/workspaces/github-com-caleb957-titanfall/jade-heron/

## Asks for the dashboard (localhost:4791)
1. **Source-of-truth view.** When Caleb expands a session's orchestrator, show its project's source of truth:
   - the order (e.g. Caleb's words → Paper → app);
   - the latest board entries;
   - counts of CALEB / PROPOSED / struck entries;
   - the open questions.

   Read the files from the session's working folder (or the folder its AGENTS.md lives in).
2. **Routing table in the dropdown.** In the expanded session dropdown, show AGENT-ROUTES.md as a table:
   - lane, owns, current helper, status;
   - link each lane's current helper to its live agent row where the ids match.
3. If neither file exists for a session, show nothing (no empty state needed).

Caleb wants these visible so he can see at a glance which lane owns what and what the current rules are.
