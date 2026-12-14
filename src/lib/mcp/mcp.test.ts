import { describe, expect, it } from "vitest";
import { getContent } from "@/content";
import { pickRandomSuggestions } from "@/components/AskSection";
import { callMcpTool, parseMcpTransportBody } from "./client";
import { formatMcpResponse } from "./formatters";
import { routeQuestion } from "./router";
import { MCP_TOOL_NAMES, McpClientError } from "./types";

describe("MCP deterministic router", () => {
  it("routes all 17 approved suggested questions in both PT-BR and EN with parity", () => {
    const { askQuestions } = getContent();
    expect(askQuestions).toHaveLength(17);

    const usedTools = new Set<string>();
    for (const q of askQuestions) {
      expect(q.text.pt, `PT question must not mention Caio: ${q.text.pt}`).not.toMatch(/\bcaio\b/i);
      expect(q.text.en, `EN question must not mention Caio: ${q.text.en}`).not.toMatch(/\bcaio\b/i);

      const pt = routeQuestion(q.text.pt, "pt-br");
      const en = routeQuestion(q.text.en, "en");

      expect(pt.supported, `PT question failed to route: ${q.text.pt}`).toBe(true);
      expect(en.supported, `EN question failed to route: ${q.text.en}`).toBe(true);

      if (pt.supported && en.supported) {
        expect(MCP_TOOL_NAMES).toContain(pt.tool);
        expect(MCP_TOOL_NAMES).toContain(en.tool);
        expect(pt.tool, `PT/EN tool mismatch for ${q.id}`).toBe(en.tool);
        expect(pt.args.lang).toBe("pt-br");
        expect(en.args.lang).toBe("en");
        const ptRest = Object.fromEntries(Object.entries(pt.args).filter(([key]) => key !== "lang"));
        const enRest = Object.fromEntries(Object.entries(en.args).filter(([key]) => key !== "lang"));
        expect(ptRest, `PT/EN args mismatch for ${q.id}`).toEqual(enRest);
        usedTools.add(pt.tool);
      }
    }

    expect(usedTools.size).toBeGreaterThanOrEqual(7);
  });

  it("exposes all 10 synchronized MCP tools without get_interests", () => {
    expect(MCP_TOOL_NAMES).toHaveLength(10);
    expect(MCP_TOOL_NAMES).toContain("get_garden_topic");
    expect(MCP_TOOL_NAMES as readonly string[]).not.toContain("get_interests");

    const cases: Array<{ q: string; locale: "pt-br" | "en"; tool: string; expectedArgs: Record<string, unknown> }> = [
      { q: "Quais são os projetos?", locale: "pt-br", tool: "list_projects", expectedArgs: { lang: "pt-br" } },
      { q: "What are the projects?", locale: "en", tool: "list_projects", expectedArgs: { lang: "en" } },
      { q: "Como construiu sua trajetória na tecnologia?", locale: "pt-br", tool: "get_profile", expectedArgs: { lang: "pt-br", include_story: true } },
      { q: "How did he build his career in technology?", locale: "en", tool: "get_profile", expectedArgs: { lang: "en", include_story: true } },
      { q: "Como utiliza agentes de IA?", locale: "pt-br", tool: "get_faq", expectedArgs: { lang: "pt-br", tag: "agentic-ai", include_policy: false } },
      { q: "How does he use AI agents?", locale: "en", tool: "get_faq", expectedArgs: { lang: "en", tag: "agentic-ai", include_policy: false } },
      { q: "Quais ferramentas e práticas de DevOps utiliza?", locale: "pt-br", tool: "get_stack", expectedArgs: { lang: "pt-br", domain: "devops-iac" } },
      { q: "Which DevOps tools and practices does he use?", locale: "en", tool: "get_stack", expectedArgs: { lang: "en", domain: "devops-iac" } },
      { q: "Qual é a experiência com infraestrutura e cloud?", locale: "pt-br", tool: "get_garden_topic", expectedArgs: { lang: "pt-br", id: "tomate" } },
      { q: "What is his experience with infrastructure and cloud?", locale: "en", tool: "get_garden_topic", expectedArgs: { lang: "en", id: "tomate" } },
      { q: "Quais artigos publicou no Medium?", locale: "pt-br", tool: "get_articles", expectedArgs: { lang: "pt-br", limit: 10, offset: 0 } },
      { q: "Which articles has he published on Medium?", locale: "en", tool: "get_articles", expectedArgs: { lang: "en", limit: 10, offset: 0 } },
      { q: "Como garante a qualidade do software?", locale: "pt-br", tool: "get_garden_topic", expectedArgs: { lang: "pt-br", id: "salvia" } },
      { q: "How does he ensure software quality?", locale: "en", tool: "get_garden_topic", expectedArgs: { lang: "en", id: "salvia" } },
      { q: "O que é o PHParrot?", locale: "pt-br", tool: "get_project", expectedArgs: { slug: "phparrot", lang: "pt-br" } },
      { q: "What is PHParrot?", locale: "en", tool: "get_project", expectedArgs: { slug: "phparrot", lang: "en" } },
      { q: "De quais projetos open source ele participa?", locale: "pt-br", tool: "get_faq", expectedArgs: { lang: "pt-br", tag: "open-source", include_policy: false } },
      { q: "Which open-source projects does he participate in?", locale: "en", tool: "get_faq", expectedArgs: { lang: "en", tag: "open-source", include_policy: false } },
      { q: "O que é o PHPorto?", locale: "pt-br", tool: "get_project", expectedArgs: { slug: "phporto", lang: "pt-br" } },
      { q: "What is PHPorto?", locale: "en", tool: "get_project", expectedArgs: { slug: "phporto", lang: "en" } },
      { q: "Qual é a stack tecnológica?", locale: "pt-br", tool: "get_stack", expectedArgs: { lang: "pt-br" } },
      { q: "What is the technology stack?", locale: "en", tool: "get_stack", expectedArgs: { lang: "en" } },
      { q: "Qual é a experiência com e-commerce?", locale: "pt-br", tool: "get_faq", expectedArgs: { lang: "pt-br", tag: "ecommerce", include_policy: false } },
      { q: "What is his experience with e-commerce?", locale: "en", tool: "get_faq", expectedArgs: { lang: "en", tag: "ecommerce", include_policy: false } },
      { q: "Qual é a formação acadêmica?", locale: "pt-br", tool: "get_experience", expectedArgs: { lang: "pt-br", section: "education" } },
      { q: "What is his educational background?", locale: "en", tool: "get_experience", expectedArgs: { lang: "en", section: "education" } },
      { q: "Quais linguagens e frameworks domina?", locale: "pt-br", tool: "get_stack", expectedArgs: { lang: "pt-br" } },
      { q: "Which languages and frameworks does he master?", locale: "en", tool: "get_stack", expectedArgs: { lang: "en" } },
      { q: "De quais projetos já participou?", locale: "pt-br", tool: "get_faq", expectedArgs: { lang: "pt-br", tag: "project-participation", include_policy: false } },
      { q: "What projects has he been involved in?", locale: "en", tool: "get_faq", expectedArgs: { lang: "en", tag: "project-participation", include_policy: false } },
      { q: "Como entrar em contato?", locale: "pt-br", tool: "get_profile", expectedArgs: { lang: "pt-br" } },
      { q: "How can I contact him?", locale: "en", tool: "get_profile", expectedArgs: { lang: "en" } },
      { q: "O que é o LaRust Piano?", locale: "pt-br", tool: "get_faq", expectedArgs: { lang: "pt-br", tag: "larust-piano", include_policy: false } },
      { q: "What is LaRust Piano?", locale: "en", tool: "get_faq", expectedArgs: { lang: "en", tag: "larust-piano", include_policy: false } },
      { q: "Quais eventos como WordCamp e PHP Day o Caio participou?", locale: "pt-br", tool: "get_achievements", expectedArgs: { lang: "pt-br" } },
    ];

    for (const c of cases) {
      expect(routeQuestion(c.q, c.locale), `Failed to route: ${c.q}`).toEqual({
        supported: true,
        tool: c.tool,
        args: c.expectedArgs,
      });
    }
  });

  it("rejects out-of-scope and unauthorized personal questions", () => {
    const unsupported = [
      "Qual a receita de bolo de cenoura?",
      "What is the weather in Tokyo tomorrow?",
      "Quanto é 2 + 2?",
      "Me conte uma piada",
      "What is his salary expectation?",
      "Quais são os hobbies do Caio?",
      "What food and drinks does Caio like?",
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
          story: ["Parágrafo 1.", "Parágrafo 2."],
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
    expect(sampleProfile.paragraphs).toContain("Parágrafo 2.");
    expect(sampleProfile.sources.map((s) => s.url)).toEqual([
      "https://caiobarilli.github.io/pt-br/",
      "https://github.com/caiobarilli",
    ]);

    const sampleArticles = formatMcpResponse(
      "get_articles",
      {
        meta: { source_url: "https://caiobarilli.github.io/pt-br/" },
        data: {
          total: 1,
          total_available: 17,
          articles: [
            {
              title: "Duas máquinas, um fluxo",
              summary: "Resumo que não deve aparecer.",
              url: "https://medium.com/@caiobarilli/duas-maquinas",
            },
          ],
        },
      },
      "pt-br",
    );
    expect(sampleArticles.bullets[0]).toBe("Duas máquinas, um fluxo — https://medium.com/@caiobarilli/duas-maquinas");
    expect(sampleArticles.bullets[0]).not.toContain("Resumo que não deve aparecer");

    const sampleGarden = formatMcpResponse(
      "get_garden_topic",
      {
        meta: { source_url: "https://caiobarilli.github.io/pt-br/" },
        data: {
          mode: "topic",
          plant_name: "Sálvia",
          competency: "Qualidade de Software & Testes",
          paragraphs: ["Qualidade de Software é uma disciplina."],
        },
      },
      "pt-br",
    );
    expect(sampleGarden.paragraphs[0]).toBe("Sálvia — Qualidade de Software & Testes");
    expect(sampleGarden.paragraphs[1]).toBe("Qualidade de Software é uma disciplina.");

    const sampleStack = formatMcpResponse(
      "get_stack",
      {
        meta: { source_url: "https://caiobarilli.github.io/en/" },
        data: {
          items: [
            { name: "TypeScript", domain: "frontend-legacy", focus: "primary" },
            { name: "Docker", domain: "devops-iac", focus: "primary" },
          ],
        },
      },
      "en",
    );
    expect(sampleStack.bullets.join(" ")).toContain("Frontend · JavaScript & TypeScript");
    expect(sampleStack.bullets.join(" ")).toContain("DevOps, Cloud & IaC");

    for (const tool of MCP_TOOL_NAMES) {
      const emptyFormatted = formatMcpResponse(tool, { meta: {}, data: {} }, "en");
      expect(emptyFormatted.tool).toBe(tool);
      expect(Array.isArray(emptyFormatted.paragraphs)).toBe(true);
      expect(Array.isArray(emptyFormatted.sources)).toBe(true);
    }
  });
});

describe("suggestion picker", () => {
  it("picks 6 unique suggestions from the 17-question bank", () => {
    const pool = getContent().askQuestions.map((q) => q.text.pt);
    expect(pool).toHaveLength(17);
    const picked = pickRandomSuggestions(pool, 6);
    expect(picked).toHaveLength(6);
    expect(new Set(picked).size).toBe(6);
  });
});
