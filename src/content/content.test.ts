import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GARDEN_ITEMS, GARDEN_MARKER_IMG, GARDEN_SHELF_IMG } from "./garden";
import { caseStudyLabel, contentKey, getContent, isLocale, localize, mainProjects, otherProjects, str } from "./index";

const content = getContent();

describe("content", () => {
  it("has the same UI keys in every language", () => {
    expect(Object.keys(content.ui.pt).sort()).toEqual(Object.keys(content.ui.en).sort());
  });

  it("has both languages filled in every localized field", () => {
    const empty: string[] = [];
    const walk = (value: unknown, path: string) => {
      if (Array.isArray(value)) return value.forEach((v, i) => walk(v, `${path}[${i}]`));
      if (value && typeof value === "object") {
        const obj = value as Record<string, unknown>;
        if ("en" in obj && "pt" in obj && typeof obj.en === "string") {
          if (!obj.en || !obj.pt) empty.push(path);
          return;
        }
        Object.entries(obj).forEach(([k, v]) => walk(v, `${path}.${k}`));
      }
    };
    walk({ ...content, ui: undefined }, "content");
    expect(empty).toEqual([]);
  });

  it("keeps the featured projects in the chosen order", () => {
    expect(mainProjects().map((p) => p.slug)).toEqual(["keeptask", "info4all", "phporto", "phparrot", "uvalab", "aws-terraform"]);
    expect(otherProjects().every((p) => !p.main)).toBe(true);
  });

  it("uses unique project slugs", () => {
    const slugs = content.projects.map((p) => p.slug);
    expect(new Set(slugs).size).toBe(slugs.length);
  });
});

describe("case study label", () => {
  it("joins the link text and the project name in both languages", () => {
    const keeptask = content.projects.find((p) => p.slug === "keeptask")!;
    expect(caseStudyLabel("pt-br", keeptask)).toBe("Ler o estudo de caso: Keeptask");
    expect(caseStudyLabel("en", keeptask)).toBe("Read the case study: Keeptask");
  });
});

describe("locales", () => {
  it("maps routes to content keys", () => {
    expect(contentKey("en")).toBe("en");
    expect(contentKey("pt-br")).toBe("pt");
    expect(isLocale("pt-br")).toBe(true);
    expect(isLocale("fr")).toBe(false);
  });

  it("localizes text and UI strings", () => {
    expect(localize({ en: "Hi", pt: "Oi" }, "pt-br")).toBe("Oi");
    expect(str("en", "featured")).toBe("Featured work");
    expect(() => str("en", "does-not-exist")).toThrow();
  });
});

describe("root redirect page", () => {
  it("carries the current home wording, not the old one", () => {
    const html = readFileSync("public/index.html", "utf8");
    expect(html).not.toContain("develop it with AI agents");
    expect(html).toContain("Software engineering, full-stack development, cloud infrastructure, and agentic workflows.");
    expect(content.ui.en.heroLine).toContain("Software engineering, full-stack development, cloud infrastructure, and agentic workflows.");
  });
});

describe("Connect MCP Gemini labels", () => {
  it("omits the deprecated validated badge label in PT and EN while preserving Gemini subtitle", () => {
    for (const locale of ["pt", "en"] as const) {
      expect("mcpValidated" in content.ui[locale]).toBe(false);
      expect(content.ui[locale].mcpGeminiSubPrefix).not.toMatch(/:\s*$/);
      expect(content.ui[locale].mcpToConfirm).toBeTruthy();
    }
  });
});

describe("Connect MCP ChatGPT subtitle", () => {
  it("reflects Plugins and Business/Enterprise/Edu without Developer Mode in PT and EN", () => {
    for (const locale of ["pt", "en"] as const) {
      expect(content.ui[locale].mcpGptSub).toContain("Plugins");
      expect(content.ui[locale].mcpGptSub).toContain("Business");
      expect(content.ui[locale].mcpGptSub).toContain("Enterprise/Edu");
      expect(content.ui[locale].mcpGptSub).not.toMatch(/Developer Mode/i);
    }
  });
});

describe("garden content", () => {
  const interactivePlants = GARDEN_ITEMS.filter((item) => !item.decorative && item.kind !== "tablet");
  const interactiveTablet = GARDEN_ITEMS.filter((item) => item.kind === "tablet");
  const decorative = GARDEN_ITEMS.filter((item) => item.decorative);

  it("has 14 interactive plants with non-empty PT and EN content in site.json", () => {
    expect(interactivePlants).toHaveLength(14);
    expect(content.gardenPlants).toHaveLength(14);

    for (const item of interactivePlants) {
      const plant = content.gardenPlants.find((p) => p.id === item.id);
      expect(plant, `missing gardenPlants entry for ${item.id}`).toBeDefined();
      for (const locale of ["pt", "en"] as const) {
        expect(plant!.name[locale].trim().length).toBeGreaterThan(0);
        expect(plant!.subtitle[locale].trim().length).toBeGreaterThan(0);
        expect(plant!.paragraphs[locale].length).toBeGreaterThan(0);
        for (const p of plant!.paragraphs[locale]) {
          expect(p.trim().length).toBeGreaterThan(0);
        }
      }
    }
  });

  it("marks tablet as interactive (hidden on mobile shelf) and piteco as decorative", () => {
    expect(interactiveTablet.map((t) => t.id)).toEqual(["tablet"]);
    expect(interactiveTablet[0]?.decorative).toBeFalsy();
    expect(interactiveTablet[0]?.hideOnMobile).toBe(true);
    expect(decorative.map((d) => d.id)).toEqual(["piteco"]);
    for (const item of decorative) {
      expect(item.decorative).toBe(true);
    }
  });

  it("references existing /images/garden/*.webp files on disk", () => {
    const imgs = [...GARDEN_ITEMS.map((item) => item.img), GARDEN_SHELF_IMG, GARDEN_MARKER_IMG];
    for (const img of imgs) {
      expect(img).toMatch(/^\/images\/garden\/[^/]+\.webp$/);
      expect(existsSync(`public${img}`), `missing public${img}`).toBe(true);
    }
  });
});
