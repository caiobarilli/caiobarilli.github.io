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
  { slug: "nextjs-tailwind-store", pattern: /\bnextjs-tailwind-store\b/ },
  { slug: "nestauth", pattern: /\bnestauth\b/ },
  { slug: "mern", pattern: /\bmern\b/ },
  { slug: "mean", pattern: /\bmean\b/ },
];

const EXPLICIT_GARDEN_PLANTS: { id: string; pattern: RegExp }[] = [
  { id: "jiboia", pattern: /\b(jiboia|pothos)\b/ },
  { id: "bromelia", pattern: /\b(bromelia|bromeliad)\b/ },
  { id: "morango", pattern: /\b(morango|morangueiro|strawberry)\b/ },
  { id: "bordo", pattern: /\b(coleus bordo|burgundy coleus|bordo)\b/ },
  { id: "monstera", pattern: /\b(monstera|costela-de-adao)\b/ },
  { id: "oregano", pattern: /\boregano\b/ },
  { id: "salvia", pattern: /\bsalvia\b|\bsage\b(?!\s*(?:11|theme|acorn))/ },
  { id: "espada", pattern: /\b(espada-de-sao-jorge|espada|snake plant)\b/ },
  { id: "coleus", pattern: /\b(coleus azul|blue coleus|coleus)\b/ },
  { id: "tomate", pattern: /\b(tomate-cereja|tomate|cherry tomato|tomato)\b/ },
  { id: "orquidea", pattern: /\b(orquidea|orchid)\b/ },
  { id: "rosa", pattern: /\b(rosa do deserto|desert rose)\b/ },
  { id: "girassol", pattern: /\b(girassol|sunflower)\b/ },
  { id: "lavanda", pattern: /\b(lavanda|lavender)\b/ },
];

function detectExplicitGardenPlant(q: string): string | null {
  if (/\buvalab\b/.test(q) && /\bsage\b/.test(q) && !/\bsalvia\b/.test(q)) {
    return null;
  }
  for (const { id, pattern } of EXPLICIT_GARDEN_PLANTS) {
    if (pattern.test(q)) {
      return id;
    }
  }
  return null;
}

function isExplicitGardenIndexQuery(q: string): boolean {
  if (
    /\b(quais plantas|que plantas|cada planta|todas as plantas|plantas? do jardim|significado das plantas|modais do jardim|jardim digital|which plants|what plants|each plant|every plant|all plants|plants? in the garden|garden topic|garden modal)\b/.test(
      q,
    )
  ) {
    return true;
  }
  if (/\b(wordcamp|php day|laravel day|conquista\w*|achievement\w*|marco\w*|milestone\w*)\b/.test(q)) {
    return false;
  }
  return /\b(jardim|garden)\b/.test(q);
}

export function routeQuestion(rawQuestion: string, locale: Locale): McpRouteResult {
  const q = normalizeQuery(rawQuestion);
  if (!q) {
    return { supported: false, reason: "empty" };
  }

  const explicitPlantId = detectExplicitGardenPlant(q);
  if (explicitPlantId !== null) {
    return {
      supported: true,
      tool: "get_garden_topic",
      args: { lang: locale, id: explicitPlantId },
    };
  }

  if (isExplicitGardenIndexQuery(q)) {
    return {
      supported: true,
      tool: "get_garden_topic",
      args: { lang: locale },
    };
  }

  if (/\blarust\b/.test(q)) {
    return {
      supported: true,
      tool: "get_faq",
      args: { lang: locale, tag: "larust-piano", include_policy: false },
    };
  }

  if (/\b(open-?\s*source)\b/.test(q) && /\b(projeto|projetos|project|projects|possui|have|contribui\w*)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_faq",
      args: { lang: locale, tag: "open-source", include_policy: false },
    };
  }

  if (/\b(e-?commerce|loja virtual|online store)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_faq",
      args: { lang: locale, tag: "ecommerce", include_policy: false },
    };
  }

  if (/\b(quais projetos.*particip\w*|what projects.*involved)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_faq",
      args: { lang: locale, tag: "project-participation", include_policy: false },
    };
  }

  for (const { slug, pattern } of PROJECT_SLUG_PATTERNS) {
    if (pattern.test(q)) {
      return {
        supported: true,
        tool: "get_project",
        args: { slug, lang: locale },
      };
    }
  }

  if (/\b(artigo|artigos|article|articles|medium|publicou|published|escreveu|wrote|nativephp|post|posts)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_articles",
      args: { lang: locale, limit: 10, offset: 0 },
    };
  }

  if (/\b(qualidade do software|quality of the software|qualidade de software|software quality|garante a qualidade|ensure.*quality)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_faq",
      args: { lang: locale, tag: "software-quality", include_policy: false },
    };
  }

  if (/\b(computacao em nuvem|cloud computing|infraestrutura.*(nuvem|cloud)|infrastructure.*cloud)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_faq",
      args: { lang: locale, tag: "cloud-infrastructure", include_policy: false },
    };
  }

  if (/\b(agentes? de ia|ai agents?)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_faq",
      args: { lang: locale, tag: "agentic-ai", include_policy: false },
    };
  }

  if (/\b(mba|fiap|senac|formacao|graduacao|faculdade|education|educational|degree|university|academica)\b/.test(q)) {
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

  if (/\b(trajetoria|career in technology|historia|story|journey)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_profile",
      args: { lang: locale, include_story: true },
    };
  }

  if (/\b(tech lead|lider tecnic\w*|anterior\w*|earlier)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_experience",
      args: { lang: locale, section: "earlier" },
    };
  }

  if (/\b(agente|agentes|agent|agents|agentic|llm|antigravity|opendesign|swarm|litellm|finops|context engineering|engenharia de contexto|guardrail\w*|orquestra\w*|orchestrat\w*)\b/.test(q)) {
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

  if (/\b(idioma\w*|spoken language\w*|fala ingles|speaks? english|fala portugues|portugues|portuguese)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_personal",
      args: { lang: locale, section: "origin" },
    };
  }

  if (
    !/\b(wordcamp|php day|laravel day|larust|portfolio garden)\b/.test(q) &&
    /\b(stack|tecnolog\w*|tech|ferramenta\w*|tool|tools|linguage\w*|programming language\w*|framework\w*|php|laravel|typescript|javascript|wordpress|node|nextjs|nestjs|angular|python|rust)\b/.test(
      q,
    )
  ) {
    return {
      supported: true,
      tool: "get_stack",
      args: { lang: locale },
    };
  }

  if (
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

  if (
    /\b(conquista\w*|achievement\w*|marco\w*|milestone\w*|ponto de virada|virada|turning point|open source|contribuic\w*|pull request\w*|hermes|pagar\.?me|pagarme|fora de codigo|non-coding|habilidades fora|wordcamp|php day|laravel day)\b/.test(
      q,
    )
  ) {
    return {
      supported: true,
      tool: "get_achievements",
      args: { lang: locale },
    };
  }

  if (
    /\b(faq|perguntas frequentes|frequently asked|duvidas frequentes|consegue entregar|pode entregar|can he deliver|deliver|capacidade\w*|capability|politica de capacidade|comprovado em producao|proven production)\b/.test(
      q,
    )
  ) {
    const category = /\b(consegue entregar|pode entregar|can he deliver|deliver|capacidade\w*|capability|politica de capacidade|comprovado em producao|proven production)\b/.test(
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

  if (/\b(1988|ano de nascimento|nasceu|born|birth year|nascimento|idade|age|origem|origin|sao paulo|cidade|redes sociais|social media)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_personal",
      args: { lang: locale, section: "origin" },
    };
  }

  if (/\b(personalidade|personality|valor|valores|values|decisao|decision)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_personal",
      args: { lang: locale, section: "personality" },
    };
  }

  if (/\b(pessoal|personal|vida pessoal|alem do curriculo|beyond resume)\b/.test(q)) {
    return {
      supported: true,
      tool: "get_personal",
      args: { lang: locale, section: "all" },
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
