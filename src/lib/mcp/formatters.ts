import type { Locale } from "@/content/types";
import type { AnswerSource, FormattedAnswer, McpEnvelope, McpToolName } from "./types";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

function addSource(sources: AnswerSource[], seen: Set<string>, label: string, url: unknown): void {
  const safeUrl = asString(url);
  if (!safeUrl || seen.has(safeUrl)) return;
  if (!safeUrl.startsWith("https://") && !safeUrl.startsWith("http://")) return;
  seen.add(safeUrl);
  sources.push({ label, url: safeUrl });
}

function shortUrlLabel(url: string): string {
  return url.replace(/^https?:\/\//, "").replace(/\/$/, "");
}

function formatProfile(envelope: McpEnvelope, locale: Locale): FormattedAnswer {
  const pt = locale === "pt-br";
  const data = isRecord(envelope.data) ? envelope.data : {};
  const paragraphs: string[] = [];
  const bullets: string[] = [];
  const sources: AnswerSource[] = [];
  const seen = new Set<string>();

  const name = asString(data.name);
  const headline = asString(data.headline);
  const years = asString(data.years_experience);
  const tz = asString(data.timezone);
  const summary = asString(data.summary);
  const availability = asString(data.availability);
  const focus = asStringArray(data.current_focus);
  const story = asStringArray(data.story);

  const headerParts = [name, headline].filter(Boolean).join(" — ");
  const metaParts = [years ? (pt ? `${years} anos de experiência` : `${years} years of experience`) : undefined, tz].filter(Boolean).join(" · ");
  if (headerParts || metaParts) {
    paragraphs.push([headerParts, metaParts].filter(Boolean).join(" · "));
  }
  if (summary) paragraphs.push(summary);
  if (availability) paragraphs.push(pt ? `Disponibilidade: ${availability}` : `Availability: ${availability}`);
  for (const item of focus) {
    bullets.push(item);
  }
  for (const paragraph of story) {
    paragraphs.push(paragraph);
  }

  const links = isRecord(data.links) ? data.links : {};
  addSource(sources, seen, pt ? "Portfólio" : "Portfolio", links.portfolio ?? envelope.meta?.source_url);
  addSource(sources, seen, pt ? "Contato" : "Contact", links.contact_page);
  addSource(sources, seen, "GitHub", links.github);
  addSource(sources, seen, "LinkedIn", links.linkedin);
  addSource(sources, seen, "Medium", links.medium);

  return {
    tool: "get_profile",
    paragraphs,
    bullets,
    sources,
    dataVersion: asString(envelope.meta?.data_version),
    lastVerifiedAt: asString(envelope.meta?.last_verified_at),
  };
}

function formatExperience(envelope: McpEnvelope, locale: Locale): FormattedAnswer {
  const pt = locale === "pt-br";
  const data = isRecord(envelope.data) ? envelope.data : {};
  const paragraphs: string[] = [];
  const bullets: string[] = [];
  const sources: AnswerSource[] = [];
  const seen = new Set<string>();

  const primary = Array.isArray(data.primary_roles) ? data.primary_roles.filter(isRecord) : [];
  const earlier = Array.isArray(data.earlier_roles) ? data.earlier_roles.filter(isRecord) : [];
  const education = Array.isArray(data.education) ? data.education.filter(isRecord) : [];
  const certifications = Array.isArray(data.certifications) ? data.certifications.filter(isRecord) : [];
  const officialSources = isRecord(data.official_sources) ? data.official_sources : undefined;

  if (primary.length > 0) {
    paragraphs.push(pt ? "Experiência principal:" : "Primary experience:");
    for (const role of primary) {
      const title = asString(role.role);
      const company = asString(role.company) ?? asString(role.context);
      const period = asString(role.period);
      const summary = asString(role.summary);
      const stack = asStringArray(role.stack);
      const line = [[title, company].filter(Boolean).join(" — "), period ? `(${period})` : undefined].filter(Boolean).join(" ");
      const details = [summary, stack.length > 0 ? `Stack: ${stack.slice(0, 6).join(", ")}` : undefined].filter(Boolean).join(" ");
      if (line || details) {
        bullets.push([line, details].filter(Boolean).join(" — "));
      }
      addSource(sources, seen, company ?? "Company", role.company_url);
    }
  }

  if (earlier.length > 0) {
    const leadRoles = earlier.filter((r) => r.is_tech_lead === true);
    if (primary.length === 0) {
      paragraphs.push(
        pt
          ? `Experiências anteriores (${earlier.length} funções, incluindo ${leadRoles.length} como Tech Lead):`
          : `Earlier roles (${earlier.length} positions, including ${leadRoles.length} as Tech Lead):`,
      );
      for (const role of earlier.slice(0, 6)) {
        const title = asString(role.role);
        const company = asString(role.company) ?? asString(role.context);
        const period = asString(role.period);
        const summary = asString(role.summary);
        const head = [[title, company].filter(Boolean).join(" — "), period ? `(${period})` : undefined].filter(Boolean).join(" ");
        bullets.push([head, summary].filter(Boolean).join(" — "));
      }
    } else if (leadRoles.length > 0) {
      bullets.push(
        pt
          ? `Também atuou em ${earlier.length} funções anteriores (incluindo ${leadRoles.length} como Tech Lead).`
          : `Also held ${earlier.length} earlier roles (including ${leadRoles.length} as Tech Lead).`,
      );
    }
  }

  if (education.length > 0) {
    if (primary.length === 0 && earlier.length === 0) {
      paragraphs.push(pt ? "Formação acadêmica:" : "Formal education:");
    }
    for (const edu of education) {
      const degree = asString(edu.degree);
      const institution = asString(edu.institution);
      const period = asString(edu.period);
      const status = asString(edu.status);
      const line = [degree, institution, period, status].filter(Boolean).join(" · ");
      if (line) bullets.push(line);
    }
  }

  if (certifications.length > 0 && primary.length === 0 && earlier.length === 0 && education.length === 0) {
    paragraphs.push(pt ? `Certificações e cursos (${certifications.length}):` : `Certifications and courses (${certifications.length}):`);
    for (const cert of certifications.slice(0, 8)) {
      const title = asString(cert.title);
      const issuer = asString(cert.issuer);
      const date = asString(cert.date);
      const line = [title, issuer, date].filter(Boolean).join(" · ");
      if (line) bullets.push(line);
    }
  }

  if (officialSources) {
    addSource(sources, seen, pt ? "Experiência" : "Experience", officialSources.experience_page);
    addSource(sources, seen, pt ? "Currículo (PDF)" : "Résumé (PDF)", officialSources.cv);
  }
  addSource(sources, seen, envelope.meta?.source_url ? shortUrlLabel(envelope.meta.source_url) : pt ? "Experiência" : "Experience", envelope.meta?.source_url);

  return {
    tool: "get_experience",
    paragraphs,
    bullets,
    sources,
    dataVersion: asString(envelope.meta?.data_version),
    lastVerifiedAt: asString(envelope.meta?.last_verified_at),
  };
}

function formatProjectsList(envelope: McpEnvelope, locale: Locale): FormattedAnswer {
  const pt = locale === "pt-br";
  const data = isRecord(envelope.data) ? envelope.data : {};
  const projects = Array.isArray(data.projects) ? data.projects.filter(isRecord) : [];
  const paragraphs: string[] = [];
  const bullets: string[] = [];
  const sources: AnswerSource[] = [];
  const seen = new Set<string>();

  if (projects.length === 0) {
    paragraphs.push(pt ? "Nenhum projeto encontrado para esse filtro." : "No projects matched that filter.");
  } else {
    paragraphs.push(
      pt
        ? `${projects.length} projetos documentados retornados pelo MCP:`
        : `${projects.length} documented projects returned by the MCP:`,
    );
    for (const p of projects) {
      const title = asString(p.title) ?? asString(p.slug);
      const year = asString(p.year);
      const summary = asString(p.summary);
      const stack = asStringArray(p.stack);
      const head = [title, year ? `(${year})` : undefined].filter(Boolean).join(" ");
      const tail = [summary, stack.length > 0 ? `[${stack.slice(0, 4).join(", ")}]` : undefined].filter(Boolean).join(" ");
      if (head || tail) {
        bullets.push([head, tail].filter(Boolean).join(" — "));
      }
    }
  }

  addSource(sources, seen, envelope.meta?.source_url ? shortUrlLabel(envelope.meta.source_url) : pt ? "Projetos" : "Projects", envelope.meta?.source_url);
  for (const p of projects.slice(0, 3)) {
    const title = asString(p.title) ?? asString(p.slug) ?? "Project";
    addSource(sources, seen, title, p.case_study_url);
  }

  return {
    tool: "list_projects",
    paragraphs,
    bullets,
    sources,
    dataVersion: asString(envelope.meta?.data_version),
    lastVerifiedAt: asString(envelope.meta?.last_verified_at),
  };
}

function formatProject(envelope: McpEnvelope, locale: Locale): FormattedAnswer {
  const pt = locale === "pt-br";
  const data = isRecord(envelope.data) ? envelope.data : {};
  const paragraphs: string[] = [];
  const bullets: string[] = [];
  const sources: AnswerSource[] = [];
  const seen = new Set<string>();

  const title = asString(data.title);
  const year = asString(data.year);
  const type = asString(data.type);
  const status = asString(data.status);
  const summary = asString(data.summary);
  const role = asString(data.role_and_ownership);
  const solution = asString(data.solution);
  const stack = asStringArray(data.stack);
  const highlights = asStringArray(data.highlights);

  const head = [title, year, type, status].filter(Boolean).join(" · ");
  if (head) paragraphs.push(head);
  if (summary) paragraphs.push(summary);
  if (role) paragraphs.push(role);
  else if (solution) paragraphs.push(solution);

  if (stack.length > 0) {
    bullets.push(`Stack: ${stack.join(", ")}`);
  }
  for (const h of highlights.slice(0, 3)) {
    bullets.push(h);
  }

  const links = isRecord(data.links) ? data.links : {};
  addSource(sources, seen, pt ? "Estudo de caso" : "Case study", links.case_study ?? envelope.meta?.source_url);
  addSource(sources, seen, "GitHub", links.repository);
  addSource(sources, seen, pt ? "Site do produto" : "Product site", links.product_site);

  return {
    tool: "get_project",
    paragraphs,
    bullets,
    sources,
    dataVersion: asString(envelope.meta?.data_version),
    lastVerifiedAt: asString(envelope.meta?.last_verified_at),
  };
}

function formatStack(envelope: McpEnvelope, locale: Locale): FormattedAnswer {
  const pt = locale === "pt-br";
  const data = isRecord(envelope.data) ? envelope.data : {};
  const items = Array.isArray(data.items) ? data.items.filter(isRecord) : [];
  const paragraphs: string[] = [];
  const bullets: string[] = [];
  const sources: AnswerSource[] = [];
  const seen = new Set<string>();

  if (items.length === 0) {
    paragraphs.push(pt ? "Nenhum item de stack retornado para esse filtro." : "No stack items returned for that filter.");
  } else {
    const domainLabels: Record<string, string> = pt
      ? {
          backend: "Backend",
          "frontend-legacy": "Frontend · JavaScript & TypeScript",
          "devops-iac": "DevOps, Cloud & IaC",
          "ai-agents": "IA & Agentes",
        }
      : {
          backend: "Backend",
          "frontend-legacy": "Frontend · JavaScript & TypeScript",
          "devops-iac": "DevOps, Cloud & IaC",
          "ai-agents": "AI & Agents",
        };
    const domainOrder = ["backend", "frontend-legacy", "devops-iac", "ai-agents"];
    paragraphs.push(
      pt
        ? `Tecnologias documentadas por domínio (${items.length}):`
        : `Documented technologies by domain (${items.length}):`,
    );
    for (const domain of domainOrder) {
      const group = items.filter((item) => item.domain === domain);
      if (group.length === 0) continue;
      const entries = group
        .map((item) => {
          const name = asString(item.name);
          const notes = asString(item.notes);
          return name ? (notes ? `${name} (${notes})` : name) : undefined;
        })
        .filter(Boolean);
      if (entries.length > 0) {
        bullets.push(`${domainLabels[domain] ?? domain}: ${entries.join(" · ")}`);
      }
    }
  }

  addSource(sources, seen, envelope.meta?.source_url ? shortUrlLabel(envelope.meta.source_url) : pt ? "Portfólio" : "Portfolio", envelope.meta?.source_url);

  return {
    tool: "get_stack",
    paragraphs,
    bullets,
    sources,
    dataVersion: asString(envelope.meta?.data_version),
    lastVerifiedAt: asString(envelope.meta?.last_verified_at),
  };
}

function formatArticles(envelope: McpEnvelope, locale: Locale): FormattedAnswer {
  const pt = locale === "pt-br";
  const data = isRecord(envelope.data) ? envelope.data : {};
  const articles = Array.isArray(data.articles) ? data.articles.filter(isRecord) : [];
  const paragraphs: string[] = [];
  const bullets: string[] = [];
  const sources: AnswerSource[] = [];
  const seen = new Set<string>();

  if (articles.length === 0) {
    paragraphs.push(pt ? "Nenhum artigo retornado." : "No articles returned.");
  } else {
    const totalAvailable = asNumber(data.total_available);
    paragraphs.push(
      totalAvailable && totalAvailable > articles.length
        ? pt
          ? `Artigos publicados no Medium (${articles.length} de ${totalAvailable}):`
          : `Published Medium articles (${articles.length} of ${totalAvailable}):`
        : pt
          ? `Artigos publicados no Medium (${articles.length}):`
          : `Published Medium articles (${articles.length}):`,
    );
    for (const article of articles) {
      const title = asString(article.title);
      const url = asString(article.url);
      if (title && url) {
        bullets.push(`${title} — ${url}`);
      } else if (title) {
        bullets.push(title);
      }
      addSource(sources, seen, title ?? "Medium", url);
    }
  }

  addSource(sources, seen, pt ? "Portfólio" : "Portfolio", envelope.meta?.source_url);

  return {
    tool: "get_articles",
    paragraphs,
    bullets,
    sources,
    dataVersion: asString(envelope.meta?.data_version),
    lastVerifiedAt: asString(envelope.meta?.last_verified_at),
  };
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function formatPersonal(envelope: McpEnvelope, locale: Locale): FormattedAnswer {
  const pt = locale === "pt-br";
  const data = isRecord(envelope.data) ? envelope.data : {};
  const paragraphs: string[] = [];
  const bullets: string[] = [];
  const sources: AnswerSource[] = [];
  const seen = new Set<string>();

  const origin = isRecord(data.origin) ? data.origin : undefined;
  const languages = Array.isArray(data.languages) ? data.languages.filter(isRecord) : [];
  const background = isRecord(data.background) ? data.background : undefined;
  const personality = isRecord(data.personality) ? data.personality : undefined;

  if (origin) {
    const city = asString(origin.city);
    const birthYear = asNumber(origin.birth_year);
    const head = [
      city,
      birthYear !== undefined ? (pt ? `nascido em ${birthYear}` : `born in ${birthYear}`) : undefined,
    ]
      .filter(Boolean)
      .join(" · ");
    if (head) paragraphs.push(head);
  }

  if (languages.length > 0) {
    const langList = languages
      .map((item) => {
        const name = asString(item.name);
        const level = asString(item.level);
        return name ? (level ? `${name} (${level})` : name) : undefined;
      })
      .filter(Boolean)
      .join(", ");
    if (langList) bullets.push(pt ? `Idiomas: ${langList}` : `Languages: ${langList}`);
  }

  if (background) {
    const techOrigin = asString(background.tech_origin_story);
    const socialPolicy = asString(background.social_media_policy);
    if (techOrigin) bullets.push(pt ? `Início na tecnologia: ${techOrigin}` : `Tech origin: ${techOrigin}`);
    if (socialPolicy) bullets.push(pt ? `Redes sociais: ${socialPolicy}` : `Social media: ${socialPolicy}`);
  }

  if (personality) {
    const values = asStringArray(personality.core_values);
    const described = asStringArray(personality.described_as);
    const decision = asString(personality.decision_making);

    if (values.length > 0) {
      bullets.push(pt ? `Valores: ${values.join(", ")}` : `Core values: ${values.join(", ")}`);
    }
    if (described.length > 0) {
      bullets.push(pt ? `Perfil: ${described.join(", ")}` : `Described as: ${described.join(", ")}`);
    }
    if (decision) bullets.push(pt ? `Decisões: ${decision}` : `Decision-making: ${decision}`);
  }

  if (paragraphs.length === 0 && bullets.length === 0) {
    paragraphs.push(pt ? "Nenhum dado pessoal retornado." : "No personal data returned.");
  }

  addSource(
    sources,
    seen,
    envelope.meta?.source_url ? shortUrlLabel(envelope.meta.source_url) : pt ? "Portfólio" : "Portfolio",
    envelope.meta?.source_url,
  );

  return {
    tool: "get_personal",
    paragraphs,
    bullets,
    sources,
    dataVersion: asString(envelope.meta?.data_version),
    lastVerifiedAt: asString(envelope.meta?.last_verified_at),
  };
}

function detectGardenTextAction(question?: string): "summarize" | "optimize" | null {
  if (!question) return null;
  const normalized = question
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (/\b(resuma|resumo|resumir|summarize|summarise|summary)\b/.test(normalized)) {
    return "summarize";
  }
  if (/\b(otimize|otimizar|melhore|melhorar|reescreva|reescrever|optimize|improve|rewrite)\b/.test(normalized)) {
    return "optimize";
  }
  return null;
}

function formatGardenTopic(envelope: McpEnvelope, locale: Locale, question?: string): FormattedAnswer {
  const pt = locale === "pt-br";
  const data = isRecord(envelope.data) ? envelope.data : {};
  const paragraphs: string[] = [];
  const bullets: string[] = [];
  const sources: AnswerSource[] = [];
  const seen = new Set<string>();
  const mode = asString(data.mode);

  if (mode === "topic") {
    const plantName = asString(data.plant_name);
    const competency = asString(data.competency);
    const heading = [plantName, competency].filter(Boolean).join(" — ");
    const topicParagraphs = asStringArray(data.paragraphs);
    const action = detectGardenTextAction(question);

    if (heading) paragraphs.push(heading);
    if (action === "summarize" && topicParagraphs.length > 0) {
      const first = topicParagraphs[0];
      const last = topicParagraphs.length > 1 ? topicParagraphs[topicParagraphs.length - 1] : undefined;
      if (first) paragraphs.push(first);
      if (last && last !== first) paragraphs.push(last);
      paragraphs.push(
        pt
          ? "(Resumo gerado a partir do texto original do Portfolio Garden, sem alterar o conteúdo original.)"
          : "(Summary generated from the original Portfolio Garden text without modifying the original content.)",
      );
    } else if (action === "optimize" && topicParagraphs.length > 0) {
      for (const p of topicParagraphs) {
        const firstSentence = p.split(/(?<=[.!?])\s+/)[0] ?? p;
        bullets.push(firstSentence);
      }
      paragraphs.push(
        pt
          ? "(Versão condensada a partir do texto original do Portfolio Garden, sem modificar o dataset original.)"
          : "(Condensed version based on the original Portfolio Garden text without modifying the original dataset.)",
      );
    } else {
      for (const p of topicParagraphs) {
        paragraphs.push(p);
      }
    }
  } else if (mode === "index") {
    const topics = Array.isArray(data.topics) ? data.topics.filter(isRecord) : [];
    paragraphs.push(pt ? "Plantas do Portfolio Garden:" : "Portfolio Garden plants:");
    for (const topic of topics) {
      const order = asString(topic.order);
      const plantName = asString(topic.plant_name);
      const competency = asString(topic.competency);
      const line = [order ? `${order}.` : undefined, plantName, competency ? `— ${competency}` : undefined]
        .filter(Boolean)
        .join(" ");
      if (line) bullets.push(line);
    }
  } else {
    paragraphs.push(pt ? "Nenhum tópico do Portfolio Garden encontrado." : "No Portfolio Garden topic found.");
  }

  addSource(
    sources,
    seen,
    envelope.meta?.source_url ? shortUrlLabel(envelope.meta.source_url) : pt ? "Portfólio" : "Portfolio",
    envelope.meta?.source_url,
  );

  return {
    tool: "get_garden_topic",
    paragraphs,
    bullets,
    sources,
    dataVersion: asString(envelope.meta?.data_version),
    lastVerifiedAt: asString(envelope.meta?.last_verified_at),
  };
}

function formatFaq(envelope: McpEnvelope, locale: Locale): FormattedAnswer {
  const pt = locale === "pt-br";
  const data = isRecord(envelope.data) ? envelope.data : {};
  const faqs = Array.isArray(data.faqs) ? data.faqs.filter(isRecord) : [];
  const policy = isRecord(data.capability_policy) ? data.capability_policy : undefined;
  const paragraphs: string[] = [];
  const bullets: string[] = [];
  const sources: AnswerSource[] = [];
  const seen = new Set<string>();

  if (faqs.length === 1 && !policy) {
    const a = asString(faqs[0]?.answer);
    const q = asString(faqs[0]?.question);
    if (a) paragraphs.push(a);
    else if (q) paragraphs.push(q);
  } else if (faqs.length > 0) {
    paragraphs.push(
      pt
        ? `Perguntas frequentes (${faqs.length}):`
        : `Frequently asked questions (${faqs.length}):`,
    );
    for (const item of faqs.slice(0, 6)) {
      const q = asString(item.question);
      const a = asString(item.answer);
      if (q || a) bullets.push([q, a].filter(Boolean).join(" — "));
    }
  }

  if (policy) {
    const proven = asStringArray(policy.proven_production);
    const project = asStringArray(policy.project_experience);
    const study = asStringArray(policy.active_study);
    if (proven.length > 0) {
      bullets.push(pt ? `Comprovado em produção: ${proven.join(", ")}` : `Proven in production: ${proven.join(", ")}`);
    }
    if (project.length > 0) {
      bullets.push(pt ? `Experiência em projetos: ${project.join(", ")}` : `Project experience: ${project.join(", ")}`);
    }
    if (study.length > 0) {
      bullets.push(pt ? `Estudo ativo: ${study.join(", ")}` : `Active study: ${study.join(", ")}`);
    }
  }

  if (paragraphs.length === 0 && bullets.length === 0) {
    paragraphs.push(pt ? "Nenhuma FAQ retornada." : "No FAQ entries returned.");
  }

  addSource(
    sources,
    seen,
    envelope.meta?.source_url ? shortUrlLabel(envelope.meta.source_url) : pt ? "Portfólio" : "Portfolio",
    envelope.meta?.source_url,
  );

  return {
    tool: "get_faq",
    paragraphs,
    bullets,
    sources,
    dataVersion: asString(envelope.meta?.data_version),
    lastVerifiedAt: asString(envelope.meta?.last_verified_at),
  };
}

function formatAchievements(envelope: McpEnvelope, locale: Locale): FormattedAnswer {
  const pt = locale === "pt-br";
  const data = isRecord(envelope.data) ? envelope.data : {};
  const milestones = Array.isArray(data.milestones) ? data.milestones.filter(isRecord) : [];
  const turningPoint = isRecord(data.turning_point) ? data.turning_point : undefined;
  const nonCoding = Array.isArray(data.non_coding_skills) ? data.non_coding_skills.filter(isRecord) : [];
  const paragraphs: string[] = [];
  const bullets: string[] = [];
  const sources: AnswerSource[] = [];
  const seen = new Set<string>();

  if (milestones.length > 0) {
    paragraphs.push(
      pt
        ? `Marcos e conquistas verificáveis (${milestones.length}):`
        : `Verifiable milestones and achievements (${milestones.length}):`,
    );
    for (const item of milestones) {
      const title = asString(item.title);
      const status = asString(item.status);
      const summary = asString(item.summary);
      const head = [title, status ? `[${status}]` : undefined].filter(Boolean).join(" ");
      if (head || summary) bullets.push([head, summary].filter(Boolean).join(" — "));
      addSource(sources, seen, title ?? "Evidence", item.evidence_url);
    }
  }

  if (turningPoint) {
    const title = asString(turningPoint.title);
    const summary = asString(turningPoint.summary);
    const line = [title, summary].filter(Boolean).join(" — ");
    if (line) paragraphs.push(pt ? `Ponto de virada: ${line}` : `Turning point: ${line}`);
  }

  if (nonCoding.length > 0) {
    const list = nonCoding
      .map((skill) => {
        const area = asString(skill.area);
        const summary = asString(skill.summary);
        return [area, summary].filter(Boolean).join(": ");
      })
      .filter(Boolean);
    for (const entry of list) {
      bullets.push(pt ? `Fora de código — ${entry}` : `Non-coding — ${entry}`);
    }
  }

  if (paragraphs.length === 0 && bullets.length === 0) {
    paragraphs.push(pt ? "Nenhuma conquista retornada." : "No achievements returned.");
  }

  addSource(
    sources,
    seen,
    envelope.meta?.source_url ? shortUrlLabel(envelope.meta.source_url) : pt ? "Portfólio" : "Portfolio",
    envelope.meta?.source_url,
  );

  return {
    tool: "get_achievements",
    paragraphs,
    bullets,
    sources,
    dataVersion: asString(envelope.meta?.data_version),
    lastVerifiedAt: asString(envelope.meta?.last_verified_at),
  };
}

export function formatMcpResponse(tool: McpToolName, envelope: McpEnvelope, locale: Locale, question?: string): FormattedAnswer {
  switch (tool) {
    case "get_profile":
      return formatProfile(envelope, locale);
    case "get_experience":
      return formatExperience(envelope, locale);
    case "list_projects":
      return formatProjectsList(envelope, locale);
    case "get_project":
      return formatProject(envelope, locale);
    case "get_stack":
      return formatStack(envelope, locale);
    case "get_articles":
      return formatArticles(envelope, locale);
    case "get_personal":
      return formatPersonal(envelope, locale);
    case "get_garden_topic":
      return formatGardenTopic(envelope, locale, question);
    case "get_faq":
      return formatFaq(envelope, locale);
    case "get_achievements":
      return formatAchievements(envelope, locale);
  }
}
