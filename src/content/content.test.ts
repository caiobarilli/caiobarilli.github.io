import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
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
    expect(html).toContain("ship with infrastructure as code, and develop with AI agents");
    expect(content.ui.en.heroLine).toContain("ship with infrastructure as code, and develop with AI agents");
  });
});

describe("Connect MCP Gemini validated status", () => {
  it("carries a validated badge label next to the unconfirmed one in PT and EN", () => {
    for (const locale of ["pt", "en"] as const) {
      expect(content.ui[locale].mcpValidated).toBe(locale === "pt" ? "VALIDADO" : "VALIDATED");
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
