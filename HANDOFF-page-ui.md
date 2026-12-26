> Superseded: the current Page UI handoff is `design/live-map-mockup/HANDOFF-page-ui-2.md`. This file is the 2026-11-27 history only.

# Handoff: Page UI lane (from helper a86950ffd01bd38d3, 2026-11-27)

Read RULES-BOARD.md and AGENT-ROUTES.md first; the rules are there, not here (board read up to #20).

## Built this session (all uncommitted)
- **MCP per-tool counts** (#9): `web/src/components/McpServers.tsx`, `styles/mcp.css`. Server rows open to tools (top 3 + shared ShowMore).
- **Remove helper** (#11): server `setRunHidden`/`isRunHidden` in `live/lib/sessions.mjs`, `/api/hide` with `runId` in `live/server.mjs`,
  page `deck.removeRun` (`data/store.ts`), `canRemove`/`isStuck` (`lib/agents.ts`), button in `breakdown/Breakdown.tsx` (under More details).
- **Orchestration routes panel** (#15, #16, #17, #19): parser `live/lib/orchestration.mjs`, endpoint `/api/orchestration`,
  panel `web/src/components/breakdown/Orchestration.tsx` + `styles/orch.css`; main-chat panels no longer repeat the reply text.
- **Role badges** (#18): `roleOf`/`roleOfWord` + role→icon map in `lib/agents.ts`, `Logo role` in `components/common.tsx`, CSS in `styles/agents.css`.
  New Central icons r_write/r_sort/r_cleanup via `web/scripts/gen-icons.mjs` (`npm run icons`).
- **Sol prompt titles** (#20): `live/lib/orca-prompt-titles.mjs`, wired in `live/lib/orca-workers.mjs` (`t.spec`).

## Decisions and gotchas
- MCP Calls figure = transcript history total when it has the server (tools sum to it exactly); live hook count only as fallback. Live counts never exceed history except for ≤10s refresh lag.
- Removed helpers live in `live/hidden.json` as `"<sessionId>:<runId>"` (session ids have no ":"); they come back if they work again. Their cost/tokens are kept as `data.removed` and added back in totals (`Model.removed`, costCard, Stats, all-view folders). Undo is API-only: POST `/api/hide {id, runId, unhide:true}`.
- "Stuck" = not done and nothing new for 30 min (Caleb's "Check: Stage 2 rows" helper was interrupted mid-thought and never got an end event).
- `/api/orchestration` runs in routes-only mode (`{ board: false }`); the rules-board parser and its tests stay for when Caleb wants it back.
- A session's folder = the LAST `"cwd"` in its transcript tail (sessions often start in ~ and cd later); then walk up to the AGENTS.md folder. Files re-read on mtime change.
- Board parser handles two formats: `N. rule · Source:` and `**#N** rule` with detail lines; ladder/gap/rejected sections are skipped.
- Prompt titles are cached per dispatch once made from the file (files in /private/tmp vanish). Inline-prompt workers are untouched.
- Route helper link matches live runs then session history; if the row is in folded "Earlier agents", the link opens that list (single view: `toggleHist`; All view: `earlier:<sid>` fold) and retries.
- Orca worker test fixture (`live/test/orca-workers.test.mjs`) gained a `spec` column; that's my only edit to it.

## Not verified yet
Dark mode, widths other than 550px, the All sessions view for the new panels/remove/badges, keyboard use of Remove and route links, reduced motion.

## Screenshot recipe
Node with playwright-core: `createRequire('/Users/caleb/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/')`,
`chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })`,
viewport 550×1000, deviceScaleFactor 2, colorScheme light; open `http://localhost:4791/#<sessionId>`, click `[data-run="main"]`.
Titanfall session: 53567efa-9e92-4619-b5a7-91a6fbadb09a. Use `page.route('**/api/orchestration?id=…')` to feed fixture routes.

## Uncommitted state
- Mine: everything listed above, plus `live/test/{mcp-history,hide-run,orchestration,orca-prompt-titles}.test.mjs`, `web/src/main.tsx`, `web/src/lib/{tree,types}.ts`, `data/{api,store}.ts`, `stats/*`, `rowItems.tsx`, `styles/responsive.css`, `icons/svgs.ts`.
- Other session (Orca workers, don't revert): `live/lib/orca-workers.mjs`, `orca-worker-names.mjs`, `live/test/orca-workers.test.mjs`, and its edits in `all-view.mjs`, `finished-agents.mjs`, `sessions.mjs`, `store.ts`, `agents.ts`, `tree.ts`, `types.ts` (I built on top of these).
- Coordinator: `components/common.tsx` Marks `data-tip` fix; the root .md files.

## Open follow-ups
- Pin the route icon to the lane-name line (not centred on two lines) if Caleb says yes.
- Titles for Sol workers given inline prompts ("You are a Codex worker…") and for "New messages" follow-up rows.
- Full check matrix (dark, widths, All view) once Caleb settles the designs.

## Design pass on expanded views (Fable helper, 2026-11-27, uncommitted; board #23–#35)
- Panel grid, rhythm and type live in the header comment of `web/src/styles/breakdown.css`; routes in `orch.css`; the shared fold line `.hist-h` and finished-row greys in `agents.css`.
- Panel has no max-width (so its right edge stays on the Cost column); only `.brief` and `.d-meta` are capped at 680px.
- Routes owner matching (`helperRun` in `Orchestration.tsx`) strips the "orca:" prefix and matches bare ids as whole words.
- Role badge fallback (#23) is in `roleOf` (`lib/agents.ts`): exact role words only, no plurals.
- Check matrix script and stills: scratchpad `matrix.mjs`, `final-*.png` (550/1100, light/dark, single + All sessions, focus).
- Not checked: widths under 480px, reduced motion, Past requests open on real data (no finished helper with past requests was available).

