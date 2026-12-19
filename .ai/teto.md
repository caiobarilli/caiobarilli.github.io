# Teto

Portfólio estático no GitHub Pages.

- Só HTML, CSS, JS e imagens gerados no build (`output: "export"`). Sem servidor, sem API, sem banco.
- Sem formulário, sem cookie, sem analytics de marketing. Contato é por link (e-mail, LinkedIn, GitHub).
- Telemetria técnica anônima autorizada expressamente pelo Maintainer via Grafana Cloud Free e `@grafana/faro-web-sdk`: ativa somente em produção (`https://caiobarilli.github.io`), sem cookies, sem PII, sem session replay e sem armazenamento de IP ou geolocalização.
- Cache e cabeçalhos HTTP são os do Pages; não dá para configurar.

Fora do teto até o Maintainer mandar:

- coletar dado pessoal de visitante (PII, cookies, replay de sessão ou geolocalização)
- outro serviço externo chamado do navegador além do coletor técnico autorizado
- domínio próprio
