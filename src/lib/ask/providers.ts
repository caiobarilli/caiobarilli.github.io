import { ASK_LLM_ENABLED, ASK_LLM_ENDPOINT } from "./config";

// Registry de providers da V2 "Pergunte sobre mim" — decisão oficial do Maintainer:
// Static MCP (padrão) + Cloudflare Workers AI (Main LLM) + Groq (reserva).
// Gemini API Free está FORA da V2 (bloqueio do FinOps: uso de prompts de visitantes
// para treino e proibição de servir free na EEA/Suíça/UK).
//
// Mecânica aqui; textos (nomes legíveis, descrições e motivos) ficam no
// site.json via AskLabels — a UI adiciona providers sem reescrever a interface.

export type AskProviderId = "static" | "cloudflare" | "groq";
export type AskProviderKind = "static" | "llm";

export type AskProvider = {
  id: AskProviderId;
  kind: AskProviderKind;
  // Static MCP: sempre disponível (âncora determinística, sem cota).
  // Providers LLM: dependem da feature flag e, em runtime, da saúde do backend.
  available: boolean;
  // Motivo estático de indisponibilidade (build-time). Falhas de runtime
  // (cota/timeout/rede) são tratadas pelo client e comunicadas na resposta.
  unavailableReason: "backend-not-live" | null;
};

// O LLM só fica selecionável com a flag ON e o endpoint do POST /ask no ar
// (implantação do Pizza Steve). Enquanto isso: visível, honesto e indisponível.
const llmLive = ASK_LLM_ENABLED && ASK_LLM_ENDPOINT !== "";

export const ASK_PROVIDERS: AskProvider[] = [
  {
    id: "static",
    kind: "static",
    available: true,
    unavailableReason: null,
  },
  ...(["cloudflare", "groq"] as const).map((id) => ({
    id,
    kind: "llm" as const,
    available: llmLive,
    unavailableReason: llmLive ? null : ("backend-not-live" as const),
  })),
];

export const ASK_DEFAULT_PROVIDER: AskProviderId = "static";

export function getAskProvider(id: string | null | undefined): AskProvider | null {
  if (!id) return null;
  return ASK_PROVIDERS.find((provider) => provider.id === id) ?? null;
}
