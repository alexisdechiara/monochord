/**
 * Pushes overlapping discs apart until none overlap, the smaller one giving
 * way more. Shared by the server-side layout of the artist graph
 * (`lib/artist-graph-layout.ts`) and by the Relations page, which runs it
 * again when a period resizes the points. Pure and dependency-free.
 */
type Coords = number[] | Float32Array | Float64Array;

/**
 * Moves `xs` / `ys` in place.
 * @param radii radius of each disc, any padding included
 * @param rounds passes at most; it stops as soon as a pass moves nothing
 * @param tieAngle direction (radians) in which disc `j` leaves one sitting exactly on it
 * @returns whether it ended with no overlap left
 */
export function relaxDiscs(
  xs: Coords,
  ys: Coords,
  radii: ArrayLike<number>,
  rounds: number,
  tieAngle: (j: number) => number,
): boolean {
  const m = radii.length;
  let widest = 0;
  for (let k = 0; k < m; k++) widest = Math.max(widest, radii[k]);
  if (m < 2 || widest <= 0) return true;
  const cell = 2 * widest;
  const key = (cx: number, cy: number) => (cx + 4096) * 8192 + (cy + 4096);
  for (let round = 0; round < rounds; round++) {
    const grid = new Map<number, number[]>();
    for (let k = 0; k < m; k++) {
      const id = key(Math.floor(xs[k] / cell), Math.floor(ys[k] / cell));
      const list = grid.get(id);
      if (list) list.push(k);
      else grid.set(id, [k]);
    }
    let moved = 0;
    for (let k = 0; k < m; k++) {
      const cx = Math.floor(xs[k] / cell), cy = Math.floor(ys[k] / cell);
      const rk = radii[k];
      for (let dx = -1; dx <= 1; dx++)
        for (let dy = -1; dy <= 1; dy++) {
          const list = grid.get(key(cx + dx, cy + dy));
          if (!list) continue;
          for (const j of list) {
            if (j <= k) continue;
            const rj = radii[j];
            let vx = xs[j] - xs[k], vy = ys[j] - ys[k];
            let d = Math.hypot(vx, vy);
            const gap = rk + rj - d;
            if (gap <= 0.05) continue;
            if (d < 1e-6) {
              const angle = tieAngle(j);
              vx = Math.cos(angle);
              vy = Math.sin(angle);
              d = 1;
            }
            // Shares of the gap each one gives: by area, so a big disc barely moves.
            const giveK = (rj * rj) / (rk * rk + rj * rj);
            xs[k] -= (vx / d) * gap * giveK;
            ys[k] -= (vy / d) * gap * giveK;
            xs[j] += (vx / d) * gap * (1 - giveK);
            ys[j] += (vy / d) * gap * (1 - giveK);
            moved++;
          }
        }
    }
    if (!moved) return true;
  }
  return false;
}
