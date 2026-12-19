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
- **Source maps e correlação de versão (Etapa 2):**
  - `next.config.ts` habilita `productionBrowserSourceMaps` estritamente quando `GENERATE_SOURCEMAPS === "true"`, mantendo builds locais e pull requests sem geração de arquivos `.map`.
  - Em `push` na `main`, o workflow `.github/workflows/deploy.yml` define `GENERATE_SOURCEMAPS="true"` e `NEXT_PUBLIC_FARO_APP_VERSION` com `${{ github.sha }}`.
  - `src/lib/observability/faro.ts` lê `NEXT_PUBLIC_FARO_APP_VERSION` (omitindo quando vazio), envia `app.version` no `initializeFaro` e registra `globalThis.__faroBundleId_portfolio` apenas na origem de produção autorizada, garantindo correlação exata entre `app.bundleId` em runtime e `--bundle-id` no upload sem alterar os arquivos `.js` gerados pelo Next.js.
  - O upload dos arquivos `.map` é executado via `npx --no-install faro-cli upload` (`@grafana/faro-cli`, instalado como `devDependency` em versão exata), autenticando pela variável de ambiente `FARO_SOURCEMAP_API_KEY` (gerenciada pelo Maintainer nos secrets do repositório) e pulando de forma segura caso o secret esteja indisponível.
  - Imediatamente após o upload e antes da publicação dos artefatos de E2E e do GitHub Pages, o workflow remove todos os arquivos `*.map` de `out/` e verifica explicitamente que restam zero arquivos `.map` no diretório de saída, impedindo qualquer exposição pública de source maps.

## Consequência

Erros de runtime, Web Vitals e telemetria técnica das animações passam a ser observáveis em produção com stack traces simbolizados por commit, sem impactar o orçamento de privacidade, sem cookies, sem publicar arquivos `.map` no GitHub Pages e sem alterar o comportamento offline/local da Layer 0.

## Commit

O commit que adiciona este arquivo (`git log -- .ai/adr/0009-observabilidade-grafana-faro.md`).
