// The agent map's sizes, in one place (board #64). The map's SVG (Gut.tsx), the pinned card's inset (rowItems.tsx)
// and the CSS all read these: main.tsx copies them onto :root as --row-h, --row-mid, --map-trunk, --map-av and
// --map-step, so a row's height never drifts between the drawing and the layout.
export const ROW = 44 // one agent row, px (#64; was 36)
export const MID = ROW / 2 // the row's middle: where the line, dot and avatar centre sit
export const AV = 8 // the avatar's left edge at depth 0 (the row's left padding)
export const AV_SIZE = 18 // the avatar's size
export const TRUNK = AV + AV_SIZE / 2 // the orchestrator's line runs down the middle of its avatar
export const STEP = 36 // a helper's avatar starts this much further in per level
export const TILE = 20 // a session row's project icon tile, centred on the trunk (#68)

export function applySizeVars(root: HTMLElement = document.documentElement) {
  const px = (n: number) => n + 'px'
  for (const [k, v] of Object.entries({ '--row-h': ROW, '--row-mid': MID, '--map-av': AV, '--map-av-size': AV_SIZE, '--map-trunk': TRUNK, '--map-step': STEP, '--map-tile': TILE }))
    root.style.setProperty(k, px(v))
}
