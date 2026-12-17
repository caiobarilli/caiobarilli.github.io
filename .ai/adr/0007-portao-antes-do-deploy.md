# Portão antes do deploy

## Contexto

O push na `main` publica direto. Erro passa para o site sem ninguém ver.

## Decisão

O workflow (`.github/workflows/deploy.yml`) executa em DAG antes de publicar no GitHub Pages:

- **`quality`** (paralelo): instala `poppler-utils` (habilitando os testes ATS de `pdftotext`), executa ESLint, TypeScript strict typecheck e testes unitários (Vitest).
- **`security`** (paralelo): executa Trivy (`vuln,secret,misconfig`, `HIGH,CRITICAL`, `exit-code: 1`) sobre o repositório limpo.
- **`build`** (paralelo, com cache `.next/cache`): executa um único `npm run build` (`output: "export"`), compartilha `out/` para o E2E e prepara o artefato do Pages a partir do mesmo `out/` (em `main`).
- **`e2e`** (após `build`, matriz paralela `desktop` e `mobile` com cache de Chromium): valida o exato artefato `out/` construído no `build` com Playwright e `axe`, publicando traces e relatório HTML em caso de falha.
- **`deploy`** (somente `main`, `needs: [quality, security, build, e2e]`): publica no GitHub Pages apenas com todos os portões verdes.

Todas as Actions são fixadas por SHA completo de 40 caracteres, com permissões mínimas (`contents: read` global; `pages: write` e `id-token: write` restritos ao job `deploy`), `concurrency` e `timeout-minutes`.

## Consequência

Deploy só ocorre com todos os portões verdes e publica exatamente o artefato estático validado pelo Playwright. Um teste ou scan reprovado segura a publicação.

## Commit

`6099481`, `3444ee3`
