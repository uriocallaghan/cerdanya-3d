export type LabelCandidate = {
  id: string;
  box: number[];
  priority: number;
  selected: boolean;
};
const overlaps = (a: number[], b: number[], gap: number) =>
  a[0] < b[2] + gap &&
  a[2] + gap > b[0] &&
  a[1] < b[3] + gap &&
  a[3] + gap > b[1];
/** How many names may be drawn at once. A name's box is about 33x80 CSS
 * pixels, so a viewport holds far more than the flat 16/34 this used to allow;
 * the real limit is the overlap test below, and this only keeps a pathological
 * close-up from writing a hundred transforms a frame. */
export function labelBudget(width: number, height: number) {
  return Math.max(18, Math.min(110, Math.round((width * height) / 9000)));
}
/** Keep the current cast while navigating. Repack once settled; incumbents have
 * priority and newcomers need extra space, avoiding threshold oscillations. */
export class StableLabelLayout {
  private visible = new Set<string>();
  update(candidates: LabelCandidate[], moving: boolean, limit: number) {
    if (moving && this.visible.size) {
      const selected = candidates.find((c) => c.selected);
      if (selected) this.visible.add(selected.id);
      return this.visible;
    }
    const ranked = [...candidates].sort(
      (a, b) =>
        Number(b.selected) - Number(a.selected) ||
        Number(this.visible.has(b.id)) - Number(this.visible.has(a.id)) ||
        b.priority - a.priority ||
        a.id.localeCompare(b.id),
    );
    const next = new Set<string>(),
      boxes: number[][] = [];
    for (const c of ranked) {
      if (
        !c.selected &&
        (next.size >= limit ||
          boxes.some((b) =>
            overlaps(c.box, b, this.visible.has(c.id) ? -5 : 4),
          ))
      )
        continue;
      next.add(c.id);
      boxes.push(c.box);
    }
    this.visible = next;
    return next;
  }
  clear() {
    this.visible.clear();
  }
}
export function retainedElevation(
  sample: number | null,
  previous: number | undefined,
) {
  return sample !== null && Number.isFinite(sample) ? sample : previous;
}

export type ElevationState = { ground?: number; revision: number };
/** DEM samples are independent of camera movement. Failed reads remain retryable. */
export function cachedElevation(
  state: ElevationState,
  revision: number,
  query: () => number | undefined,
) {
  if (state.revision !== revision) {
    const sample = query();
    if (sample !== undefined && Number.isFinite(sample) && sample > 0) {
      state.ground = sample;
      state.revision = revision;
    }
  }
  return state.ground;
}

export type LabelFrame = {
  /** Clip-space w and z of the anchor, straight from the projection matrix. */
  w: number;
  z: number;
  x: number;
  y: number;
  /** Measured label width in CSS pixels. */
  width: number;
};
export type Viewport = {
  width: number;
  height: number;
  /** Bands along each edge that the interface covers, in CSS pixels. */
  insets: { top: number; right: number; bottom: number; left: number };
  /** Floating controls over the map, as [x0, y0, x1, y1] boxes. */
  blocked: number[][];
};
/** A label is drawn only where the whole name fits: behind the camera, past the
 * far plane, half off the edge, under the bottom sheet or under a floating
 * control all disqualify it. The name sits above its anchor, centred on it. */
export function labelOnScreen(frame: LabelFrame, view: Viewport) {
  if (!(frame.w > 0) || frame.z / frame.w > 1) return false;
  const half = frame.width / 2,
    { insets } = view;
  const x0 = frame.x - half,
    x1 = frame.x + half,
    y0 = frame.y - 27,
    y1 = frame.y;
  if (x0 <= insets.left + 6 || x1 >= view.width - insets.right - 6)
    return false;
  if (y0 <= insets.top + 2 || y1 >= view.height - insets.bottom - 4)
    return false;
  for (const b of view.blocked)
    if (x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]) return false;
  return true;
}
/** Writing `transform` on every label on every frame is the single biggest
 * source of layout work, so skip sub-pixel moves — but never the first write,
 * whose previous position is not a number. */
export function labelMoved(
  previous: { x: number; y: number },
  next: { x: number; y: number },
) {
  return (
    !Number.isFinite(previous.x) ||
    !Number.isFinite(previous.y) ||
    Math.abs(next.x - previous.x) > 0.2 ||
    Math.abs(next.y - previous.y) > 0.2
  );
}
