"use client";

import Image from "next/image";
import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { Locale } from "@/content/types";
import { callMcpTool } from "@/lib/mcp/client";
import { formatMcpResponse } from "@/lib/mcp/formatters";
import { routeQuestion } from "@/lib/mcp/router";
import { McpClientError } from "@/lib/mcp/types";
import { askLlm, AskLlmError, type AskFallbackReason } from "@/lib/ask/client";
import { ASK_LLM_ENABLED, ASK_LLM_ENDPOINT, ASK_MAX_QUESTION_CHARS, ASK_PROVIDER_STORAGE_KEY } from "@/lib/ask/config";
import { ASK_DEFAULT_PROVIDER, ASK_PROVIDERS, getAskProvider, type AskProvider, type AskProviderId } from "@/lib/ask/providers";

export type AskLabels = {
  eyebrowCmd: string;
  title: string;
  sub: string;
  openCta: string;
  closeCta: string;
  photoAlt: string;
  aboutText: string;
  contactLabel: string;
  subAi: string;
  subAiDeepseek: string;
  placeholder: string;
  button: string;
  srHint: string;
  suggestionsLabel: string;
  suggestionsGroup: string;
  shuffle: string;
  sessionLabel: string;
  loading: string;
  sourcePrefix: string;
  unsupportedTitle: string;
  unsupportedBody: string;
  errorTitle: string;
  errorBody: string;
  aiErrorTitle: string;
  aiErrorBody: string;
  retry: string;
  card1Question: string;
  card1Answer: string;
  card2Question: string;
  card2Answer: string;
  viaAriaPrefix: string;
  viaMenuLabel: string;
  viaStaticBadge: string;
  viaStaticDesc: string;
  viaAiDivider: string;
  viaLlmDesc: string;
  viaDeepseekDesc: string;
  viaUnavailableBadge: string;
  viaMenuFoot: string;
  viaOutputAiPrefix: string;
  fallbackLine: string;
  fallbackReasonQuota: string;
  fallbackReasonTimeout: string;
  fallbackReasonNetwork: string;
  fallbackReasonUnavailable: string;
};

type AskContact = {
  email?: { handle: string; url: string };
  github: string;
  linkedin: string;
};

type Props = {
  locale: Locale;
  questions: string[];
  labels: AskLabels;
  contact: AskContact;
};

type AskFallback = { from: AskProviderId; reason: AskFallbackReason };

type AskAnswer = {
  paragraphs: string[];
  bullets: string[];
  sources: { label: string; url: string }[];
};

type AskState =
  | { status: "idle" }
  | { status: "loading"; question: string; via: AskProviderId }
  | { status: "answer"; question: string; answer: AskAnswer; via: AskProviderId; tool: string | null; fallback: AskFallback | null }
  | { status: "unsupported"; question: string }
  | { status: "error"; question: string; code: string; via: AskProviderId };

const SUGGESTION_COUNT = 6;

const PROVIDER_NAMES: Record<AskProviderId, string> = {
  static: "Static MCP",
  cloudflare: "Workers AI",
  groq: "Groq",
  deepseek: "DeepSeek",
};

// Nome completo usado no aviso de privacidade contextual do modo IA (sub da seção).
const PROVIDER_SUB_NAMES: Record<AskProviderId, string> = {
  static: "Static MCP",
  cloudflare: "Cloudflare Workers AI",
  groq: "Groq (openai/gpt-oss-120b)",
  deepseek: "DeepSeek via OrcaRouter",
};

const PROVIDER_VENDORS: Partial<Record<AskProviderId, string>> = {
  cloudflare: "Cloudflare",
  deepseek: "via OrcaRouter",
};

const MENU_BASE =
  "absolute right-0 top-[calc(100%+10px)] z-40 w-[min(340px,calc(100vw-40px))] overflow-hidden rounded-2xl border border-line-strong bg-surface shadow-[0_16px_44px_rgba(0,0,0,0.38)] max-[720px]:fixed max-[720px]:inset-x-0 max-[720px]:bottom-0 max-[720px]:top-auto max-[720px]:w-auto max-[720px]:rounded-b-none max-[720px]:shadow-[0_-12px_40px_rgba(0,0,0,0.35)]";
// Fechado: display:none — sem foco fantasma, sem exposição ao axe/teclado.
// Aberto: keyframe de entrada (fade+scale 140ms; reduced-motion desliga via globals.css).
const MENU_HIDDEN = "hidden";
const MENU_OPEN = `${MENU_BASE} animate-menu-in`;

const OPTION_BASE =
  "flex min-h-[44px] w-full items-center gap-3 border-0 bg-transparent px-3.5 py-[11px] text-left text-ink transition-colors hover:bg-stripe focus-visible:bg-stripe focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus";

export function pickRandomSuggestions(pool: string[], count: number, avoid?: string[]): string[] {
  const unique = Array.from(new Set(pool));
  if (unique.length <= count) return unique;

  const shuffled = [...unique];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = shuffled[i]!;
    shuffled[i] = shuffled[j]!;
    shuffled[j] = tmp;
  }

  const candidate = shuffled.slice(0, count);
  if (avoid && avoid.length === count && candidate.every((q) => avoid.includes(q))) {
    return shuffled.slice(count, count * 2).length === count ? shuffled.slice(count, count * 2) : shuffled.slice(1, count + 1);
  }
  return candidate;
}

function notifyTyping(typing: boolean): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<boolean>("cb:ask-typing", { detail: typing }));
}

function ProviderIcon({ id }: { id: AskProviderId }): ReactNode {
  if (id === "static") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M9 3v5m6-5v5M7 8h10v3a5 5 0 0 1-5 5 5 5 0 0 1-5-5V8Zm5 8v5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (id === "cloudflare") {
    return (
      <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M16.5088 16.8447c.1405-.4834.0865-.9263-.152-1.253-.216-.2983-.5813-.4727-1.022-.4907l-8.6597-.1131a.152.152 0 0 1-.124-.0653.1572.1572 0 0 1-.0233-.1374.2365.2365 0 0 1 .2048-.1567l8.7377-.1131c1.0357-.0473 2.161-.886 2.5537-1.9142l.499-1.3021a.2953.2953 0 0 0 .0196-.166c-.5612-2.5066-2.798-4.3714-5.4703-4.3714-2.4702 0-4.5705 1.591-5.3224 3.8014a3.3258 3.3258 0 0 0-2.2942-.6453c-1.538.1524-2.7705 1.385-2.923 2.923a3.4214 3.4214 0 0 0 .079 1.3326c-.093.005-.181.0157-.266.03a.1171.1171 0 0 0-.0944.1386l.001.0006.0186.0932c.1465.7372.8956 1.347 1.6457 1.347h10.5804a.2443.2443 0 0 0 .235-.1709l.338-1.0173Z" />
      </svg>
    );
  }
  if (id === "deepseek") {
    return (
      <span aria-hidden="true" className="font-mono text-[10px] font-semibold tracking-wide">
        DS
      </span>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2a10 10 0 1 0 10 10 10 10 0 0 0-10-10Zm0 4.8a5.2 5.2 0 0 1 0 10.4 5.2 5.2 0 0 1 0-10.4Zm0 2.6a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2Z" />
    </svg>
  );
}

function CheckIcon(): ReactNode {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="m5 13 4 4L19 7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }): ReactNode {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={`text-faint transition-transform ${open ? "-rotate-90" : ""}`}
    >
      <path d="m9 6 6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function AskSection({ locale, questions, labels, contact }: Props) {
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<string[]>(() => questions.slice(0, SUGGESTION_COUNT));
  const [state, setState] = useState<AskState>({ status: "idle" });
  const [via, setVia] = useState<AskProviderId>(ASK_DEFAULT_PROVIDER);
  const [menuOpen, setMenuOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerSettled, setDrawerSettled] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const viaRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const settleTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      setSuggestions(pickRandomSuggestions(questions, SUGGESTION_COUNT));
    });
    return () => window.cancelAnimationFrame(id);
  }, [questions]);

  // Escolha explícita persistida do visitante (parecer do Design: nunca trocada em silêncio).
  // rAF: hidratação SSR determinística antes de restaurar a escolha local.
  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem(ASK_PROVIDER_STORAGE_KEY);
        if (saved && getAskProvider(saved)) setVia(saved as AskProviderId);
      } catch {
        // storage indisponível: mantém o Static MCP (padrão)
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
      notifyTyping(false);
    };
  }, []);

  const selectProvider = useCallback((id: AskProviderId) => {
    setVia(id);
    try {
      window.localStorage.setItem(ASK_PROVIDER_STORAGE_KEY, id);
    } catch {
      // storage indisponível: a escolha vale só para esta sessão
    }
  }, []);

  const selectOption = useCallback(
    (provider: AskProvider) => {
      if (!provider.available) {
        // Indisponível: não troca a escolha; o foco permanece no item com o motivo visível.
        menuRef.current?.querySelector<HTMLButtonElement>(`[data-testid="ask-provider-${provider.id}"]`)?.focus();
        return;
      }
      selectProvider(provider.id);
      setMenuOpen(false);
      viaRef.current?.focus();
    },
    [selectProvider],
  );

  const focusOption = useCallback((index: number) => {
    const options = menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]');
    options?.[index]?.focus();
  }, []);

  const handleOptionKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, index: number, provider: AskProvider) => {
      const total = ASK_PROVIDERS.length;
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault();
          focusOption((index + 1) % total);
          break;
        case "ArrowUp":
          event.preventDefault();
          focusOption((index - 1 + total) % total);
          break;
        case "Home":
          event.preventDefault();
          focusOption(0);
          break;
        case "End":
          event.preventDefault();
          focusOption(total - 1);
          break;
        case "Enter":
        case " ":
          event.preventDefault();
          selectOption(provider);
          break;
        case "Tab":
          setMenuOpen(false);
          break;
      }
    },
    [focusOption, selectOption],
  );

  useEffect(() => {
    if (!menuOpen) return;
    // Ao abrir, o foco vai ao item selecionado (padrão disclosure + listbox do parecer do Design).
    // O menu é display:block no commit — o foco direto é determinístico aqui.
    menuRef.current?.querySelector<HTMLButtonElement>('[aria-selected="true"]')?.focus();

    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || viaRef.current?.contains(target)) return;
      setMenuOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        viaRef.current?.focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const runStatic = useCallback(
    async (question: string, route: ReturnType<typeof routeQuestion>, controller: AbortController, fallback: AskFallback | null) => {
      if (!route.supported) {
        setState({ status: "unsupported", question });
        return;
      }
      setState({ status: "loading", question, via: "static" });
      try {
        const envelope = await callMcpTool(route.tool, route.args, { signal: controller.signal });
        if (controller.signal.aborted) return;
        const answer = formatMcpResponse(route.tool, envelope, locale, question);
        setState({ status: "answer", question, answer, via: "static", tool: route.tool, fallback });
      } catch (error) {
        if (error instanceof McpClientError && error.code === "ABORTED") {
          return;
        }
        const code = error instanceof McpClientError ? (error.status ? `${error.code} · ${error.status}` : error.code) : "NETWORK";
        setState({ status: "error", question, code, via: "static" });
      }
    },
    [locale],
  );

  const executeQuestion = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      const question = trimmed || suggestions[0] || "";
      if (!question) return;

      setQuery(question);
      const route = routeQuestion(question, locale);
      const provider = getAskProvider(via) ?? getAskProvider(ASK_DEFAULT_PROVIDER)!;

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (provider.kind === "static") {
        await runStatic(question, route, controller, null);
        return;
      }

      setState({ status: "loading", question, via: provider.id });

      // Provider IA escolhido mas sem backend validado: fallback determinístico comunicado.
      const llmReady = ASK_LLM_ENABLED && ASK_LLM_ENDPOINT !== "" && provider.available;
      if (!llmReady) {
        await runStatic(question, route, controller, { from: provider.id, reason: "unavailable" });
        return;
      }

      try {
        const result = await askLlm({
          endpoint: ASK_LLM_ENDPOINT,
          question: question.slice(0, ASK_MAX_QUESTION_CHARS),
          locale,
          provider: provider.id,
          tool: route.supported ? route.tool : undefined,
          args: route.supported ? route.args : undefined,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const paragraphs = result.text
          .split(/\n{2,}/)
          .map((paragraph) => paragraph.trim())
          .filter(Boolean);
        setState({
          status: "answer",
          question,
          answer: { paragraphs, bullets: [], sources: result.sources },
          via: result.provider,
          tool: null,
          fallback: result.fallback ?? null,
        });
      } catch (error) {
        if (error instanceof AskLlmError && error.reason === "aborted") return;
        // Fallback nunca silencioso: o Static MCP responde e o aviso aparece na resposta.
        const reason: AskFallbackReason =
          error instanceof AskLlmError && error.reason !== "aborted" ? error.reason : "network";
        if (route.supported) {
          await runStatic(question, route, controller, { from: provider.id, reason });
          return;
        }
        setState({ status: "error", question, code: reason, via: provider.id });
      }
    },
    [locale, runStatic, suggestions, via],
  );

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void executeQuestion(query);
  }

  function handleShuffle() {
    setSuggestions((prev) => pickRandomSuggestions(questions, SUGGESTION_COUNT, prev));
  }

  function handleToggleDrawer() {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    setDrawerOpen((prev) => {
      const next = !prev;
      if (next) {
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reducedMotion) {
          setDrawerSettled(true);
        } else {
          settleTimerRef.current = window.setTimeout(() => {
            setDrawerSettled(true);
          }, 340);
        }
      } else {
        setDrawerSettled(false);
        setMenuOpen(false);
        notifyTyping(false);
      }
      return next;
    });
  }

  function handleDrawerTransitionEnd(event: React.TransitionEvent<HTMLDivElement>) {
    if (event.target !== panelRef.current || event.propertyName !== "grid-template-rows") return;
    if (drawerOpen) setDrawerSettled(true);
  }

  const isLoading = state.status === "loading";
  const selectedProvider = getAskProvider(via) ?? getAskProvider(ASK_DEFAULT_PROVIDER)!;
  const activeSub =
    via === "static"
      ? labels.sub
      : via === "deepseek"
        ? labels.subAiDeepseek.replace("{provider}", PROVIDER_SUB_NAMES[via] ?? via)
        : labels.subAi.replace("{provider}", PROVIDER_SUB_NAMES[via] ?? via);
  const fallbackReasonLabel = (reason: AskFallbackReason): string =>
    reason === "quota"
      ? labels.fallbackReasonQuota
      : reason === "timeout"
        ? labels.fallbackReasonTimeout
        : reason === "network"
          ? labels.fallbackReasonNetwork
          : labels.fallbackReasonUnavailable;

  return (
    <section
      id="ask"
      aria-labelledby="h-ask"
      className="pt-[clamp(28px,4.5vh,52px)] pb-[clamp(32px,5vh,56px)]"
    >
      <div className="grid grid-cols-1 items-stretch gap-[28px] min-[981px]:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] min-[981px]:gap-[clamp(28px,4vw,56px)]">
        <div className="flex min-w-0 flex-col justify-between gap-[18px]">
          <div className="min-w-0">
            <div className="flex items-center gap-3">
              <Image
                src="/images/caio-96.webp"
                alt={labels.photoAlt}
                width={44}
                height={44}
                decoding="async"
                className="block h-11 w-11 flex-none rounded-full border border-line-strong object-cover"
              />
              <p className="m-0 font-mono text-[13.5px] leading-[1.35]" aria-hidden="true">
                <span className="text-accent-text">caio@mcp:~$</span>{" "}
                <span className="text-ink-2">{labels.eyebrowCmd}</span>
              </p>
            </div>
            <h2
              id="h-ask"
              className="mt-3 mb-0 text-[clamp(22px,2.5vw,30px)] leading-[1.15] font-bold tracking-[-0.025em] text-ink"
            >
              {labels.title}
            </h2>
            <p className="mt-2.5 mb-0 w-[90%] text-[13.5px] leading-[1.58] text-pretty text-muted">
              {activeSub}
            </p>
          </div>
          <div className="flex items-center">
            <button
              type="button"
              id="ask-toggle"
              data-testid="ask-toggle"
              aria-expanded={drawerOpen}
              aria-controls="ask-panel"
              onClick={handleToggleDrawer}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border-0 bg-accent px-[18px] py-2 text-[13.5px] font-semibold whitespace-nowrap text-on-accent transition-opacity hover:opacity-88"
            >
              {drawerOpen ? labels.closeCta : labels.openCta}
            </button>
          </div>
        </div>

        <div className="flex items-stretch justify-start min-[981px]:justify-end">
          <div className="flex w-full flex-col justify-center border-l-2 border-ink pl-[22px] min-[981px]:h-full min-[981px]:max-w-[440px]">
            <p className="m-0 text-[13.5px] leading-[1.6] text-muted">{labels.aboutText}</p>
            <p className="mt-[22px] mb-0 font-mono text-[11.5px] text-muted">
              <span>[</span>{" "}
              <span>{labels.contactLabel}</span>{" "}
              {contact.email && (
                <>
                  <a
                    href={contact.email.url}
                    className="text-ink no-underline hover:underline hover:decoration-accent hover:decoration-2"
                  >
                    {contact.email.handle}
                  </a>
                  <span className="mx-1.5">·</span>
                </>
              )}
              <a
                href={contact.github}
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink no-underline hover:underline hover:decoration-accent hover:decoration-2"
              >
                GitHub ↗
              </a>
              <span className="mx-1.5">·</span>
              <a
                href={contact.linkedin}
                target="_blank"
                rel="noopener noreferrer"
                className="text-ink no-underline hover:underline hover:decoration-accent hover:decoration-2"
              >
                LinkedIn ↗
              </a>{" "}
              <span>]</span>
            </p>
          </div>
        </div>
      </div>

      <div
        ref={panelRef}
        id="ask-panel"
        data-testid="ask-drawer"
        aria-hidden={!drawerOpen}
        inert={drawerOpen ? undefined : true}
        onTransitionEnd={handleDrawerTransitionEnd}
        className={`ask-drawer${drawerOpen ? " is-open" : ""}${drawerOpen && drawerSettled ? " is-settled" : ""}`}
      >
        <div className="ask-drawer-inner">
          <div>
            <form
              onSubmit={handleSubmit}
              onFocus={() => notifyTyping(true)}
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  notifyTyping(false);
                }
              }}
              className="mt-0 mb-3.5 flex w-full flex-col items-stretch gap-2.5 sm:flex-row"
            >
        <div className="relative flex min-h-[52px] flex-1 items-center gap-2.5 rounded-full border border-line-strong bg-surface pr-2 pl-4 transition-colors focus-within:border-focus has-[#ask-input:focus-visible]:outline-2 has-[#ask-input:focus-visible]:outline-offset-[3px] has-[#ask-input:focus-visible]:outline-focus sm:pl-5">
          <label htmlFor="ask-input" className="flex-none font-mono text-sm whitespace-nowrap text-accent-text select-none">
            caio@wsl:~$
          </label>
          <input
            id="ask-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            maxLength={ASK_MAX_QUESTION_CHARS}
            placeholder={labels.placeholder}
            aria-describedby="ask-hint"
            className="h-full min-w-0 flex-1 border-0 bg-transparent text-[15.5px] text-ink outline-none placeholder:text-faint"
          />
          <div className="relative flex-none">
            <button
              ref={viaRef}
              type="button"
              data-testid="ask-via-trigger"
              onClick={() => setMenuOpen((open) => !open)}
              aria-expanded={menuOpen}
              aria-controls="ask-provider-menu"
              aria-label={`${labels.viaAriaPrefix} ${PROVIDER_NAMES[via]}, --via=${via}`}
              className="inline-flex cursor-pointer flex-none items-center gap-1.5 rounded-full border border-line-strong bg-stripe px-2.5 py-[7px] font-mono text-[12px] leading-none whitespace-nowrap text-ink-2 transition-colors hover:border-accent-line hover:text-ink aria-expanded:border-accent-line aria-expanded:bg-surface aria-expanded:text-ink"
            >
              <span aria-hidden="true" className="max-[720px]:hidden">
                <span className="text-faint">--via=</span>
                <span>{via}</span>
              </span>
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  via === "static"
                    ? "invisible"
                    : selectedProvider.available
                      ? "bg-accent-text"
                      : "bg-demo"
                }`}
              />
              <ChevronIcon open={menuOpen} />
            </button>

            <div ref={menuRef} id="ask-provider-menu" data-testid="ask-provider-menu" className={menuOpen ? MENU_OPEN : MENU_HIDDEN}>
              <div aria-hidden="true" className="flex items-center justify-between border-b border-line px-4 py-2.5 font-mono text-[11.5px] text-faint">
                <span>{labels.viaMenuLabel}</span>
                <span>
                  <kbd className="rounded-md border border-line-strong px-[5px] py-px text-[10px]">↑↓</kbd>{" "}
                  <kbd className="rounded-md border border-line-strong px-[5px] py-px text-[10px]">esc</kbd>
                </span>
              </div>
              <div role="listbox" aria-label={labels.viaMenuLabel}>
                {ASK_PROVIDERS.map((provider, index) => (
                  <Fragment key={provider.id}>
                    {index === 1 && (
                      <div
                        role="presentation"
                        className="border-b border-line bg-stripe px-4 pt-[7px] pb-[5px] font-mono text-[11px] text-faint"
                      >
                        {labels.viaAiDivider}
                      </div>
                    )}
                    <button
                      type="button"
                      role="option"
                      aria-selected={via === provider.id}
                      aria-disabled={provider.available ? undefined : true}
                      data-testid={`ask-provider-${provider.id}`}
                      onClick={() => selectOption(provider)}
                      onKeyDown={(event) => handleOptionKeyDown(event, index, provider)}
                      className={`${OPTION_BASE} ${provider.available ? "" : "cursor-not-allowed hover:bg-transparent"}`}
                    >
                      <span
                        className={`grid h-[30px] w-[30px] flex-none place-items-center rounded-[9px] border border-line-strong ${
                          via === provider.id ? "border-accent-line text-accent-text" : "text-ink"
                        } ${provider.available ? "" : "text-faint"}`}
                      >
                        <ProviderIcon id={provider.id} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`flex items-center gap-1.5 text-[13.5px] font-semibold ${provider.available ? "text-ink" : "text-faint"}`}>
                          {PROVIDER_NAMES[provider.id]}
                          {PROVIDER_VENDORS[provider.id] && (
                            <span className="font-mono text-[10.5px] font-normal text-faint">{PROVIDER_VENDORS[provider.id]}</span>
                          )}
                          {provider.kind === "static" && (
                            <span className="rounded-md border border-line-strong px-1.5 py-px font-mono text-[10.5px] font-normal text-faint">
                              {labels.viaStaticBadge}
                            </span>
                          )}
                        </span>
                        <span className="block text-[12px] leading-[1.4] text-faint">
                          {provider.kind === "static"
                            ? labels.viaStaticDesc
                            : provider.id === "deepseek"
                              ? labels.viaDeepseekDesc
                              : labels.viaLlmDesc}
                        </span>
                      </span>
                      {!provider.available && (
                        <span className="flex-none rounded-md border border-dashed border-demo px-[7px] py-0.5 font-mono text-[10.5px] font-semibold tracking-wider whitespace-nowrap text-demo">
                          {labels.viaUnavailableBadge}
                        </span>
                      )}
                      <span aria-hidden="true" className="w-4 flex-none text-accent-text">
                        {via === provider.id && <CheckIcon />}
                      </span>
                    </button>
                  </Fragment>
                ))}
              </div>
              <p className="border-t border-line px-4 pt-[9px] pb-[11px] text-[11.5px] leading-[1.5] text-faint">
                {labels.viaMenuFoot}
              </p>
            </div>
          </div>
        </div>
        <button
          type="submit"
          disabled={isLoading}
          className="min-h-12 cursor-pointer rounded-full bg-btn px-7 text-[15px] font-semibold text-btn-ink transition-opacity hover:opacity-90 disabled:cursor-progress disabled:opacity-55 sm:min-h-[52px]"
        >
          {labels.button}
        </button>
      </form>
      <p id="ask-hint" className="sr-only">
        {labels.srHint}
      </p>

      <div className="flex w-full flex-wrap items-center gap-2" role="group" aria-label={labels.suggestionsGroup}>
        <span className="mr-1 text-[13px] text-faint">{labels.suggestionsLabel}</span>
        {suggestions.map((q) => (
          <button
            key={q}
            type="button"
            onClick={() => void executeQuestion(q)}
            className="min-h-9 cursor-pointer rounded-full border border-line-strong bg-transparent px-3.5 py-2 text-left font-mono text-[13px] leading-[1.3] text-ink-2 transition-colors hover:border-accent-line hover:text-accent-text"
          >
            {q}
          </button>
        ))}
        <button
          type="button"
          onClick={handleShuffle}
          className="min-h-9 cursor-pointer border-0 bg-transparent px-2 text-[13px] text-muted underline underline-offset-4 transition-colors hover:text-accent-text"
        >
          {labels.shuffle}
        </button>
      </div>

      {state.status === "loading" && (
        <div
          data-testid="ask-output-loading"
          aria-live="polite"
          className="mt-5 w-full overflow-hidden rounded-[14px] border border-line bg-stripe"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2 font-mono text-xs text-faint">
            <span>{labels.sessionLabel}</span>
            <span>
              {state.via === "static"
                ? "mcp.caiobarilli.workers.dev"
                : `${labels.viaOutputAiPrefix} ${state.via}`}
            </span>
          </div>
          <div className="px-5 py-4.5 font-mono text-[14.5px] leading-[1.65] text-ink-2">
            <span>{labels.loading}</span>
            <span
              aria-hidden="true"
              className="ml-1 inline-block h-[1.05em] w-[0.62em] bg-accent-text align-text-bottom animate-mcp-blink"
            />
          </div>
        </div>
      )}

      {state.status === "answer" && (
        <div
          data-testid="ask-output-answer"
          aria-live="polite"
          className="mt-5 w-full overflow-hidden rounded-[14px] border border-line bg-stripe"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2 font-mono text-xs text-faint">
            <span>{labels.sessionLabel}</span>
            <span>
              {state.via === "static"
                ? `mcp · ${state.tool}`
                : `${labels.viaOutputAiPrefix} ${state.via}`}
            </span>
          </div>
          <div className="space-y-3 px-5 pt-4.5 pb-4 text-[14.5px] leading-[1.65] text-ink-2">
            {state.answer.paragraphs.map((paragraph, index) => (
              <p key={index}>{paragraph}</p>
            ))}
            {state.answer.bullets.length > 0 && (
              <ul className="space-y-1.5 pl-4 font-mono text-[13px] leading-[1.6] text-ink-2">
                {state.answer.bullets.map((bullet, index) => (
                  <li key={index} className="list-disc marker:text-accent-text">
                    {bullet}
                  </li>
                ))}
              </ul>
            )}
          </div>
          {state.fallback && (
            <p
              data-testid="ask-fallback"
              aria-live="polite"
              className="mx-5 mb-3.5 rounded-[10px] border border-dashed border-demo px-3 py-[9px] font-mono text-[12.5px] leading-[1.5] text-demo"
            >
              {labels.fallbackLine
                .replace("{provider}", state.fallback.from)
                .replace("{reason}", fallbackReasonLabel(state.fallback.reason))}
            </p>
          )}
          {state.answer.sources.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-line px-5 py-3 font-mono text-xs text-faint">
              <span>
                {labels.sourcePrefix}{" "}
                {state.via === "static" ? state.tool : `${labels.viaOutputAiPrefix} ${state.via}`}
              </span>
              {state.answer.sources.map((src, index) => (
                <span key={`${src.label}-${index}`} className="inline-flex items-center gap-2">
                  <span aria-hidden="true">·</span>
                  <span className="text-accent-text">{src.label}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {state.status === "unsupported" && (
        <div
          data-testid="ask-output-unsupported"
          aria-live="polite"
          className="mt-5 w-full overflow-hidden rounded-[14px] border border-line-strong bg-stripe"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2 font-mono text-xs text-faint">
            <span>{labels.sessionLabel}</span>
            <span>router · unsupported</span>
          </div>
          <div className="space-y-2 px-5 py-4.5 text-[14.5px] leading-[1.6] text-ink-2">
            <p className="font-mono text-sm font-medium text-ink">{labels.unsupportedTitle}</p>
            <p className="text-muted">{labels.unsupportedBody}</p>
          </div>
        </div>
      )}

      {state.status === "error" && (
        <div
          data-testid="ask-output-error"
          aria-live="assertive"
          className="mt-5 w-full overflow-hidden rounded-[14px] border border-error bg-stripe"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2 font-mono text-xs text-faint">
            <span>caio@mcp</span>
            <span>{state.code}</span>
          </div>
          <div className="px-5 py-4.5">
            <p className="font-mono text-sm text-error">
              {state.via === "static" ? labels.errorTitle : labels.aiErrorTitle}
            </p>
            <p className="mt-2 mb-3.5 text-[13.5px] leading-[1.55] text-muted">
              {state.via === "static" ? labels.errorBody : labels.aiErrorBody}
            </p>
            <button
              type="button"
              onClick={() => void executeQuestion(state.question)}
              className="min-h-10 cursor-pointer rounded-full border border-line-strong bg-transparent px-4 py-2 text-[13.5px] text-ink transition-colors hover:border-accent-line hover:text-accent-text"
            >
              {labels.retry}
            </button>
          </div>
        </div>
      )}

      <div className="mt-7 grid w-full grid-cols-1 gap-px overflow-hidden rounded-[14px] border border-line bg-line sm:grid-cols-2">
        <div className="bg-surface px-4.5 py-4">
          <h3 className="mb-2 font-mono text-[13px] font-semibold text-ink">{labels.card1Question}</h3>
          <p className="text-[13.5px] leading-[1.55] text-muted">{labels.card1Answer}</p>
        </div>
        <div className="bg-surface px-4.5 py-4">
          <h3 className="mb-2 font-mono text-[13px] font-semibold text-ink">{labels.card2Question}</h3>
          <p className="text-[13.5px] leading-[1.55] text-muted">{labels.card2Answer}</p>
        </div>
      </div>
          </div>
        </div>
      </div>
    </section>
  );
}
