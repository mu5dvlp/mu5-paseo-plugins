import type { Commit } from "../shared/git";

/** One row of the graph. Lane indexes are columns; each segment is drawn in its own lane color. */
export interface GraphRow {
  commit: Commit;
  /** Column of the commit dot. */
  column: number;
  /** Lanes with a line in the upper half of the row (coming from newer commits). */
  top: number[];
  /** Lanes with a line in the lower half of the row (going to older commits). */
  bottom: number[];
  /** Horizontal connectors at mid-height: `lane` is the side branch whose color is used. */
  links: { from: number; to: number; lane: number }[];
  /** Number of columns this row needs. */
  width: number;
}

export interface GraphLayout {
  rows: GraphRow[];
  maxWidth: number;
}

function freeSlot(lanes: (string | null)[], avoid: number): number {
  for (let i = 0; i < lanes.length; i += 1) {
    if (lanes[i] === null && i !== avoid) return i;
  }
  return lanes.length === avoid ? avoid + 1 : lanes.length;
}

function activeLanes(lanes: (string | null)[]): number[] {
  const result: number[] = [];
  lanes.forEach((hash, index) => {
    if (hash !== null) result.push(index);
  });
  return result;
}

/**
 * Assigns columns like `git log --graph`: each lane waits for a commit hash. A commit takes the
 * leftmost lane waiting for it, other lanes waiting for it merge in, and its parents take over.
 */
export function layoutGraph(commits: Commit[]): GraphLayout {
  const lanes: (string | null)[] = [];
  const rows: GraphRow[] = [];
  let maxWidth = 1;

  for (const commit of commits) {
    let column = lanes.indexOf(commit.hash);
    if (column === -1) {
      column = freeSlot(lanes, -1);
      lanes[column] = null;
    }
    const top = activeLanes(lanes);
    const links: GraphRow["links"] = [];

    // Other children of this commit converge into its column.
    lanes.forEach((hash, index) => {
      if (hash === commit.hash && index !== column) {
        links.push({ from: index, to: column, lane: index });
        lanes[index] = null;
      }
    });

    const [first, ...rest] = commit.parents;
    lanes[column] = first ?? null;

    for (const parent of rest) {
      let target = lanes.indexOf(parent);
      if (target === -1) {
        target = freeSlot(lanes, column);
        while (lanes.length < target) lanes.push(null);
        lanes[target] = parent;
      }
      if (target !== column) links.push({ from: column, to: target, lane: target });
    }

    while (lanes.length > 0 && lanes[lanes.length - 1] === null) lanes.pop();

    const bottom = activeLanes(lanes);
    const width =
      Math.max(column, ...top, ...bottom, ...links.flatMap((link) => [link.from, link.to])) + 1;
    maxWidth = Math.max(maxWidth, width);
    rows.push({ commit, column, top, bottom, links, width });
  }

  return { rows, maxWidth };
}
