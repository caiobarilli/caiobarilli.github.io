import { ASK_LLM_ENABLED, ASK_LLM_ENDPOINT } from "./config";

// Registry de providers da V2 "Pergunte sobre mim" — pilha aprovada pelo Maintainer:
// Static MCP (padrão) + Cloudflare Workers AI (main) + Groq (reserva) + DeepSeek via
// OrcaRouter (opção adicional: indisponível até backend validado e autorização;
// garantias de dados do roteador não auditadas). Gemini API Free FORA da V2
// (bloqueio do FinOps: treino de prompts de visitantes e proibição EEA/Suíça/UK).
//
// Mecânica aqui; textos (nomes legíveis, descrições e motivos) ficam no
// site.json via AskLabels — a UI adiciona providers sem reescrever a interface.

export type AskProviderId = "static" | "cloudflare" | "groq" | "deepseek";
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
  ...(["cloudflare", "groq", "deepseek"] as const).map((id) => ({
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
