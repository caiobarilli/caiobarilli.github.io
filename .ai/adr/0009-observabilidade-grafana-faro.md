# Observabilidade com Grafana Faro

## Contexto

O portfólio estático possui diagnósticos locais em memória na Layer 0 (`src/lib/observability/telemetry.ts`) para eventos de animação e erros de canvas/runtime, mas não há visibilidade agregada de erros em produção, Web Vitals ou falhas de carregamento no GitHub Pages.

## Decisão

Adotar o Grafana Cloud Free (região `sa-east-1`) com `@grafana/faro-web-sdk` como **Layer 1** (`src/lib/observability/faro.ts`), mantendo a **Layer 0** (`telemetry.ts`) estritamente local em memória e livre de APIs de rede.

Controles e limites adotados:

- **Guarda de origem estrita:** a inicialização ocorre exclusivamente quando `window.location.origin === "https://caiobarilli.github.io"`. Em desenvolvimento, preview local, SSR ou testes E2E, `initFaro()` retorna `null` sem efetuar chamadas de rede nem emitir erros no console.
- **Privacidade e ausência de PII:** sem cookies, com `sessionTracking: { enabled: true, persistent: false }` (sessão volátil em memória), sem chamadas a `setUser`, sem `@grafana/faro-web-tracing`, sem session replay e sem armazenamento de IP ou geolocalização.
- **Sanitização na saída (`beforeSend`):** remove query strings e fragmentos (`#hash`) de URLs em metadados de eventos, logs, exceções e medições, e descarta atributos de usuário caso existam.
- **Instrumentação mínima:** captura erros globais, Web Vitals e apenas níveis `warn` e `error` do console, além dos eventos e erros da Layer 0 encaminhados via `TelemetrySink` quando o Faro estiver ativo.
- **Resiliência:** inicialização envolvida em `try/catch` silencioso para nunca quebrar a renderização ou gerar `pageerror`.
- **Source maps e segredos:** o upload automatizado de source maps e a gestão de segredos de build ficam intencionalmente adiados para etapa posterior.

## Consequência

Erros de runtime, Web Vitals e telemetria técnica das animações passam a ser observáveis em produção sem impactar o orçamento de privacidade, sem cookies e sem alterar o comportamento offline/local da Layer 0.

## Commit

O commit que adiciona este arquivo (`git log -- .ai/adr/0009-observabilidade-grafana-faro.md`).
