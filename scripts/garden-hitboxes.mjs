#!/usr/bin/env node
/**
 * Extracts precomputed SVG clip-path polygons from the alpha channel of each
 * interactive plant image in public/images/garden/.
 *
 * Uses Marching Squares on a downsampled alpha grid followed by
 * Ramer-Douglas-Peucker simplification so transparent margins and gaps between
 * leaves do not capture pointer events.
 *
 * Output: src/content/garden-hitboxes.ts (normalized 0..1 coordinates for
 * SVG <clipPath clipPathUnits="objectBoundingBox"> with clip-rule="evenodd").
 */

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUTPUT_PATH = path.join(ROOT, "src", "content", "garden-hitboxes.ts");

const PLANTS = [
  { id: "lavanda", file: "plant-3.webp" },
  { id: "girassol", file: "plant-4.webp" },
  { id: "rosa", file: "plant-5.webp" },
  { id: "orquidea", file: "plant-6.webp" },
  { id: "tomate", file: "plant-7.webp" },
  { id: "coleus", file: "plant-8.webp" },
  { id: "bromelia", file: "plant-16.webp" },
  { id: "morango", file: "plant-9.webp" },
  { id: "bordo", file: "plant-10.webp" },
  { id: "monstera", file: "plant-11.webp" },
  { id: "oregano", file: "plant-12.webp" },
  { id: "salvia", file: "plant-13.webp" },
  { id: "espada", file: "plant-14.webp" },
  { id: "tablet", file: "tablet.webp" },
  { id: "jiboia", file: "plant-15.webp" },
];

const GRID_MAX_DIM = 180;
const ALPHA_THRESHOLD = 32;
const SIMPLIFY_EPSILON = 0.008;
const MIN_RING_AREA = 0.0008;

/**
 * Marching Squares contour tracer on a padded binary grid.
 * Returns closed rings in grid pixel coordinates.
 */
function traceContours(binary, width, height) {
  // Pad by 1 pixel of 0s around the border so every contour is guaranteed closed.
  const pw = width + 2;
  const ph = height + 2;
  const padded = new Uint8Array(pw * ph);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      padded[(y + 1) * pw + (x + 1)] = binary[y * width + x];
    }
  }

  // Directed boundary edges between 1-cells and 0-cells (pixel corner lattice).
  // For every 1-cell at (x, y), emit CW edges around its 4 sides where neighbor is 0:
  //   top    (x, y)     -> (x+1, y)
  //   right  (x+1, y)   -> (x+1, y+1)
  //   bottom (x+1, y+1) -> (x, y+1)
  //   left   (x, y+1)   -> (x, y)
  const edgesFrom = new Map();
  const addEdge = (x1, y1, x2, y2) => {
    const key = `${x1},${y1}`;
    let list = edgesFrom.get(key);
    if (!list) {
      list = [];
      edgesFrom.set(key, list);
    }
    list.push({ x1, y1, x2, y2, used: false });
  };

  for (let y = 1; y <= height; y++) {
    for (let x = 1; x <= width; x++) {
      if (!padded[y * pw + x]) continue;
      if (!padded[(y - 1) * pw + x]) addEdge(x, y, x + 1, y);
      if (!padded[y * pw + (x + 1)]) addEdge(x + 1, y, x + 1, y + 1);
      if (!padded[(y + 1) * pw + x]) addEdge(x + 1, y + 1, x, y + 1);
      if (!padded[y * pw + (x - 1)]) addEdge(x, y + 1, x, y);
    }
  }

  const rings = [];

  for (const list of edgesFrom.values()) {
    for (const startEdge of list) {
      if (startEdge.used) continue;
      const ring = [];
      let current = startEdge;
      while (current && !current.used) {
        current.used = true;
        ring.push([current.x1 - 1, current.y1 - 1]);
        const nextList = edgesFrom.get(`${current.x2},${current.y2}`);
        if (!nextList) break;

        // If multiple edges meet at a saddle vertex, pick the sharpest right turn
        // to keep exterior contours and interior holes cleanly separated.
        const dx = current.x2 - current.x1;
        const dy = current.y2 - current.y1;
        let chosen = null;
        let bestScore = -Infinity;
        for (const candidate of nextList) {
          if (candidate.used) continue;
          const ndx = candidate.x2 - candidate.x1;
          const ndy = candidate.y2 - candidate.y1;
          // Right turn in screen coords (y-down): cross = dx*ndy - dy*ndx > 0
          const cross = dx * ndy - dy * ndx;
          const dot = dx * ndx + dy * ndy;
          const score = cross > 0 ? 3 : dot > 0 ? 2 : cross < 0 ? 1 : 0;
          if (score > bestScore) {
            bestScore = score;
            chosen = candidate;
          }
        }
        current = chosen;
      }
      if (ring.length >= 4) {
        rings.push(ring);
      }
    }
  }

  return rings;
}

function polygonArea(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    area += x1 * y2 - x2 * y1;
  }
  return Math.abs(area) / 2;
}

function pointSegmentDist(p, a, b) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(p[0] - a[0], p[1] - a[1]);
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lenSq));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

function rdpOpen(pts, eps) {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let maxIdx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = pointSegmentDist(pts[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }
  if (maxDist > eps) {
    const left = rdpOpen(pts.slice(0, maxIdx + 1), eps);
    const right = rdpOpen(pts.slice(maxIdx), eps);
    return left.slice(0, -1).concat(right);
  }
  return [first, last];
}

function simplifyClosedRing(pts, eps) {
  // Remove collinear intermediate points first.
  const dedup = [];
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[(i - 1 + pts.length) % pts.length];
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];
    const cross = (curr[0] - prev[0]) * (next[1] - curr[1]) - (curr[1] - prev[1]) * (next[0] - curr[0]);
    if (Math.abs(cross) > 1e-9) dedup.push(curr);
  }
  if (dedup.length < 3) return [];

  // Split at the two farthest opposite points to run RDP cleanly on a closed ring.
  let splitIdx = 0;
  let maxD = -1;
  for (let i = 1; i < dedup.length; i++) {
    const d = Math.hypot(dedup[i][0] - dedup[0][0], dedup[i][1] - dedup[0][1]);
    if (d > maxD) {
      maxD = d;
      splitIdx = i;
    }
  }
  const part1 = rdpOpen(dedup.slice(0, splitIdx + 1), eps);
  const part2 = rdpOpen(dedup.slice(splitIdx).concat([dedup[0]]), eps);
  const merged = part1.slice(0, -1).concat(part2.slice(0, -1));
  return merged.length >= 3 ? merged : [];
}

function fmt(n) {
  const clamped = Math.max(0, Math.min(1, n));
  return Number(clamped.toFixed(3)).toString();
}

function ringToSvgSubpath(ring) {
  const [x0, y0] = ring[0];
  let d = `M${fmt(x0)} ${fmt(y0)}`;
  for (let i = 1; i < ring.length; i++) {
    d += `L${fmt(ring[i][0])} ${fmt(ring[i][1])}`;
  }
  return `${d}Z`;
}

async function processPlant({ id, file }) {
  const imgPath = path.join(ROOT, "public", "images", "garden", file);
  const img = sharp(imgPath);
  const meta = await img.metadata();
  const scale = GRID_MAX_DIM / Math.max(meta.width, meta.height);
  const gw = Math.max(16, Math.round(meta.width * scale));
  const gh = Math.max(16, Math.round(meta.height * scale));

  const { data } = await img
    .resize(gw, gh, { fit: "fill", kernel: "nearest" })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const binary = new Uint8Array(gw * gh);
  for (let i = 0; i < gw * gh; i++) {
    binary[i] = data[i * 4 + 3] >= ALPHA_THRESHOLD ? 1 : 0;
  }

  const rawRings = traceContours(binary, gw, gh);
  const simplifiedRings = [];
  for (const ring of rawRings) {
    const norm = ring.map(([x, y]) => [x / gw, y / gh]);
    const area = polygonArea(norm);
    if (area < MIN_RING_AREA) continue;
    const simp = simplifyClosedRing(norm, SIMPLIFY_EPSILON);
    if (simp.length >= 3 && polygonArea(simp) >= MIN_RING_AREA) {
      simplifiedRings.push(simp);
    }
  }

  // Sort rings by area descending so the primary silhouette is always first.
  simplifiedRings.sort((a, b) => polygonArea(b) - polygonArea(a));

  const pathData = simplifiedRings.map(ringToSvgSubpath).join("");
  const vertexCount = simplifiedRings.reduce((sum, r) => sum + r.length, 0);

  // Find a guaranteed interior anchor point (largest horizontal run inside alpha)
  // useful for tests and verification.
  let bestRun = 0;
  let anchor = [0.5, 0.5];
  for (let y = 0; y < gh; y++) {
    let runStart = -1;
    for (let x = 0; x <= gw; x++) {
      const solid = x < gw && binary[y * gw + x] === 1;
      if (solid && runStart === -1) runStart = x;
      if (!solid && runStart !== -1) {
        const len = x - runStart;
        if (len > bestRun) {
          bestRun = len;
          anchor = [(runStart + len / 2) / gw, (y + 0.5) / gh];
        }
        runStart = -1;
      }
    }
  }

  return {
    id,
    pathData,
    rings: simplifiedRings.length,
    vertices: vertexCount,
    anchor: [Number(anchor[0].toFixed(4)), Number(anchor[1].toFixed(4))],
  };
}

async function main() {
  const results = [];
  for (const plant of PLANTS) {
    const res = await processPlant(plant);
    results.push(res);
    console.log(
      `${res.id.padEnd(10)} rings=${String(res.rings).padEnd(2)} vertices=${String(res.vertices).padEnd(3)} anchor=[${res.anchor.join(", ")}]`,
    );
  }

  const entries = results
    .map(
      (r) =>
        `  ${r.id}: {\n    path: "${r.pathData}",\n    anchor: [${r.anchor[0]}, ${r.anchor[1]}],\n  },`,
    )
    .join("\n");

  const output = `// Auto-generated by scripts/garden-hitboxes.mjs from the alpha channel of public/images/garden/plant-*.webp.
// Do not edit by hand; re-run \`node scripts/garden-hitboxes.mjs\` if any plant artwork changes.

export type GardenPlantHitbox = {
  /** Normalized 0..1 SVG path data (use with clipPathUnits="objectBoundingBox" and clipRule="evenodd"). */
  path: string;
  /** Guaranteed opaque interior point in normalized 0..1 image coordinates. */
  anchor: readonly [number, number];
};

export const GARDEN_PLANT_HITBOXES: Record<string, GardenPlantHitbox> = {
${entries}
};
`;

  await writeFile(OUTPUT_PATH, output, "utf8");
  console.log(`\nWrote ${path.relative(ROOT, OUTPUT_PATH)}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
