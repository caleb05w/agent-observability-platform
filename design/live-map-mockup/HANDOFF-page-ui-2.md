# Handoff: Page UI lane (live map), part 2

Repo `/Users/caleb/.claude/mods/subagent-deck`, branch `live-map-rework`. Nothing from #57 on is committed: the
coordinator snapshots after Caleb approves. Never push, stash or reset. Read `RULES-BOARD.md` and `AGENT-ROUTES.md`
first. The last board entry read was #70.

## Current state, #57–#70 (all built and live at http://localhost:4791)

- #57–#59: the card has no header and no Close. Facts, links and prompt sit under one "More details" fold. The
  active dot sits on the line mark (`.balls` slot, absolute).
- #60: project icons. `live/lib/project-icon.mjs` is served at `/api/project-icon?id=` and tested in
  `live/test/project-icon.test.mjs`. Fable changed it so "all" now answers with the agent-guide icon. The web side is
  `components/ProjectIcon.tsx`.
- #61: Audit, Verify, Test and QA count as check roles (`roleKey` in `lib/agents.ts`).
- #62: `--working` is orange: #f04d00 light, #ff6a2b dark. A working helper with no role gets an orange stroke.
- #63: finished is green (the `--task-ok` check, a soft green stroke). #64: rows are 44px, set only in
  `lib/size.ts`. `main.tsx` copies those sizes into the CSS as `--row-h`, `--map-*` and so on. The `--space-*`
  tokens are in `base.css`. #65: the header dots use their line colour. #66: rows have no chevron.
- #67/#70: the header (`components/header/*`, `styles/header.css`). The icon tile has a 56px stack beside it: the
  session name (switcher) with "Working" at the right end of that line, then Tokens and Cost, with Plan + Settings
  as one group at the right end of that bottom line. There is no top bar. The back button sits above, only inside a
  helper's session. At ≤600px Plan drops "this week"; at ≤420px the Plan and Working labels hide.
- #68: session boxes (`styles/sbox.css`, the `liveRowItems` boxes in `rowItems.tsx`).
  - The session row is the box header (2.5% shade). The only hairline inside the box is the one under the session
    row.
  - The session icon tile sits on the trunk, and the line drops from its bottom (`Gut` depth 0, `down`). The session
    row sits one indent step left of its helpers.
  - The background helper and Earlier agents sit inside the main box (single view). Earlier agents get grey "dead"
    lines (`Gut dead`). The fold chevron sits on the trunk x, an exception to #32 inside boxes only.
  - Even padding: `--box-in` moves rows in so the sides are 12px. Top and bottom come from the 44px rows.
  - The map.css hover and pin fades were doubled for the boxed DOM (`.rows > .fold > .sbox > .fold > .row`).
- #69: the card header is one line: the title, with "started <time>" top right. The time comes from the current
  ask's `at` (the Tasks list's time), else `startedAt`.

## Files I own (web/)

- `components/agents/`: rowItems.tsx, Agents.tsx, Gut.tsx, RowParts.tsx, hover.ts.
- `components/`: card/AgentCard.tsx, ProjectIcon.tsx, messages/MessageBalls.tsx (traveller path).
- `components/header/*`: shared with Fable's earlier work.
- `lib/size.ts`, `lib/agents.ts` (roles).
- `styles/`: map.css, sbox.css, card.css, header.css, base.css (tokens), agents.css.

## Scripts (design/live-map-mockup/build/)

- `real.mjs <prefix>`: REAL page (no mocks), both views, every fold closed then open, full-page shots. Caleb's rule:
  always verify on the real page.
- `measure.mjs`: the box padding on the real page (left, right, top, bottom per box).
- `real-card.mjs`: hover and pinned card on the real page. `real-header.mjs`: header in both views, dark mode, and
  each menu.
- `kb.mjs`: keyboard check (Enter pins, Esc closes, focus returns).
- Fixture scripts (`header.mjs` `open()`, `live-boxes*.mjs`, `spacing.mjs` …) use `fixture-rich/` and borrow real
  project icons. Good for columns, not enough on their own.
- Checks: `cd web && npx tsc --noEmit -p . && npm run build`, then `node --test 'live/test/*.test.mjs'` (63 pass).

## Known gaps and half-done work

- The floating hover card opens 4px left of where the pinned card now sits. `--box-in` moves the pinned card in;
  the hover card's `left` still uses `MAP_INSET` (Agents.tsx `HoverCard`).
- A session with no project icon shows its model avatar in the box tile. The header shows the first letter in that
  case. I asked Caleb which he wants and got no answer yet.
- The background helper's model column (in the old flat layout) and earlier rows in All sessions (inside the
  orchestrator card) are unchanged.
- MCP and Project memory rows are still 36px.
- The ✓ green (#5cc664) is light on white. I asked whether to use a deeper light-mode green; no answer yet.
- The orchestrator's active dot (an orange dot at the tile's top corner, #59) is PROPOSED.
- The header has not been checked at widths other than 550px. Long session names truncate before "Working".
- Harness `run_checks.py` still lists the 16 "Must fix" rows from before my work. I didn't compare against a run
  of the old page.

## Update from Opus page builder 2 (2026-12-26, later): #70 bottom bar, #71 nested details, then stills only

Built (live, not committed):
- #70 bottom bar. `components/footer/Footer.tsx` and `styles/footer.css` are new. Plan (`UsageRings`) is on the left and
  Settings on the right, fixed to the bottom. The Plan and usage-card CSS moved from header.css to footer.css. The
  `--foot-h` (44px) token is in base.css, and the page's bottom padding uses it (base.css, responsive.css).
  `#mf-corner` now sits above the bar. `Tooltip.tsx`: `data-card-place="up"` opens a card above its trigger. The
  Settings menu (`.smenu` in settings.css) opens upward. The Header's click-outside and Escape handlers watch
  `.ft-set`. Check script: `build/real-footer.mjs` (shots `live-footer-*.png`, plus the keyboard check).
- #71 nested details. `Pinned` in rowItems.tsx renders `<AgentCard nested>` (`.card.nested` in card.css: no panel,
  border, shadow or radius). Its left and right padding are measured from the row's name and cost columns
  (ResizeObserver), so it fits every list (boxes, Previous orchestrators, Earlier agents). The hover card is
  unchanged. Check script: `build/real-nested.mjs` (shots `live-nested-*.png`, plus the keyboard check).

Stills only (no source change; a CSS/DOM override on the real page):
- `build/rails-still.mjs`: `live-rails-1-*` (no boxes or rules), `live-rails-2-corners*` (corner squares). Caleb
  rejected both.
- `build/vercel-still.mjs`: run it with no argument for `live-vercel-1-*`, or with `v2` for `live-vercel-2-*`.
  - V1: one 1px panel per section, the title a plain label outside it, hairlines between orchestrators (never
    between helpers), and column labels only on MCP servers.
  - `-graph`: a cost-per-hour chart under the header, from `live/usage-hours.json` (last 24 hours).
  - V2 adds the surfaces from design-harness `tools/surfaces.py` (my surface map + boxes are in the session
    scratchpad `surf/`), 6px panels, and a leading Central IconChevronRightSmall / DownSmall column on every
    toggleable row.
- The surfaces script needs a `mods-surfaces.json`. design-harness has none, so I wrote one in the scratchpad only.
  Its light page is white, so a lighter computed card clamps to white. In light I used its inset value (#f5f5f5)
  as the page.

Open: Caleb has not picked a V2 direction. If he approves, it replaces #66 (no chevron) and #68 (box per session).
The header tile with no icon (--hover-solid) almost vanishes on the #f5f5f5 page.

## Update from Opus page builder 3 (2026-12-26): #72–#80 built (live, not committed)

Board read up to #80. Nothing committed; never push, stash or reset.

Built:
- #72 Vercel panels. Tokens in `base.css`: `--page` (#f5f5f5 / #0e0f10), `--bg` is now the CARD (#ffffff / #121315;
  dark --bg changed from #0e0f10), `--hover-solid` (#f3f3f3 / #1e1f20), `--card-line` (#e3e3e3 / #26282b, between
  card and --line-strong), `--card-r` 6px. html/body and the footer use --page. Panel styles live in `styles/panel.css`
  (`.panel` + per-list rules: #agents, #chats, #servers, #mem-agents, .req-list, .lessons, .hlp). The old session
  box rules in `sbox.css` are still there and are overridden by `.panel #agents .sbox` rules (cleanup candidate).
  No-icon header tile = card fill + --card-line ring (`header.css`).
- #73 Section headers: `components/Section.tsx` (`Section`, or `SecHead` + `SecPanel` when a section has two panels,
  as Project memory + Rules learned). Leading chevron = icons `chev` / `dchev` (Central IconChevronRightSmall /
  DownSmall). Collapsed state: `deck.secShut` in localStorage key `deck-sec`, `deck.secOpen(k)` / `deck.toggleSec(k)`.
  Keys: agents, chats, tasks, mcp, memory, rules, helpers. Row chevrons removed from MCP and Project memory rows.
- #74 Usage graph: `components/header/UsageGraph.tsx` + `styles/usage-graph.css`, placed in `App.tsx` under `<Header />`.
  Line/fill = `--a-researching`. It is `memo` and subscribes to `deck.hours` only (useSyncExternalStore), which the
  store replaces only when a figure changes, so polls don't redraw it. Data: new server route `/api/usage-hours`
  (`live/server.mjs`) → `usageHours(ms, only)` in `live/lib/usage-store.mjs` (test in `live/test/usage-store.test.mjs`).
  Fetched in `store.loadSideData` (every ~10s).
- #75 Column labels gone except MCP servers; Rules learned has its own header. #76 graph data: All = header timeframe;
  one session = that session + its T3 helper sessions, last 24h. (The coordinator thought the single graph matched
  All; it doesn't: e.g. this hour $0.81 single vs $1.54 all. Curves look alike because this session is ~92% of the
  day's spend.) #77 main-chat ring counts requests even with a Haiku-guessed plan (`listOf` in `lib/agents.ts`).
- #78 Header "Working N" removed (NowDots.tsx and now.css deleted). #79 Settings = gear: `settings` / `settings_on`
  in `scripts/gen-icons.mjs` (outlined / filled IconSettingsGear1), regenerated `icons/svgs.ts`; filled while open.
- #80 "Earlier agents" row = the panels' "+N more" row: 40px, --card-line top hairline, chevron at the avatar column
  (centred on the trunk), label right after it (x matches "+N more": chevron 29, label 57 at 550px). Panel "+N more"
  lines now use --card-line too.

Scripts (design/live-map-mockup/build/): `real-v3.mjs` (both views top/bottom/full, collapsed, helper open, dark →
`live-v3-*.png`), `real-gear.mjs` (header + bottom bar), `real-earlier.mjs` (Earlier agents vs +N more measures,
graph single vs all).

Known gaps: hover card still 4px left of the pinned details (unchanged). The graph hides when Settings → "Cost &
tokens" is off (my choice). `sbox.css` cleanup above.

## Update from Opus page builder 4 (2026-12-26): #81, #82, performance and cleanup (live, not committed)

- Checks: `cd web && npm run check` runs the typecheck, the build and the server tests in one go.
- #81: orchestrator rows show `workingOn(r)` (lib/agents.ts) in grey after the name (`.orch-now`, map.css); nothing while idle.
- #82: the usage graph is a running total with "Cost" + the shared timeframe menu (`WinMenu` in Totals.tsx, the same
  deck.win as the header). `/api/usage-hours` counts the same hours and replies as the header's window, with tokens.
  The single-session header (whole life, session records) still differs from the graph (spend log); not changed.
- Re-rendering (README "Data and logic"): `deck.render()` = your actions, `deck.changed()` = new data only when it
  differs (`lib/share.ts` keeps unchanged parts' identity). `useDeckOn(() => [...])` for components that watch only
  some data; sections are `memo`; rows reuse their element while their run is unchanged (`keep` in rowItems.tsx).
  Hover lights rows on the DOM (`paintLit` in hover.ts), so it re-renders nothing. Side data refetches after the
  session changed (10s floor) or every 60s.
- Scripts: `build/perf-v6.mjs` (render counts per commit, hover, API calls; `PAGE=<built html>` to measure another
  build), `build/real-v6.mjs <prefix>` (both views top and bottom).
