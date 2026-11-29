// Feature flag do modo IA da V2 ("Pergunte sobre mim").
//
// OFF até que: (a) o endpoint LLM do backend (Worker com credenciais) exista,
// (b) o FinOps valide o provider free com hard cap garantido de custo zero e
// (c) o Maintainer autorize a ativação.
//
// O Static MCP (roteamento determinístico da V1) NÃO depende desta flag:
// é o padrão e permanece sempre disponível.

const DEFAULT_ASK_LLM_ENDPOINT = "https://mcp.caiobarilli.workers.dev/ask";

export function resolveAskConfig(env: {
  nodeEnv?: string;
  llmEnabled?: string;
  llmEndpoint?: string;
}): { llmEnabled: boolean; llmEndpoint: string } {
  const llmEnabled = env.llmEnabled === "true" || env.llmEnabled === "1";
  if (env.nodeEnv !== "development") {
    return { llmEnabled, llmEndpoint: DEFAULT_ASK_LLM_ENDPOINT };
  }
  const customEndpoint = env.llmEndpoint?.trim();
  return {
    llmEnabled,
    llmEndpoint: customEndpoint ? customEndpoint : DEFAULT_ASK_LLM_ENDPOINT,
  };
}

const askConfig =
  process.env.NODE_ENV === "development"
    ? resolveAskConfig({
        nodeEnv: process.env.NODE_ENV,
        llmEnabled: process.env.NEXT_PUBLIC_ASK_LLM_ENABLED,
        llmEndpoint: process.env.NEXT_PUBLIC_ASK_LLM_ENDPOINT,
      })
    : resolveAskConfig({
        nodeEnv: "production",
        llmEnabled: process.env.NEXT_PUBLIC_ASK_LLM_ENABLED,
      });

export const ASK_LLM_ENABLED: boolean = askConfig.llmEnabled;

// Endpoint das respostas LLM no backend (POST /ask no Worker do Pizza Steve,
// contrato fechado na coordenação). As credenciais moram só no backend —
// nenhuma chave passa pelo front.
export const ASK_LLM_ENDPOINT: string = askConfig.llmEndpoint;

export const ASK_LLM_TIMEOUT_MS = 30_000;

export const ASK_MAX_QUESTION_CHARS = 500;

// Chave de persistência da escolha explícita do visitante (parecer do Design).
export const ASK_PROVIDER_STORAGE_KEY = "ask-provider";
