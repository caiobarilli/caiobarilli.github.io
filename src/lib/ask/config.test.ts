import { afterEach, describe, expect, it, vi } from "vitest";
import { askLlm, AskLlmError } from "./client";
import { resolveAskConfig } from "./config";

const PROD_ENDPOINT = "https://mcp.caiobarilli.workers.dev/ask";
const LOCAL_ENDPOINT = "http://127.0.0.1:8787/ask";

describe("ask local dev config & provider availability", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("defaults LLM to false and keeps production endpoint locked outside development", () => {
    expect(
      resolveAskConfig({
        nodeEnv: "production",
        llmEndpoint: LOCAL_ENDPOINT,
      }),
    ).toEqual({
      llmEnabled: false,
      llmEndpoint: PROD_ENDPOINT,
    });

    expect(
      resolveAskConfig({
        nodeEnv: "production",
        llmEnabled: "true",
        llmEndpoint: LOCAL_ENDPOINT,
      }),
    ).toEqual({
      llmEnabled: true,
      llmEndpoint: PROD_ENDPOINT,
    });

    expect(
      resolveAskConfig({
        nodeEnv: "test",
        llmEnabled: "false",
        llmEndpoint: LOCAL_ENDPOINT,
      }),
    ).toEqual({
      llmEnabled: false,
      llmEndpoint: PROD_ENDPOINT,
    });
  });

  it("enables local endpoint override only in development when explicitly set", () => {
    expect(resolveAskConfig({ nodeEnv: "development" })).toEqual({
      llmEnabled: false,
      llmEndpoint: PROD_ENDPOINT,
    });

    expect(
      resolveAskConfig({
        nodeEnv: "development",
        llmEnabled: "true",
        llmEndpoint: LOCAL_ENDPOINT,
      }),
    ).toEqual({
      llmEnabled: true,
      llmEndpoint: LOCAL_ENDPOINT,
    });
  });

  it("exposes all four providers as available in development with local env vars", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("NEXT_PUBLIC_ASK_LLM_ENABLED", "true");
    vi.stubEnv("NEXT_PUBLIC_ASK_LLM_ENDPOINT", LOCAL_ENDPOINT);
    vi.resetModules();

    const { ASK_LLM_ENABLED, ASK_LLM_ENDPOINT } = await import("./config");
    const { ASK_PROVIDERS } = await import("./providers");

    expect(ASK_LLM_ENABLED).toBe(true);
    expect(ASK_LLM_ENDPOINT).toBe(LOCAL_ENDPOINT);
    expect(ASK_PROVIDERS.map((p) => p.id)).toEqual(["static", "cloudflare", "groq", "deepseek"]);
    expect(ASK_PROVIDERS.every((p) => p.available && p.unavailableReason === null)).toBe(true);
  });

  it("keeps AI providers unavailable in production when flag is off or unset", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_ASK_LLM_ENABLED", "false");
    vi.stubEnv("NEXT_PUBLIC_ASK_LLM_ENDPOINT", LOCAL_ENDPOINT);
    vi.resetModules();

    const { ASK_LLM_ENABLED, ASK_LLM_ENDPOINT } = await import("./config");
    const { ASK_PROVIDERS } = await import("./providers");

    expect(ASK_LLM_ENABLED).toBe(false);
    expect(ASK_LLM_ENDPOINT).toBe(PROD_ENDPOINT);
    expect(ASK_PROVIDERS.find((p) => p.id === "static")?.available).toBe(true);
    for (const id of ["cloudflare", "groq", "deepseek"] as const) {
      const provider = ASK_PROVIDERS.find((p) => p.id === id);
      expect(provider?.available).toBe(false);
      expect(provider?.unavailableReason).toBe("backend-not-live");
    }
  });

  it("enables all four providers in production when NEXT_PUBLIC_ASK_LLM_ENABLED=true while keeping production endpoint fixed", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_ASK_LLM_ENABLED", "true");
    vi.stubEnv("NEXT_PUBLIC_ASK_LLM_ENDPOINT", LOCAL_ENDPOINT);
    vi.resetModules();

    const { ASK_LLM_ENABLED, ASK_LLM_ENDPOINT } = await import("./config");
    const { ASK_PROVIDERS } = await import("./providers");

    expect(ASK_LLM_ENABLED).toBe(true);
    expect(ASK_LLM_ENDPOINT).toBe(PROD_ENDPOINT);
    expect(ASK_PROVIDERS.map((p) => p.id)).toEqual(["static", "cloudflare", "groq", "deepseek"]);
    expect(ASK_PROVIDERS.every((p) => p.available && p.unavailableReason === null)).toBe(true);
  });

  it("sends contract payload to local endpoint and handles sources, fallback, and errors (mocked)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          answer: "Resposta sintetizada localmente.",
          provider: "deepseek",
          sources: [{ tool: "get_project", ref: "https://caiobarilli.github.io/pt-br/projects/keeptask/" }],
          meta: { locale: "pt-br", model: "deepseek-test" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await askLlm({
      endpoint: LOCAL_ENDPOINT,
      question: "Me fale sobre o Keeptask",
      locale: "pt-br",
      provider: "deepseek",
      tool: "get_project",
      args: { slug: "keeptask" },
    });

    expect(fetchMock).toHaveBeenCalledWith(
      LOCAL_ENDPOINT,
      expect.objectContaining({
        method: "POST",
        headers: { "content-type": "application/json" },
      }),
    );
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]!.body))).toEqual({
      question: "Me fale sobre o Keeptask",
      locale: "pt-br",
      provider: "deepseek",
      tool: "get_project",
      args: { slug: "keeptask" },
    });
    expect(result).toEqual({
      provider: "deepseek",
      text: "Resposta sintetizada localmente.",
      sources: [{ label: "get_project", url: "https://caiobarilli.github.io/pt-br/projects/keeptask/" }],
      fallback: undefined,
    });

    // Backend communicated fallback -> static
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            answer: "Resposta static.",
            provider: "static",
            sources: [{ tool: "get_profile", ref: "https://caiobarilli.github.io/pt-br/" }],
            fallback: { from: "cloudflare", reason: "unavailable" },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    const fallbackResult = await askLlm({
      endpoint: LOCAL_ENDPOINT,
      question: "Quem é o Caio?",
      locale: "pt-br",
      provider: "cloudflare",
    });
    expect(fallbackResult.provider).toBe("static");
    expect(fallbackResult.fallback).toEqual({ from: "cloudflare", reason: "unavailable" });
    expect(fallbackResult.sources).toEqual([{ label: "get_profile", url: "https://caiobarilli.github.io/pt-br/" }]);

    // Error handling (503)
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "provider_unavailable" }), { status: 503 })));
    const err = await askLlm({ endpoint: LOCAL_ENDPOINT, question: "q", locale: "en", provider: "groq" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AskLlmError);
    expect((err as AskLlmError).reason).toBe("unavailable");
  });
});
