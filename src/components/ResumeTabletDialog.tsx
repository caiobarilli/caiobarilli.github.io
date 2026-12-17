"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

export type ResumeTabId = "summary" | "experience" | "education";

export type ResumeExperienceItem = {
  period: string;
  role: string;
  companyName: string;
  companyUrl: string;
  kind: string;
  summary?: string;
  highlights?: string[];
  keys: string[];
};

export type ResumeEarlierItem = {
  role: string;
  company?: string;
  period: string;
  note?: string;
};

export type ResumeEducationItem = {
  period: string;
  title: string;
  school: string;
  status?: string;
};

export type ResumeCourseItem = {
  name: string;
  url: string;
  issuer?: string;
  date?: string;
  linkLabel: string;
};

export type ResumeContactLink = {
  label: string;
  handle: string;
  url: string;
};

export type ResumeTabletData = {
  name: string;
  role: string;
  location?: string;
  summary: string;
  skills: string[];
  contacts: ResumeContactLink[];
  experience: ResumeExperienceItem[];
  earlierExperience: ResumeEarlierItem[];
  education: ResumeEducationItem[];
  courses: ResumeCourseItem[];
};

export type ResumeTabletLabels = {
  dialogAria: string;
  close: string;
  tabsAria: string;
  summaryTab: string;
  skillsTitle: string;
  experienceTab: string;
  earlierTitle: string;
  educationTab: string;
  coursesTitle: string;
};

type Props = {
  open: boolean;
  openSeq: number;
  onClose: (seq: number) => void;
  data: ResumeTabletData;
  labels: ResumeTabletLabels;
};

const TAB_ORDER: readonly ResumeTabId[] = ["summary", "experience", "education"];

export function ResumeTabletDialog({ open, openSeq, onClose, data, labels }: Props) {
  const uid = useId().replace(/:/g, "");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const activeSeqRef = useRef<number>(0);
  const tabRefs = useRef<Record<ResumeTabId, HTMLButtonElement | null>>({
    summary: null,
    experience: null,
    education: null,
  });

  const [activeTab, setActiveTab] = useState<ResumeTabId>("summary");

  const closeDialog = () => {
    const seq = activeSeqRef.current;
    const el = dialogRef.current;
    if (el?.open) {
      el.close();
    }
    onClose(seq);
  };

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;

    if (open) {
      activeSeqRef.current = openSeq;
      if (!el.open) {
        el.showModal();
      }
      const prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      closeBtnRef.current?.focus({ preventScroll: true });

      return () => {
        document.body.style.overflow = prevOverflow;
      };
    } else if (el.open) {
      el.close();
    }
  }, [open, openSeq]);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    const handleCancel = (e: Event) => {
      e.preventDefault();
      const seq = activeSeqRef.current;
      if (el.open) {
        el.close();
      }
      onClose(seq);
    };
    const handleClose = () => {
      if (!el.open) {
        onClose(activeSeqRef.current);
      }
    };
    el.addEventListener("cancel", handleCancel);
    el.addEventListener("close", handleClose);
    return () => {
      el.removeEventListener("cancel", handleCancel);
      el.removeEventListener("close", handleClose);
    };
  }, [onClose]);

  const selectTab = (tab: ResumeTabId) => {
    setActiveTab(tab);
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, current: ResumeTabId) => {
    const idx = TAB_ORDER.indexOf(current);
    let next: ResumeTabId | null = null;
    if (e.key === "ArrowRight") {
      next = TAB_ORDER[(idx + 1) % TAB_ORDER.length] ?? null;
    } else if (e.key === "ArrowLeft") {
      next = TAB_ORDER[(idx - 1 + TAB_ORDER.length) % TAB_ORDER.length] ?? null;
    } else if (e.key === "Home") {
      next = TAB_ORDER[0] ?? null;
    } else if (e.key === "End") {
      next = TAB_ORDER[TAB_ORDER.length - 1] ?? null;
    }
    if (!next) return;
    e.preventDefault();
    selectTab(next);
    tabRefs.current[next]?.focus();
  };

  const tabLabels: Record<ResumeTabId, string> = {
    summary: labels.summaryTab,
    experience: labels.experienceTab,
    education: labels.educationTab,
  };

  const titleId = `${uid}-tablet-title`;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={open ? titleId : undefined}
      aria-label={!open ? labels.dialogAria : undefined}
      data-testid="resume-tablet-dialog"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          closeDialog();
        }
      }}
      className="tablet-dialog m-auto max-h-none max-w-none overflow-visible bg-transparent p-2.5 text-ink sm:p-5"
    >
      {open && (
        <div className="relative flex h-[min(86dvh,740px)] w-[calc(100vw-20px)] flex-col rounded-[24px] border border-line-strong bg-ink p-2.5 shadow-2xl min-[721px]:h-[min(620px,84vh)] min-[721px]:w-[min(860px,92vw)] min-[721px]:rounded-[28px] min-[721px]:p-3.5">
          {/* Minimalist tablet camera dot */}
          <span
            aria-hidden="true"
            className="pointer-events-none mx-auto mb-1.5 block size-1.5 rounded-full bg-faint/50 min-[721px]:mb-2"
          />

          {/* Tablet screen */}
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[16px] border border-line bg-bg text-ink min-[721px]:rounded-[18px]">
            {/* Top header bar */}
            <header className="flex items-start justify-between gap-3 border-b border-line bg-surface px-4 pt-3.5 pb-3 sm:px-6 sm:pt-4 sm:pb-3.5">
              <div className="min-w-0">
                <h2
                  id={titleId}
                  className="m-0 text-[20px] leading-[1.15] font-bold tracking-[-0.02em] text-ink sm:text-[22px]"
                >
                  {data.name}
                </h2>
                <p className="mt-1 font-mono text-xs leading-[1.4] font-medium text-accent-text sm:text-[13px]">
                  {data.role}
                </p>
              </div>
              <button
                ref={closeBtnRef}
                type="button"
                aria-label={labels.close}
                onClick={closeDialog}
                className="-mt-1 -mr-1.5 flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-transparent text-xl leading-none text-muted transition-colors hover:border-line hover:bg-bg hover:text-ink"
              >
                ×
              </button>
            </header>

            {/* Tab navigation */}
            <div
              role="tablist"
              aria-label={labels.tabsAria}
              className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-surface px-3 sm:px-6"
            >
              {TAB_ORDER.map((tab) => {
                const isSelected = activeTab === tab;
                return (
                  <button
                    key={tab}
                    ref={(el) => {
                      tabRefs.current[tab] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`${uid}-tab-${tab}`}
                    aria-selected={isSelected}
                    aria-controls={`${uid}-panel-${tab}`}
                    tabIndex={isSelected ? 0 : -1}
                    onClick={() => selectTab(tab)}
                    onKeyDown={(e) => handleTabKeyDown(e, tab)}
                    className={`relative flex min-h-11 shrink-0 cursor-pointer items-center px-3.5 font-mono text-[13px] font-medium whitespace-nowrap transition-colors ${
                      isSelected
                        ? "text-ink after:absolute after:inset-x-2 after:bottom-0 after:h-[2px] after:rounded-full after:bg-accent-text"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    {tabLabels[tab]}
                  </button>
                );
              })}
            </div>

            {/* Scrollable tabpanel body */}
            <div
              ref={bodyRef}
              role="tabpanel"
              id={`${uid}-panel-${activeTab}`}
              aria-labelledby={`${uid}-tab-${activeTab}`}
              tabIndex={0}
              className="garden-balloon-body min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-6"
            >
              {activeTab === "summary" && (
                <div className="space-y-6">
                  <div>
                    <h3 className="m-0 font-mono text-xs font-medium tracking-[0.04em] text-muted uppercase">
                      {labels.summaryTab}
                    </h3>
                    <p className="mt-2.5 max-w-[68ch] text-[15px] leading-[1.65] text-pretty text-ink-2">
                      {data.summary}
                    </p>
                    {data.location && (
                      <p className="mt-3 font-mono text-xs leading-[1.55] text-muted">
                        {data.location}
                      </p>
                    )}
                  </div>

                  {data.skills.length > 0 && (
                    <div className="border-t border-line pt-5">
                      <h3 className="m-0 font-mono text-xs font-medium tracking-[0.04em] text-muted uppercase">
                        {labels.skillsTitle}
                      </h3>
                      <ul className="mt-3 flex flex-wrap gap-1.5">
                        {data.skills.map((skill) => (
                          <li
                            key={skill}
                            className="rounded-full border border-line-strong bg-surface px-3 py-1 font-mono text-xs font-medium text-ink"
                          >
                            {skill}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {data.contacts.length > 0 && (
                    <div className="border-t border-line pt-5">
                      <ul className="flex flex-wrap gap-x-5 gap-y-1">
                        {data.contacts.map((c) => (
                          <li key={c.label}>
                            <a
                              href={c.url}
                              target={c.url.startsWith("http") ? "_blank" : undefined}
                              rel={c.url.startsWith("http") ? "noopener noreferrer" : undefined}
                              className="inline-flex min-h-11 items-center gap-1.5 font-mono text-xs font-medium text-ink underline decoration-line-strong underline-offset-4 hover:text-accent-text"
                            >
                              <span className="text-muted">{c.label}:</span>
                              <span>{c.handle}</span>
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {activeTab === "experience" && (
                <div className="space-y-7">
                  <ol className="space-y-6 border-l border-line-strong pl-5">
                    {data.experience.map((e) => (
                      <li key={`${e.companyName}-${e.period}`} className="relative">
                        <span
                          aria-hidden="true"
                          className="absolute top-1.5 -left-[25px] size-2.5 rounded-full border-2 border-accent-text bg-bg"
                        />
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                          <h3 className="m-0 text-[17px] leading-[1.25] font-semibold tracking-[-0.015em] text-ink">
                            {e.role}
                          </h3>
                          <span className="font-mono text-xs font-medium text-accent-text">
                            {e.period}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-muted">
                          <a
                            href={e.companyUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-11 items-center font-medium text-ink underline decoration-line-strong underline-offset-4 hover:text-accent-text"
                          >
                            {e.companyName} ↗
                          </a>
                          {" · "}
                          {e.kind}
                        </div>
                        {e.summary && (
                          <p className="mt-1 text-[14.5px] leading-[1.6] text-pretty text-ink-2">
                            {e.summary}
                          </p>
                        )}
                        {e.highlights && e.highlights.length > 0 && (
                          <ul className="mt-2 list-disc space-y-1 pl-5 text-[14px] leading-[1.55] text-ink-2 marker:text-accent-text">
                            {e.highlights.map((h) => (
                              <li key={h}>{h}</li>
                            ))}
                          </ul>
                        )}
                        {e.keys.length > 0 && (
                          <ul className="mt-2.5 flex flex-wrap gap-1.5">
                            {e.keys.map((k) => (
                              <li
                                key={k}
                                className="rounded-full border border-line-strong bg-surface px-2.5 py-0.5 font-mono text-[11.5px] font-medium text-ink"
                              >
                                {k}
                              </li>
                            ))}
                          </ul>
                        )}
                      </li>
                    ))}
                  </ol>

                  {data.earlierExperience.length > 0 && (
                    <section className="border-t border-line pt-5">
                      <h3 className="m-0 font-mono text-xs font-medium tracking-[0.04em] text-muted uppercase">
                        {labels.earlierTitle}
                      </h3>
                      <ul className="mt-3 divide-y divide-line">
                        {data.earlierExperience.map((e) => (
                          <li key={`${e.company ?? ""}-${e.period}-${e.role}`} className="py-3 first:pt-1">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
                              <span className="text-[14.5px] font-semibold text-ink">
                                {e.role}
                                {e.company && (
                                  <span className="font-normal text-ink-2"> · {e.company}</span>
                                )}
                              </span>
                              <span className="font-mono text-xs font-medium text-accent-text">
                                {e.period}
                              </span>
                            </div>
                            {e.note && (
                              <p className="mt-1 text-[13.5px] leading-[1.5] text-muted">{e.note}</p>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </div>
              )}

              {activeTab === "education" && (
                <div className="space-y-7">
                  <section>
                    <h3 className="m-0 font-mono text-xs font-medium tracking-[0.04em] text-muted uppercase">
                      {labels.educationTab}
                    </h3>
                    <ul className="mt-3 divide-y divide-line">
                      {data.education.map((ed) => (
                        <li key={`${ed.school}-${ed.period}`} className="py-3.5 first:pt-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                            <span className="text-[15.5px] font-semibold text-ink">{ed.title}</span>
                            <span className="font-mono text-xs font-medium text-accent-text">
                              {ed.period}
                            </span>
                          </div>
                          <div className="mt-1 font-mono text-xs text-muted">
                            {ed.school}
                            {ed.status && ` · ${ed.status}`}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>

                  {data.courses.length > 0 && (
                    <section className="border-t border-line pt-5">
                      <h3 className="m-0 font-mono text-xs font-medium tracking-[0.04em] text-muted uppercase">
                        {labels.coursesTitle}
                      </h3>
                      <ul className="mt-3 divide-y divide-line">
                        {data.courses.map((c) => (
                          <li
                            key={c.url}
                            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 first:pt-1"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-[14.5px] font-semibold text-ink">{c.name}</div>
                              <div className="mt-0.5 font-mono text-xs text-muted">
                                {c.date ?? "—"}
                                {c.issuer && ` · ${c.issuer}`}
                              </div>
                            </div>
                            <a
                              href={c.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex min-h-11 shrink-0 items-center font-mono text-xs font-medium text-muted hover:text-accent-text"
                            >
                              {c.linkLabel}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </dialog>
  );
}
