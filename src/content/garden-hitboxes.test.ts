import path from "node:path";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { GARDEN_ITEMS } from "./garden";
import { GARDEN_PLANT_HITBOXES } from "./garden-hitboxes";

const ROOT = process.cwd();

function parseSvgRings(pathData: string): [number, number][][] {
  const rings: [number, number][][] = [];
  for (const sub of pathData.split("Z")) {
    const trimmed = sub.trim();
    if (!trimmed) continue;
    const pts: [number, number][] = [];
    const tokens = trimmed.match(/[ML][^ML]+/g) ?? [];
    for (const tok of tokens) {
      const parts = tok.slice(1).trim().split(/\s+/).map(Number);
      const x = parts[0];
      const y = parts[1];
      if (x !== undefined && y !== undefined) {
        pts.push([x, y]);
      }
    }
    if (pts.length >= 3) rings.push(pts);
  }
  return rings;
}

/** Ray-casting even-odd point-in-multipolygon check (matches SVG clip-rule="evenodd"). */
function pointInEvenOddPath(px: number, py: number, rings: [number, number][][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const pi = ring[i];
      const pj = ring[j];
      if (!pi || !pj) continue;
      const [xi, yi] = pi;
      const [xj, yj] = pj;
      const intersects = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
      if (intersects) inside = !inside;
    }
  }
  return inside;
}

describe("GARDEN_PLANT_HITBOXES", () => {
  const interactiveItems = GARDEN_ITEMS.filter((item) => !item.decorative);

  it("provides a valid precomputed alpha hitbox for all 15 interactive items (14 plants + tablet)", () => {
    expect(interactiveItems).toHaveLength(15);
    for (const plant of interactiveItems) {
      const hitbox = GARDEN_PLANT_HITBOXES[plant.id];
      expect(hitbox, `missing hitbox for ${plant.id}`).toBeDefined();
      if (!hitbox) continue;
      expect(hitbox.path.startsWith("M")).toBe(true);
      expect(hitbox.path.endsWith("Z")).toBe(true);

      const rings = parseSvgRings(hitbox.path);
      expect(rings.length, `${plant.id} has at least one ring`).toBeGreaterThanOrEqual(1);

      for (const ring of rings) {
        for (const [x, y] of ring) {
          expect(x).toBeGreaterThanOrEqual(0);
          expect(x).toBeLessThanOrEqual(1);
          expect(y).toBeGreaterThanOrEqual(0);
          expect(y).toBeLessThanOrEqual(1);
        }
      }

      const [ax, ay] = hitbox.anchor;
      expect(pointInEvenOddPath(ax, ay, rings), `${plant.id} anchor is inside mask`).toBe(true);
      expect(pointInEvenOddPath(0.01, 0.01, rings), `${plant.id} top-left transparent corner is outside mask`).toBe(false);
      expect(pointInEvenOddPath(0.99, 0.01, rings), `${plant.id} top-right transparent corner is outside mask`).toBe(false);
    }
  });

  it("preserves multi-ring cutouts for items with transparent gaps", () => {
    for (const id of ["monstera", "lavanda", "tomate", "jiboia", "tablet"]) {
      const hitbox = GARDEN_PLANT_HITBOXES[id];
      expect(hitbox, `missing hitbox for ${id}`).toBeDefined();
      if (!hitbox) continue;
      const rings = parseSvgRings(hitbox.path);
      expect(rings.length, `${id} should preserve interior gaps/cutouts`).toBeGreaterThan(1);
    }
  });

  it("matches real opaque pixels in each interactive item artwork alpha channel", async () => {
    for (const plant of interactiveItems) {
      const hitbox = GARDEN_PLANT_HITBOXES[plant.id];
      expect(hitbox, `missing hitbox for ${plant.id}`).toBeDefined();
      if (!hitbox) continue;
      const imgPath = path.join(ROOT, "public", plant.img.replace(/^\//, ""));
      const { data, info } = await sharp(imgPath)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });

      const ax = Math.min(info.width - 1, Math.floor(hitbox.anchor[0] * info.width));
      const ay = Math.min(info.height - 1, Math.floor(hitbox.anchor[1] * info.height));
      const anchorAlpha = data[(ay * info.width + ax) * 4 + 3];
      expect(anchorAlpha, `${plant.id} anchor pixel should be opaque`).toBeGreaterThanOrEqual(32);

      // Top-left corner pixel of every plant artwork is transparent.
      const cornerAlpha = data[3];
      expect(cornerAlpha, `${plant.id} top-left corner should be transparent`).toBeLessThan(32);
    }
  });
});
