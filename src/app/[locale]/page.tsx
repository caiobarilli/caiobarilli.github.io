import Link from "next/link";
import { AskSection } from "@/components/AskSection";
import { ConnectMcpFab } from "@/components/ConnectMcpFab";
import { GardenHero, type GardenPlantMeta } from "@/components/GardenHero";
import type { ResumeTabletData } from "@/components/ResumeTabletDialog";
import { Shot } from "@/components/Shot";
import { shotSrc } from "@/content/images";
import { caseStudyLabel, contentKey, getContent, isLocale, localize, mainProjects, otherProjects, str } from "@/content";
import type { Locale, Project } from "@/content/types";
import { notFound } from "next/navigation";

const GITHUB = "https://github.com/caiobarilli";
const LINKEDIN = "https://www.linkedin.com/in/caio-barilli";

const stackLine = (p: Project) => p.stack.join(" · ");
const projectHref = (locale: Locale, p: Project) => `/${locale}/projects/${p.slug}/`;

export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const s = (key: string) => str(locale, key);
  const { stack, articles, contacts, askQuestions, gardenPlants, experience, earlierExperience, education, courses } = getContent();
  const plantsMap: Record<string, GardenPlantMeta> = Object.fromEntries(
    gardenPlants.map((p) => [
      p.id,
      {
        id: p.id,
        name: localize(p.name, locale),
        subtitle: localize(p.subtitle, locale),
        paragraphs: p.paragraphs[contentKey(locale)],
      },
    ]),
  );
  const resumeData: ResumeTabletData = {
    name: "Caio Barilli",
    role: s("cvTitle"),
    location: s("cvLocation"),
    summary: s("cvSummary"),
    skills: s("cvSkills")
      .split(" · ")
      .map((item) => item.trim())
      .filter(Boolean),
    contacts: contacts
      .filter((c) => !c.pending && !c.url.startsWith("tel:"))
      .map((c) => ({ label: c.label, handle: c.handle, url: c.url })),
    experience: experience.map((e) => ({
      period: localize(e.period, locale),
      role: localize(e.role, locale),
      companyName: e.company.name,
      companyUrl: e.company.url,
      kind: localize(e.kind, locale),
      summary: e.summary ? localize(e.summary, locale) : undefined,
      highlights: e.highlights?.map((h) => localize(h, locale)),
      keys: e.keys,
    })),
    earlierExperience: earlierExperience.map((e) => ({
      role: localize(e.role, locale),
      company: e.company ? localize(e.company, locale) : undefined,
      period: e.period,
      note: e.note ? localize(e.note, locale) : undefined,
    })),
    education: education.map((ed) => ({
      period: ed.period,
      title: localize(ed.title, locale),
      school: localize(ed.school, locale),
      status: ed.status ? localize(ed.status, locale) : undefined,
    })),
    courses: courses.map((c) => ({
      name: localize(c.name, locale),
      url: c.url,
      issuer: c.issuer,
      date: c.date ? localize(c.date, locale) : undefined,
      linkLabel: s(c.certificate ? "certificateLink" : "courseLink"),
    })),
  };
  const localizedQuestions = askQuestions.map((q) => localize(q.text, locale));
  const email = contacts.find((c) => c.url.startsWith("mailto:"));
  const medium = contacts.find((c) => c.label === "Medium" && !c.pending);
  const [hero, ...rest] = mainProjects();
  const others = otherProjects();
  if (!hero) notFound();

  return (
    <>
      <div className="mx-auto max-w-[1200px] px-[clamp(20px,4vw,48px)]">
        <GardenHero
          title={s("gardenHeroTitle")}
          text={s("gardenHeroText")}
          ariaLabel={s("gardenAriaLabel")}
          closeBalloonLabel={s("gardenCloseBalloon")}
          plants={plantsMap}
          resume={resumeData}
          tabletLabels={{
            triggerLabel: s("gardenTabletLabel"),
            mobileCta: s("gardenTabletMobileCta"),
            dialogAria: s("gardenTabletLabel"),
            close: s("gardenTabletClose"),
            tabsAria: s("gardenTabletTabsAria"),
            summaryTab: s("cvSummaryTitle"),
            skillsTitle: s("cvSkillsTitle"),
            experienceTab: s("expTitle"),
            earlierTitle: s("earlierTitle"),
            educationTab: s("eduTitle"),
            coursesTitle: s("coursesTitle"),
          }}
        />

        <AskSection
          locale={locale}
          questions={localizedQuestions}
          contact={{
            email: email ? { handle: email.handle, url: email.url } : undefined,
            github: GITHUB,
            linkedin: LINKEDIN,
          }}
          labels={{
            eyebrowCmd: s("askEyebrowCmd"),
            title: s("askIntroTitle"),
            sub: s("askIntroDesc"),
            openCta: s("askOpenCta"),
            closeCta: s("askCloseCta"),
            photoAlt: s("photoAlt"),
            aboutText: s("askAboutText"),
            contactLabel: s("askContactLabel"),
            placeholder: s("askPlaceholder"),
            button: s("askButton"),
            srHint: s("askSrHint"),
            suggestionsLabel: s("askSuggestionsLabel"),
            suggestionsGroup: s("askSuggestionsGroup"),
            shuffle: s("askShuffle"),
            sessionLabel: s("askSessionLabel"),
            loading: s("askLoading"),
            sourcePrefix: s("askSourcePrefix"),
            unsupportedTitle: s("askUnsupportedTitle"),
            unsupportedBody: s("askUnsupportedBody"),
            errorTitle: s("askErrorTitle"),
            errorBody: s("askErrorBody"),
            retry: s("askRetry"),
            card1Question: s("askCard1Question"),
            card1Answer: s("askCard1Answer"),
            card2Question: s("askCard2Question"),
            card2Answer: s("askCard2Answer"),
            subAi: s("askSubAi"),
            subAiDeepseek: s("askSubAiDeepseek"),
            viaAriaPrefix: s("askViaAriaPrefix"),
            viaMenuLabel: s("askViaMenuLabel"),
            viaStaticBadge: s("askViaStaticBadge"),
            viaStaticDesc: s("askViaStaticDesc"),
            viaAiDivider: s("askViaAiDivider"),
            viaLlmDesc: s("askViaLlmDesc"),
            viaDeepseekDesc: s("askViaDeepseekDesc"),
            viaUnavailableBadge: s("askViaUnavailableBadge"),
            viaMenuFoot: s("askViaMenuFoot"),
            viaOutputAiPrefix: s("askViaOutputAiPrefix"),
            fallbackLine: s("askFallbackLine"),
            fallbackReasonQuota: s("askFallbackReasonQuota"),
            fallbackReasonTimeout: s("askFallbackReasonTimeout"),
            fallbackReasonNetwork: s("askFallbackReasonNetwork"),
            fallbackReasonUnavailable: s("askFallbackReasonUnavailable"),
            aiErrorTitle: s("askAiErrorTitle"),
            aiErrorBody: s("askAiErrorBody"),
          }}
        />

        <section aria-labelledby="h-featured" className="pt-[clamp(56px,8vw,96px)] pb-[clamp(64px,9vw,104px)]">
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="h-featured" className="text-[28px] font-semibold tracking-[-0.02em]">{s("featured")}</h2>
            <Link href={`/${locale}/projects/`} className="flex min-h-11 items-center font-mono text-sm font-medium text-muted hover:text-ink">
              {s("allProjects")}
            </Link>
          </div>

          <article className="mb-5 grid grid-cols-[repeat(auto-fit,minmax(min(100%,440px),1fr))] overflow-hidden rounded-2xl border border-line bg-surface">
            <Link href={projectHref(locale, hero)} tabIndex={-1} aria-hidden="true" className="block h-full border-b border-bg"><Shot src={shotSrc(hero.shot)} alt="" label={s("placeholder")} file={`${s("screenshot")} · ${hero.shot}`} priority sizes="(max-width: 500px) calc(100vw - 40px), (max-width: 959px) 92vw, 560px" className="min-h-[clamp(220px,32vw,420px)] p-4 text-xs !h-full !object-left-top" /></Link>
            <div className="flex flex-col justify-center gap-4 p-[clamp(24px,4vw,40px)]">
              <span className="self-start rounded-full border border-accent-line px-2.5 py-1 font-mono text-xs font-medium text-accent-text">
                {localize(hero.tag, locale)}
              </span>
              <h3 className="text-[clamp(34px,4vw,48px)] font-bold tracking-[-0.03em]"><Link href={projectHref(locale, hero)} className="inline-flex min-h-11 items-center hover:text-accent-text">{localize(hero.name, locale)}</Link></h3>
              <p className="text-lg leading-[1.55] text-pretty text-ink-2">{localize(hero.desc, locale)}</p>
              <div className="font-mono text-[13px] leading-[1.6] text-muted">{stackLine(hero)}</div>
              <Link href={projectHref(locale, hero)} aria-label={caseStudyLabel(locale, hero)} className="mt-1.5 flex min-h-11 items-center self-start text-[15px] font-semibold hover:text-accent-text">
                {s("caseStudy")}
              </Link>
            </div>
          </article>

          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-5">
            {rest.map((p) => (
              <article key={p.slug} className="flex flex-col overflow-hidden rounded-2xl border border-line bg-surface">
                <Link href={projectHref(locale, p)} tabIndex={-1} aria-hidden="true" className="block border-b border-bg"><Shot src={shotSrc(p.shot)} alt="" label={s("placeholder")} file={`${s("screenshot")} · ${p.shot}`} className="aspect-[16/10]" /></Link>
                <div className="flex flex-1 flex-col gap-2.5 p-6">
                  <span className="font-mono text-xs font-medium text-accent-text">{localize(p.tag, locale)}</span>
                  <h3 className="text-2xl leading-[1.15] font-semibold tracking-[-0.02em]"><Link href={projectHref(locale, p)} className="inline-flex min-h-11 items-center hover:text-accent-text">{localize(p.name, locale)}</Link></h3>
                  <p className="flex-1 text-[15px] leading-[1.55] text-pretty text-ink-2">{localize(p.desc, locale)}</p>
                  <div className="font-mono text-xs leading-[1.6] text-muted">{stackLine(p)}</div>
                  <Link href={projectHref(locale, p)} aria-label={caseStudyLabel(locale, p)} className="flex min-h-11 items-center self-start text-sm font-semibold hover:text-accent-text">
                    {s("caseStudy")}
                  </Link>
                </div>
              </article>
            ))}
          </div>

          <div className="mt-12 mb-4 flex flex-wrap items-baseline gap-x-4 gap-y-2">
            <h3 className="text-xl font-semibold tracking-[-0.01em]">{s("alsoTs")}</h3>
            <span className="text-[15px] text-muted">{s("alsoTsSub")}</span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,240px),1fr))] gap-3">
            {others.map((p) => (
              <Link
                key={p.slug}
                href={projectHref(locale, p)}
                className="flex flex-col gap-2 rounded-xl border border-line px-5 py-[18px] hover:border-line-strong hover:bg-surface"
              >
                <span className="flex w-full justify-between text-[17px] font-semibold">
                  {localize(p.name, locale)}
                  <span aria-hidden className="text-muted">→</span>
                </span>
                <span className="text-sm leading-normal text-ink-2">{localize(p.desc, locale)}</span>
                <span className="font-mono text-xs text-muted">{stackLine(p)}</span>
              </Link>
            ))}
          </div>
        </section>
      </div>

      <section aria-labelledby="h-stack" className="border-y border-line">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center gap-x-10 gap-y-4 px-[clamp(20px,4vw,48px)] py-8">
          <h2 id="h-stack" className="flex-none font-mono text-[13px] font-medium text-muted">{s("stack")}</h2>
          <ul className="flex min-w-0 flex-1 flex-wrap gap-2">
            {stack.map((item) => (
              <li key={item} className="rounded-full border border-line-strong px-[13px] py-[7px] font-mono text-[13px] font-medium">
                {item}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <div className="mx-auto max-w-[1200px] px-[clamp(20px,4vw,48px)]">
        <section aria-labelledby="h-medium" className="py-[clamp(64px,9vw,104px)]">
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="h-medium" className="text-[28px] font-semibold tracking-[-0.02em]">{s("latest")}</h2>
            {medium && (
              <a href={medium.url} className="flex min-h-11 items-center font-mono text-sm font-medium text-muted hover:text-ink">
                {s("allArticles")}
              </a>
            )}
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,300px),1fr))] gap-5">
            {articles.map((a) => (
              <article key={a.url} className="flex flex-col gap-3 rounded-2xl border border-line p-7 hover:border-line-strong">
                <span className="font-mono text-[13px] text-muted">
                  {localize(a.date, locale)}
                  {s("articleLang") && ` · ${s("articleLang")}`}
                </span>
                <h3 className="text-[21px] leading-[1.3] font-semibold tracking-[-0.01em] text-pretty">
                  <a href={a.url} className="inline-flex min-h-11 items-center hover:text-accent-text">{localize(a.title, locale)}</a>
                </h3>
                <p className="flex-1 text-[15px] leading-[1.55] text-ink-2">{localize(a.summary, locale)}</p>
                <a href={a.url} className="flex min-h-11 items-center self-start text-sm font-semibold text-accent-text">
                  {s("readMedium")}
                </a>
              </article>
            ))}
          </div>
        </section>

        <section className="mb-14 flex flex-wrap items-end justify-between gap-8 rounded-3xl bg-accent p-[clamp(32px,6vw,64px)] text-on-accent">
          <div>
            <h2 className="mb-3.5 max-w-[640px] text-[clamp(36px,5.5vw,64px)] leading-none font-bold tracking-[-0.04em]">{s("ctaTitle")}</h2>
            <p className="max-w-[480px] text-[17px] leading-normal">{s("ctaSub")}</p>
          </div>
          <div className="flex flex-col items-start gap-3 font-mono text-[15px] font-medium">
            {email && (
              <a href={email.url} className="flex min-h-11 items-center rounded-full border-[1.5px] border-on-accent px-3.5 hover:bg-on-accent hover:text-accent">
                {email.handle}
              </a>
            )}
            <div className="flex flex-wrap gap-x-[18px] gap-y-1">
              <a href={GITHUB} className="flex min-h-11 items-center underline underline-offset-4">GitHub ↗</a>
              <a href={LINKEDIN} className="flex min-h-11 items-center underline underline-offset-4">LinkedIn ↗</a>
            </div>
          </div>
        </section>
      </div>

      <ConnectMcpFab
        locale={locale}
        labels={{
          fabLabel: s("mcpFabLabel"),
          panelTitle: s("mcpPanelTitle"),
          panelAria: s("mcpPanelAria"),
          close: s("mcpClose"),
          desc: s("mcpDesc"),
          back: s("mcpBack"),
          copy: s("mcpCopy"),
          copied: s("mcpCopied"),
          docs: s("mcpDocs"),
          toConfirm: s("mcpToConfirm"),
          foot: s("mcpFoot"),
          footDetail: s("mcpFootDetail"),
          gptSub: s("mcpGptSub"),
          claudeSub: s("mcpClaudeSub"),
          geminiSubPrefix: s("mcpGeminiSubPrefix"),
        }}
      />
    </>
  );
}
