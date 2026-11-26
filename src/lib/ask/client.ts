import { ASK_LLM_TIMEOUT_MS } from "./config";
import type { AskProviderId } from "./providers";

// Client do modo IA da V2. O endpoint vive no backend (Worker) e carrega as
// credenciais — o front nunca vê chaves. O contrato segue a consolidação da
// arquitetura: o front envia a pergunta (e a rota determinística, quando o
// router local a suporta) e o backend recupera os dados das ferramentas MCP
// antes de sintetizar com o LLM.

export type AskFallbackReason = "quota" | "timeout" | "network" | "unavailable";
export type AskAbortReason = AskFallbackReason | "aborted";

export type AskLlmSource = { label: string; url: string };

export type AskLlmResult = {
  provider: AskProviderId;
  text: string;
  sources: AskLlmSource[];
  // Presente quando o BACKEND caiu para o Static MCP: a troca nunca é silenciosa.
  fallback?: { from: AskProviderId; reason: AskFallbackReason };
};

export class AskLlmError extends Error {
  readonly reason: AskAbortReason;

  constructor(reason: AskAbortReason, message?: string) {
    super(message ?? reason);
    this.name = "AskLlmError";
    this.reason = reason;
  }
}

export type AskLlmParams = {
  endpoint: string;
  question: string;
  locale: string;
  provider: AskProviderId;
  // Rota determinística (router local da V1), quando a pergunta a suporta:
  // o backend recupera esses dados antes da síntese — sem depender de tool calling.
  tool?: string;
  args?: Record<string, unknown>;
  signal?: AbortSignal;
};

function withTimeout(external: AbortSignal | undefined, timeoutMs: number): { signal: AbortSignal; cancel: () => void; timedOut: () => boolean } {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener("abort", onExternalAbort, { once: true });
  }
  return {
    signal: controller.signal,
    cancel: () => {
      clearTimeout(timer);
      external?.removeEventListener("abort", onExternalAbort);
    },
    timedOut: () => timedOut,
  };
}

export async function askLlm(params: AskLlmParams): Promise<AskLlmResult> {
  const { endpoint, question, locale, provider, tool, args, signal } = params;
  const { signal: timedSignal, cancel, timedOut } = withTimeout(signal, ASK_LLM_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ question, locale, provider, tool: tool ?? null, args: args ?? null }),
      signal: timedSignal,
    });
  } catch (error) {
    cancel();
    if (signal?.aborted) throw new AskLlmError("aborted", "aborted by user");
    if (timedOut()) throw new AskLlmError("timeout", "provider did not answer in time");
    throw new AskLlmError("network", error instanceof Error ? error.message : "network failure");
  }
  cancel();

  if (response.status === 429) throw new AskLlmError("quota", "provider quota exceeded");
  if (response.status === 504) throw new AskLlmError("timeout", "upstream timeout");
  if (!response.ok) throw new AskLlmError("unavailable", `endpoint responded ${response.status}`);

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new AskLlmError("unavailable", "endpoint returned invalid JSON");
  }

  const body = payload as {
    answer?: unknown;
    provider?: unknown;
    sources?: unknown;
    fallback?: { from?: unknown; reason?: unknown };
  };
  if (typeof body.answer !== "string" || body.answer.trim() === "") {
    throw new AskLlmError("unavailable", "endpoint response without answer");
  }

  const sources = Array.isArray(body.sources)
    ? body.sources.flatMap((item) => {
        // Contrato do POST /ask: { tool, ref } (ref = caminho ou URL do site).
        // { label, url } também é aceito — a UI consome o par normalizado.
        const src = item as { label?: unknown; url?: unknown; tool?: unknown; ref?: unknown };
        if (typeof src.label === "string" && typeof src.url === "string") {
          return [{ label: src.label, url: src.url }];
        }
        if (typeof src.tool === "string" && typeof src.ref === "string") {
          const url = /^https?:\/\//.test(src.ref) ? src.ref : `https://caiobarilli.github.io${src.ref}`;
          return [{ label: src.tool, url }];
        }
        return [];
      })
    : [];

  const fallback =
    body.fallback && typeof body.fallback.from === "string" && typeof body.fallback.reason === "string"
      ? { from: body.fallback.from as AskProviderId, reason: body.fallback.reason as AskFallbackReason }
      : undefined;

  return {
    provider: typeof body.provider === "string" ? (body.provider as AskProviderId) : provider,
    text: body.answer,
    sources,
    fallback,
  };
}
