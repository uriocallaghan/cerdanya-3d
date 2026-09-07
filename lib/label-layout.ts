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
/** Keep the current cast while navigating. Repack once settled; incumbents have
 * priority and newcomers need extra space, avoiding threshold oscillations.
 * The repack runs inside the render loop, so it reuses its scratch buffers and
 * compares ids by code unit instead of by collator. */
export class StableLabelLayout {
  private visible = new Set<string>();
  private next = new Set<string>();
  private ranked: LabelCandidate[] = [];
  private boxes: number[][] = [];
  update(candidates: LabelCandidate[], moving: boolean, limit: number) {
    if (moving && this.visible.size) {
      for (const c of candidates)
        if (c.selected) {
          this.visible.add(c.id);
          break;
        }
      return this.visible;
    }
    const { ranked, boxes, visible } = this;
    ranked.length = candidates.length;
    for (let i = 0; i < candidates.length; i++) ranked[i] = candidates[i];
    ranked.sort(
      (a, b) =>
        Number(b.selected) - Number(a.selected) ||
        Number(visible.has(b.id)) - Number(visible.has(a.id)) ||
        b.priority - a.priority ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    const next = this.next;
    next.clear();
    boxes.length = 0;
    for (const c of ranked) {
      if (!c.selected) {
        if (next.size >= limit) continue;
        const gap = visible.has(c.id) ? -3 : 10;
        let blocked = false;
        for (let i = 0; i < boxes.length; i++)
          if (overlaps(c.box, boxes[i], gap)) {
            blocked = true;
            break;
          }
        if (blocked) continue;
      }
      next.add(c.id);
      boxes.push(c.box);
    }
    this.next = visible;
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
