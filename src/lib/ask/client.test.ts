import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AskLlmError, askLlm } from "./client";

// Mocks locais de rede: NÃO representam chamadas reais aos serviços externos —
// a integração com providers reais fica não validada externamente até haver
// backend e chaves configuradas pelo Maintainer.

const ENDPOINT = "https://mcp.example.test/ask";

function jsonOk(body: unknown): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

describe("askLlm client (V2 modo IA)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("POSTs question, locale, provider and the deterministic route when the router supports it", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonOk({ answer: "Resposta.", provider: "groq", sources: [] }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await askLlm({
      endpoint: ENDPOINT,
      question: "O que é o Keeptask?",
      locale: "pt-br",
      provider: "groq",
      tool: "get_project",
      args: { slug: "keeptask" },
    });

    expect(fetchMock).toHaveBeenCalledWith(
      ENDPOINT,
      expect.objectContaining({
        method: "POST",
        headers: { "content-type": "application/json" },
      }),
    );
    const body = JSON.parse(String(fetchMock.mock.calls[0]![1]!.body)) as Record<string, unknown>;
    expect(body).toMatchObject({ question: "O que é o Keeptask?", locale: "pt-br", provider: "groq", tool: "get_project", args: { slug: "keeptask" } });
    expect(result.text).toBe("Resposta.");
    expect(result.provider).toBe("groq");
    expect(result.fallback).toBeUndefined();
  });

  it("maps a backend fallback to the announced fallback info (never silent)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonOk({ answer: "Resposta via static.", provider: "static", sources: [], fallback: { from: "groq", reason: "quota" } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await askLlm({ endpoint: ENDPOINT, question: "q", locale: "pt-br", provider: "groq" });

    expect(result.fallback).toEqual({ from: "groq", reason: "quota" });
    expect(result.provider).toBe("static");
  });

  it("throws reason=quota on 429", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 429 })));
    const error = await askLlm({ endpoint: ENDPOINT, question: "q", locale: "pt-br", provider: "groq" }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AskLlmError);
    expect((error as AskLlmError).reason).toBe("quota");
  });

  it("throws reason=unavailable on 5xx and on malformed payloads", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 503 })));
    const unavailable = await askLlm({ endpoint: ENDPOINT, question: "q", locale: "pt-br", provider: "groq" }).catch((e: unknown) => e);
    expect((unavailable as AskLlmError).reason).toBe("unavailable");

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonOk({ nope: true })));
    const malformed = await askLlm({ endpoint: ENDPOINT, question: "q", locale: "pt-br", provider: "groq" }).catch((e: unknown) => e);
    expect((malformed as AskLlmError).reason).toBe("unavailable");
  });

  it("throws reason=timeout on 504 and normalizes {tool, ref} sources from the POST /ask contract", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 504 })));
    const timeout = await askLlm({ endpoint: ENDPOINT, question: "q", locale: "pt-br", provider: "cloudflare" }).catch((e: unknown) => e);
    expect((timeout as AskLlmError).reason).toBe("timeout");

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(jsonOk({
        answer: "Resposta.",
        provider: "cloudflare",
        sources: [{ tool: "get_project", ref: "/pt-br/projects/keeptask/" }],
      })),
    );
    const result = await askLlm({ endpoint: ENDPOINT, question: "q", locale: "pt-br", provider: "cloudflare" });
    expect(result.sources).toEqual([{ label: "get_project", url: "https://caiobarilli.github.io/pt-br/projects/keeptask/" }]);
  });

  it("throws reason=network on fetch failure and reason=timeout on abort without user signal", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("down")));
    const network = await askLlm({ endpoint: ENDPOINT, question: "q", locale: "pt-br", provider: "groq" }).catch((e: unknown) => e);
    expect((network as AskLlmError).reason).toBe("network");

    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((_url: string, init?: { signal?: AbortSignal }) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      })),
    );
    const pending = askLlm({ endpoint: ENDPOINT, question: "q", locale: "pt-br", provider: "groq" }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(30_000);
    const timeout = await pending;
    expect((timeout as AskLlmError).reason).toBe("timeout");
  });

  it("reports reason=aborted when the user cancels (no fallback executed)", async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((_url: string, init?: { signal?: AbortSignal }) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      })),
    );
    const pending = askLlm({ endpoint: ENDPOINT, question: "q", locale: "pt-br", provider: "groq", signal: controller.signal }).catch((e: unknown) => e);
    controller.abort();
    const aborted = await pending;
    expect((aborted as AskLlmError).reason).toBe("aborted");
  });
});
