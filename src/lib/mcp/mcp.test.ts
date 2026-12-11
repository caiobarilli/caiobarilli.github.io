import { describe, expect, it } from "vitest";
import { getContent } from "@/content";
import { pickRandomSuggestions } from "@/components/AskSection";
import { callMcpTool, parseMcpTransportBody } from "./client";
import { formatMcpResponse } from "./formatters";
import { routeQuestion } from "./router";
import { MCP_TOOL_NAMES, McpClientError } from "./types";

describe("MCP deterministic router", () => {
  it("routes all 20 suggested questions in both PT-BR and EN to real MCP tools", () => {
    const { askQuestions } = getContent();
    expect(askQuestions).toHaveLength(20);

    const usedTools = new Set<string>();
    for (const q of askQuestions) {
      const pt = routeQuestion(q.text.pt, "pt-br");
      expect(pt.supported, `PT question failed to route: ${q.text.pt}`).toBe(true);
      if (pt.supported) {
        expect(MCP_TOOL_NAMES).toContain(pt.tool);
        expect(pt.args.lang).toBe("pt-br");
        usedTools.add(pt.tool);
      }

      const en = routeQuestion(q.text.en, "en");
      expect(en.supported, `EN question failed to route: ${q.text.en}`).toBe(true);
      if (en.supported) {
        expect(MCP_TOOL_NAMES).toContain(en.tool);
        expect(en.args.lang).toBe("en");
        usedTools.add(en.tool);
      }
    }

    // All 6 real MCP tools are exercised across the 20-question bank.
    expect(usedTools.size).toBe(6);
  });

  it("exposes all 10 real MCP tools and routes personal, interests, faq and achievements questions", () => {
    expect(MCP_TOOL_NAMES).toHaveLength(10);

    const cases: Array<{ q: string; locale: "pt-br" | "en"; tool: string; expectedArgs: Record<string, unknown> }> = [
      // get_personal
      { q: "Em que ano o Caio nasceu e qual sua cidade?", locale: "pt-br", tool: "get_personal", expectedArgs: { lang: "pt-br", section: "origin" } },
      { q: "What spoken languages does Caio speak?", locale: "en", tool: "get_personal", expectedArgs: { lang: "en", section: "origin" } },
      { q: "Quais são os valores e a personalidade do Caio?", locale: "pt-br", tool: "get_personal", expectedArgs: { lang: "pt-br", section: "personality" } },
      { q: "What is Caio's daily routine and lifestyle?", locale: "en", tool: "get_personal", expectedArgs: { lang: "en", section: "lifestyle" } },
      // get_interests
      { q: "Quais são os hobbies do Caio?", locale: "pt-br", tool: "get_interests", expectedArgs: { lang: "pt-br", section: "hobbies" } },
      { q: "Which sports does Caio practice or watch?", locale: "en", tool: "get_interests", expectedArgs: { lang: "en", section: "sports" } },
      { q: "Que tipo de música o Caio gosta e não gosta?", locale: "pt-br", tool: "get_interests", expectedArgs: { lang: "pt-br", section: "music" } },
      { q: "What food and drinks does Caio like?", locale: "en", tool: "get_interests", expectedArgs: { lang: "en", section: "gastronomy" } },
      { q: "Quais viagens e destinos o Caio quer conhecer?", locale: "pt-br", tool: "get_interests", expectedArgs: { lang: "pt-br", section: "travel" } },
      { q: "What movies, books and games does Caio enjoy?", locale: "en", tool: "get_interests", expectedArgs: { lang: "en", section: "culture" } },
      { q: "Quais são os interesses pessoais do Caio?", locale: "pt-br", tool: "get_interests", expectedArgs: { lang: "pt-br", section: "all" } },
      // get_faq
      { q: "Onde vejo a FAQ e perguntas frequentes?", locale: "pt-br", tool: "get_faq", expectedArgs: { lang: "pt-br", category: "all", include_policy: true } },
      { q: "What can he deliver according to his capability policy?", locale: "en", tool: "get_faq", expectedArgs: { lang: "en", category: "capability", include_policy: true } },
      // get_achievements
      { q: "Quais são as conquistas, marcos e ponto de virada do Caio?", locale: "pt-br", tool: "get_achievements", expectedArgs: { lang: "pt-br" } },
      { q: "What are Caio's open source milestones and non-coding skills?", locale: "en", tool: "get_achievements", expectedArgs: { lang: "en" } },
      { q: "Como funciona a orquestração com Google Antigravity, Swarm e OpenDesign?", locale: "pt-br", tool: "get_stack", expectedArgs: { lang: "pt-br", domain: "ai-agents" } },
      { q: "Does Caio work with Playwright, WCAG accessibility and Clean Architecture?", locale: "en", tool: "get_stack", expectedArgs: { lang: "en", domain: "backend" } },
      { q: "Quais eventos como WordCamp e PHP Day o Caio participou?", locale: "pt-br", tool: "get_achievements", expectedArgs: { lang: "pt-br" } },
      { q: "What is Caio's experience with dbt, Trino and Data Lakehouse?", locale: "en", tool: "get_project", expectedArgs: { slug: "info4all", lang: "en" } },
    ];

    for (const c of cases) {
      expect(routeQuestion(c.q, c.locale), `Failed to route: ${c.q}`).toEqual({
        supported: true,
        tool: c.tool,
        args: c.expectedArgs,
      });
    }
  });

  it("rejects out-of-scope questions instead of guessing a tool", () => {
    const unsupported = [
      "Qual a receita de bolo de cenoura?",
      "What is the weather in Tokyo tomorrow?",
      "Quanto é 2 + 2?",
      "Me conte uma piada",
      "What is his salary expectation?",
    ];

    for (const q of unsupported) {
      expect(routeQuestion(q, "pt-br")).toEqual({ supported: false, reason: "unsupported" });
      expect(routeQuestion(q, "en")).toEqual({ supported: false, reason: "unsupported" });
    }
  });

  it("returns empty reason for blank queries", () => {
    expect(routeQuestion("   ", "pt-br")).toEqual({ supported: false, reason: "empty" });
  });
});

describe("MCP Streamable HTTP client", () => {
  it("parses SSE event-stream responses with structuredContent", async () => {
    const sseBody =
      'event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"structuredContent":{"meta":{"lang":"pt-br","source_url":"https://caiobarilli.github.io/pt-br/"},"data":{"name":"Caio Barilli"}}}}\n\n';

    const fakeFetch: typeof fetch = async () =>
      new Response(sseBody, {
        status: 200,
        headers: { "Content-Type": "text/event-stream" },
      });

    const envelope = await callMcpTool("get_profile", { lang: "pt-br" }, { fetchImpl: fakeFetch });
    expect(envelope.meta?.lang).toBe("pt-br");
    expect(envelope.data?.name).toBe("Caio Barilli");
  });

  it("falls back to JSON text content when structuredContent is absent", async () => {
    const jsonBody = JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      result: {
        content: [{ type: "text", text: JSON.stringify({ meta: { lang: "en" }, data: { total: 1, articles: [] } }) }],
      },
    });

    const fakeFetch: typeof fetch = async () =>
      new Response(jsonBody, {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    const envelope = await callMcpTool("get_articles", { lang: "en" }, { fetchImpl: fakeFetch });
    expect(envelope.meta?.lang).toBe("en");
  });

  it("throws typed HTTP_ERROR on non-2xx responses", async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32003, message: "Forbidden origin" } }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });

    await expect(callMcpTool("get_profile", { lang: "en" }, { fetchImpl: fakeFetch })).rejects.toMatchObject({
      name: "McpClientError",
      code: "HTTP_ERROR",
      status: 403,
    });
  });

  it("throws typed RPC_ERROR when JSON-RPC returns error or isError", async () => {
    const fakeFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { isError: true, content: [{ type: "text", text: "Bad arg" }] } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    await expect(callMcpTool("get_project", { slug: "keeptask" }, { fetchImpl: fakeFetch })).rejects.toMatchObject({
      code: "RPC_ERROR",
    });
  });

  it("throws ABORTED when caller aborts before fetch", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(callMcpTool("get_profile", {}, { signal: controller.signal })).rejects.toBeInstanceOf(McpClientError);
    await expect(callMcpTool("get_profile", {}, { signal: controller.signal })).rejects.toMatchObject({
      code: "ABORTED",
    });
  });

  it("throws PROTOCOL_ERROR on empty body", () => {
    expect(() => parseMcpTransportBody("", "application/json")).toThrow(McpClientError);
  });
});

describe("MCP formatters", () => {
  it("formats all 10 tools cleanly and handles missing fields without throwing", () => {
    const sampleProfile = formatMcpResponse(
      "get_profile",
      {
        meta: { source_url: "https://caiobarilli.github.io/pt-br/" },
        data: {
          name: "Caio Barilli",
          headline: "Engenheiro Full Stack",
          links: {
            portfolio: "https://caiobarilli.github.io/pt-br/",
            github: "https://github.com/caiobarilli",
            bad: "javascript:alert(1)",
          },
        },
      },
      "pt-br",
    );
    expect(sampleProfile.paragraphs[0]).toContain("Caio Barilli");
    expect(sampleProfile.sources.map((s) => s.url)).toEqual([
      "https://caiobarilli.github.io/pt-br/",
      "https://github.com/caiobarilli",
    ]);

    const samplePersonal = formatMcpResponse(
      "get_personal",
      {
        meta: { source_url: "https://caiobarilli.github.io/pt-br/" },
        data: {
          origin: { city: "São Paulo, Brasil", birth_year: 1988, city_relationship: "Nascido e criado em São Paulo." },
          languages: [{ code: "pt-br", name: "Português", level: "Nativo" }],
          personality: { core_values: ["Honestidade", "Empatia"] },
        },
      },
      "pt-br",
    );
    expect(samplePersonal.paragraphs[0]).toContain("1988");
    expect(samplePersonal.bullets.join(" ")).toContain("Português (Nativo)");
    expect(samplePersonal.bullets.join(" ")).toContain("Honestidade");

    const sampleInterests = formatMcpResponse(
      "get_interests",
      {
        meta: { source_url: "https://caiobarilli.github.io/en/" },
        data: {
          hobbies: { favorites: ["Skateboarding", "Chess"], dislikes: ["Gambling"] },
        },
      },
      "en",
    );
    expect(sampleInterests.bullets.join(" ")).toContain("Skateboarding");
    expect(sampleInterests.bullets.join(" ")).toContain("Gambling");

    const sampleFaq = formatMcpResponse(
      "get_faq",
      {
        meta: { source_url: "https://caiobarilli.github.io/en/" },
        data: {
          total: 1,
          faqs: [{ id: "f1", category: "capability", question: "Can he ship Laravel?", answer: "Yes, proven in production." }],
          capability_policy: { proven_production: ["PHP/Laravel"], active_study: ["Go"] },
        },
      },
      "en",
    );
    expect(sampleFaq.bullets.join(" ")).toContain("Can he ship Laravel?");
    expect(sampleFaq.bullets.join(" ")).toContain("Proven in production: PHP/Laravel");

    const sampleAchievements = formatMcpResponse(
      "get_achievements",
      {
        meta: { source_url: "https://caiobarilli.github.io/pt-br/" },
        data: {
          total_milestones: 1,
          milestones: [
            {
              id: "m1",
              kind: "open_source",
              title: "PR no Hermes",
              summary: "Contribuição aberta.",
              status: "open_pr",
              evidence_url: "https://github.com/NousResearch/hermes-agent/pull/1",
            },
            {
              id: "m2",
              kind: "bad",
              title: "XSS",
              summary: "Blocked url",
              status: "verified",
              evidence_url: "javascript:alert(1)",
            },
          ],
          turning_point: { title: "KeepCloud", summary: "Transição para SaaS e IaC." },
          non_coding_skills: [{ area: "Música", summary: "Teclado." }],
        },
      },
      "pt-br",
    );
    expect(sampleAchievements.bullets[0]).toContain("[open_pr]");
    expect(sampleAchievements.paragraphs.join(" ")).toContain("KeepCloud");
    expect(sampleAchievements.sources.map((s) => s.url)).toEqual([
      "https://github.com/NousResearch/hermes-agent/pull/1",
      "https://caiobarilli.github.io/pt-br/",
    ]);

    for (const tool of MCP_TOOL_NAMES) {
      const emptyFormatted = formatMcpResponse(tool, { meta: {}, data: {} }, "en");
      expect(emptyFormatted.tool).toBe(tool);
      expect(Array.isArray(emptyFormatted.paragraphs)).toBe(true);
      expect(Array.isArray(emptyFormatted.sources)).toBe(true);
    }
  });
});

describe("suggestion picker", () => {
  it("picks 6 unique suggestions from the 20-question bank", () => {
    const pool = getContent().askQuestions.map((q) => q.text.pt);
    const picked = pickRandomSuggestions(pool, 6);
    expect(picked).toHaveLength(6);
    expect(new Set(picked).size).toBe(6);
  });
});
