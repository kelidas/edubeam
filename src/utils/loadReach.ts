/** A point or a direction on screen, px */
export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** To either side of the ray: a force at a band's very edge stands on it too */
const NUDGE = 1;
/** Less than this is an edge grazed, not a band in the way */
const GRAZED = 4;
/** Nearer to its member's direction than this (a sine), a force runs along the bands rather than out of them */
const ALONG = 0.35;

/** Whether a force this way stands out of its member enough to be put past what is drawn along it */
export const standsOut = (direction: ScreenPoint, along: ScreenPoint): boolean =>
  Math.abs(direction.x * along.y - direction.y * along.x) > ALONG;

/** How far from `origin` along the unit `direction` the farthest edge of the areas is, px; 0 with none in the way */
export const reachAlong = (
  origin: ScreenPoint,
  direction: ScreenPoint,
  areas: readonly (readonly ScreenPoint[])[]
): number => {
  let reach = 0;
  for (const nudge of [-NUDGE, 0, NUDGE]) {
    const from = { x: origin.x - direction.y * nudge, y: origin.y + direction.x * nudge };
    for (const area of areas) {
      area.forEach((a, i) => {
        const b = area[(i + 1) % area.length];
        const edge = { x: b.x - a.x, y: b.y - a.y };
        const cross = direction.x * edge.y - direction.y * edge.x;
        if (Math.abs(cross) < 1e-9) return;
        const to = { x: a.x - from.x, y: a.y - from.y };
        const t = (to.x * edge.y - to.y * edge.x) / cross;
        const s = (to.x * direction.y - to.y * direction.x) / cross;
        if (s >= 0 && s <= 1) reach = Math.max(reach, t);
      });
    }
  }
  return reach < GRAZED ? 0 : reach;
};
