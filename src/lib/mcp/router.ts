import type { Locale } from "@/content/types";
import type { McpProjectSlug, McpRouteResult } from "./types";

function normalizeQuery(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const PROJECT_SLUG_PATTERNS: { slug: McpProjectSlug; pattern: RegExp }[] = [
  { slug: "keeptask", pattern: /\bkeeptask\b/ },
  { slug: "info4all", pattern: /\b(info4all|datalake|data lake\w*|lakehouse|medallion|dbt|trino|minio|prefect|engenharia de dados|data engineering)\b/ },
  { slug: "phporto", pattern: /\b(phporto|hyper-?v)\b/ },
  { slug: "phparrot", pattern: /\b(phparrot|ollama|ia local|local ai)\b/ },
  { slug: "uvalab", pattern: /\b(uvalab|sage theme)\b/ },
  { slug: "aws-terraform", pattern: /\b(aws-terraform|terraform\b.*\baws|aws\b.*\bterraform)\b/ },
  { slug: "nextjs-tailwind-store", pattern: /\b(nextjs-tailwind-store|e-?commerce|loja virtual|online store)\b/ },
  { slug: "nestauth", pattern: /\bnestauth\b/ },
  { slug: "mern", pattern: /\bmern\b/ },
  { slug: "mean", pattern: /\bmean\b/ },
];

/**
 * Deterministic intent router for Static MCP mode.
 * Maps only supported portfolio intents to one of the 10 real MCP tools.
 * Never guesses a tool for out-of-scope questions.
 */
export function routeQuestion(rawQuestion: string, locale: Locale): McpRouteResult {
  const q = normalizeQuery(rawQuestion);
  if (!q) {
    return { supported: false, reason: "empty" };
  }

  // 1. Specific project case study (`get_project`)
  for (const { slug, pattern } of PROJECT_SLUG_PATTERNS) {
    if (pattern.test(q)) {
      return {
        supported: true,
        tool: "get_project",
        args: { slug, lang: locale },
      };
    }
  }

  // 2. Selected Medium articles (`get_articles`)
  if (/\b(artigo|artigos|article|articles|medium|publicou|published|escreveu|wrote|nativephp|post|posts)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_articles",
      args: { lang: locale, limit: 3 },
    };
  }

  // 3. Experience, career history, education & certifications (`get_experience`)
  if (/\b(mba|fiap|senac|formacao|graduacao|faculdade|education|degree|university|academica)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_experience",
      args: { lang: locale, section: "education" },
    };
  }

  if (/\b(certificac\w*|certificado\w*|certification\w*|curso|cursos|course|courses|licenca\w*|license\w*)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_experience",
      args: { lang: locale, section: "certifications" },
    };
  }

  if (/\b(keepcloud|agronegociar)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_experience",
      args: { lang: locale, section: "primary" },
    };
  }

  if (/\b(tech lead|lider tecnic\w*|anterior\w*|earlier)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_experience",
      args: { lang: locale, section: "earlier" },
    };
  }

  if (
    !/\b(linguage\w*|language\w*|framework\w*)\b/.test(q) &&
    /\b(experienc\w*|carreira|career|tempo de|quantos anos|how many years|how much\b.*\bexperience|trabalhou|worked|emprego|jobs|historico|history|wsl|windows)\b/.test(
      q,
    )
  ) {
    return {
      supported: true,
      tool: "get_experience",
      args: { lang: locale, section: "all" },
    };
  }

  // 4. Tech stack, DevOps, AI agents & testing (`get_stack`)
  if (/\b(agente|agentes|agent|agents|agentic|ia\b|ai\b|llm|antigravity|opendesign|swarm|litellm|finops|context engineering|engenharia de contexto|guardrail\w*|orquestra\w*|orchestrat\w*)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_stack",
      args: { lang: locale, domain: "ai-agents" },
    };
  }

  if (/\b(devops|docker|terraform|aws|azure|gitlab|jenkins|devsecops|trivy|sbom|vmware|homelab|cloudflare|infra\w*|deploy\w*|ci\/cd|cicd|github actions|cloud|provisiona\w*|linux)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_stack",
      args: { lang: locale, domain: "devops-iac" },
    };
  }

  if (/\b(testa\w*|teste\w*|test|tests|testing|pest|phpunit|phpstan|playwright|vitest|jest|wcag|acessibilidade|accessibility|qualidade|quality|arquitetura|architecture|clean architecture|solid|ddd|tdd|graphql|websocket\w*|mariadb|postgres\w*|mongodb|sqlite|backend|back-end|livewire|inertia|mysql|redis|horizon)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_stack",
      args: { lang: locale, domain: "backend" },
    };
  }

  if (/\b(stack principal|main stack|primary stack|foco principal)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_stack",
      args: { lang: locale, focus: "primary" },
    };
  }

  // Spoken languages (`get_personal` origin) checked before generic programming-language stack rule
  if (/\b(idioma\w*|spoken language\w*|fala ingles|speaks? english|fala portugues|portugues|portuguese)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_personal",
      args: { lang: locale, section: "origin" },
    };
  }

  if (
    !/\b(wordcamp|php day|laravel day|larust|portfolio garden)\b/.test(q) &&
    /\b(stack|tecnolog\w*|tech|ferramenta\w*|tool|tools|linguage\w*|language\w*|framework\w*|php|laravel|typescript|javascript|wordpress|node|nextjs|nestjs|angular|python|rust)\b/.test(
      q,
    )
  ) {
    return {
      supported: true,
      tool: "get_stack",
      args: { lang: locale },
    };
  }

  // 5. Projects list (`list_projects`)
  if (/\b(projeto|projetos|project|projects|portfolio|destaque|featured|flagship|case stud\w*|estudo\w* de caso)\b/.test(q)) {
    const args: Record<string, unknown> = { lang: locale };
    if (/\b(destaque|featured|flagship|principais|main)\b/.test(q)) {
      args.tier = "flagship";
    }
    return {
      supported: true,
      tool: "list_projects",
      args,
    };
  }

  // 6. Achievements, milestones & turning point (`get_achievements`)
  if (
    /\b(conquista\w*|achievement\w*|marco\w*|milestone\w*|ponto de virada|virada|turning point|open source|contribuic\w*|pull request\w*|hermes|pagar\.?me|pagarme|fora de codigo|non-coding|habilidades fora|wordcamp|php day|laravel day|larust|portfolio garden)\b/.test(
      q,
    )
  ) {
    return {
      supported: true,
      tool: "get_achievements",
      args: { lang: locale },
    };
  }

  // 7. FAQ & capability assessment policy (`get_faq`)
  if (
    /\b(faq|perguntas frequentes|frequently asked|duvidas frequentes|consegue entregar|pode entregar|can he deliver|deliver|capacidade\w*|capability|politica de capacidade|comprovado em producao|proven production|estudo ativo|active study)\b/.test(
      q,
    )
  ) {
    const category = /\b(consegue entregar|pode entregar|can he deliver|deliver|capacidade\w*|capability|politica de capacidade|comprovado em producao|proven production|estudo ativo|active study)\b/.test(
      q,
    )
      ? "capability"
      : "all";
    return {
      supported: true,
      tool: "get_faq",
      args: { lang: locale, category, include_policy: true },
    };
  }

  // 8. Interests, hobbies, sports, music, gastronomy, travel & culture (`get_interests`)
  if (/\b(esporte\w*|sport\w*|skate|futebol|soccer|monociclo|unicycle|musculacao)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_interests",
      args: { lang: locale, section: "sports" },
    };
  }

  if (/\b(musica\w*|music|jazz|reggae|sertanejo|funk|gospel|teclado|genero musical)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_interests",
      args: { lang: locale, section: "music" },
    };
  }

  if (/\b(comida\w*|food\w*|bebida\w*|drink\w*|cozinha\w*|cook\w*|gastronomia|gastronomy|pizza|cogumelo\w*|culinaria|culinary)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_interests",
      args: { lang: locale, section: "gastronomy" },
    };
  }

  if (/\b(viage\w*|viajar|travel\w*|destino\w*|resort\w*|tristao)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_interests",
      args: { lang: locale, section: "travel" },
    };
  }

  if (/\b(filme\w*|movie\w*|serie\w*|livro\w*|book\w*|jogo\w*|game\w*|emulacao|emulation|criador\w*|creator\w*|entretenimento|entertainment|tiktok|aposta\w*)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_interests",
      args: { lang: locale, section: "culture" },
    };
  }

  if (/\b(hobb\w*|passatempo\w*|xadrez|chess|jardin\w*|garden\w*|planta\w*|calopsita|fim de semana|weekend|fotografia|photography|desenho|drawing|hardware|eletronica)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_interests",
      args: { lang: locale, section: "hobbies" },
    };
  }

  if (/\b(interesse\w*|interest\w*|gosta|desgosta|nao gosta|likes|dislikes|gostos|desgostos)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_interests",
      args: { lang: locale, section: "all" },
    };
  }

  // 9. Personal background, origin, values, personality & lifestyle (`get_personal`)
  if (/\b(1988|ano de nascimento|nasceu|born|birth year|nascimento|idade|age|origem|origin|sao paulo|cidade|redes sociais|social media)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_personal",
      args: { lang: locale, section: "origin" },
    };
  }

  if (/\b(personalidade|personality|valor|valores|values|comunicacao|communication|decisao|decision|jeito de ser|comportamento)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_personal",
      args: { lang: locale, section: "personality" },
    };
  }

  if (/\b(rotina|routine|estilo de vida|lifestyle|home office|descanso|rest|ambiente favorito|dia a dia|daily rhythm)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_personal",
      args: { lang: locale, section: "lifestyle" },
    };
  }

  if (/\b(pessoal|personal|vida pessoal|alem do curriculo|beyond resume)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_personal",
      args: { lang: locale, section: "all" },
    };
  }

  // 10. Profile, availability, story & contact (`get_profile`)
  if (/\b(historia|story|trajetoria|journey|background)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_profile",
      args: { lang: locale, include_story: true },
    };
  }

  if (
    /\b(quem e|who is|sobre o caio|about caio|perfil|profile|resumo|summary|vaga|vagas|role|roles|disponiv\w*|available|availability|aberto a|open to|contato|contact|falar com|reach|linkedin|github|fuso|timezone|engenharia de software|software engineering)\b/.test(
      q,
    )
  ) {
    return {
      supported: true,
      tool: "get_profile",
      args: { lang: locale },
    };
  }

  return { supported: false, reason: "unsupported" };
}
