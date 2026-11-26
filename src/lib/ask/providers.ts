import { ASK_LLM_ENABLED } from "./config";

// Registry de providers da V2 "Pergunte sobre mim".
// Mecânica aqui; textos (nomes legíveis, descrições e motivos) ficam no
// site.json via AskLabels — a UI adiciona providers sem reescrever a interface.

export type AskProviderId = "static" | "cloudflare" | "groq" | "gemini";
export type AskProviderKind = "static" | "llm";

export type AskProvider = {
  id: AskProviderId;
  kind: AskProviderKind;
  // Static MCP: sempre disponível (âncora determinística, sem cota).
  // Providers LLM: dependentes da feature flag e, em runtime, da saúde do backend.
  available: boolean;
  // Motivo estático de indisponibilidade (build-time). Falhas de runtime
  // (cota/timeout/rede) são tratadas pelo client e comunicadas na resposta.
  unavailableReason: "integration-pending" | null;
};

export const ASK_PROVIDERS: AskProvider[] = [
  {
    id: "static",
    kind: "static",
    available: true,
    unavailableReason: null,
  },
  ...(["cloudflare", "groq", "gemini"] as const).map((id) => ({
    id,
    kind: "llm" as const,
    available: ASK_LLM_ENABLED,
    unavailableReason: ASK_LLM_ENABLED ? null : ("integration-pending" as const),
  })),
];

export const ASK_DEFAULT_PROVIDER: AskProviderId = "static";

export function getAskProvider(id: string | null | undefined): AskProvider | null {
  if (!id) return null;
  return ASK_PROVIDERS.find((provider) => provider.id === id) ?? null;
}
