export const locales = ["en", "pt-br"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "en";

/** Text in both languages, keyed the way the content source stores it. */
export type Localized = { en: string; pt: string };

export type CategoryId = "all" | "php" | "devops" | "ai" | "ts";

export type Category = { id: CategoryId; en: string; pt: string };

export type Adr = { id: string; title: Localized; body: Localized };

export type Shot = { file: string; caption: Localized; alt: Localized };

export type Project = {
  slug: string;
  /** Same in both languages, or per language when the name is a description. */
  name: string | Localized;
  cats: Exclude<CategoryId, "all">[];
  main: boolean;
  repo: boolean;
  demo: boolean;
  /** Public product site, when the code itself is private. */
  site?: string;
  /** Course the project was built in. */
  course?: Course;
  /** Extra links shown with the repository (related repos, design files). */
  links?: { label: Localized; url: string }[];
  /** Big numbers shown under the header. */
  highlights?: Highlight[];
  /** Feature groups for the larger case studies. */
  features?: FeatureGroup[];
  tag: Localized;
  year: string;
  type: Localized;
  status: Localized;
  stack: string[];
  shot: string;
  desc: Localized;
  /** First-person note on what the author did, shown under the description (optional). */
  role?: Localized;
  problem: Localized;
  solution: Localized;
  adrs: Adr[];
  shots: Shot[];
};

/** A big number; per language when the format differs (e.g. "~2,000" in English, "~2.000" in Portuguese). */
export type Highlight = { value: string | Localized; label: Localized };

export type FeatureGroup = { title: Localized; items: Localized[] };

export type Article = { date: Localized; title: Localized; summary: Localized; url: string };

export type Experience = {
  period: Localized;
  role: Localized;
  company: { name: string; url: string };
  kind: Localized;
  /** Optional opening line, then the bullets. */
  summary?: Localized;
  highlights?: Localized[];
  keys: string[];
};

/** Older job, shown as one compact line. The company is empty for a group of short contracts. */
export type EarlierExperience = { role: Localized; company?: string | Localized; period: string; note?: Localized };

export type Education = { period: string; title: Localized; school: string | Localized; status?: Localized };

export type Course = {
  name: string | Localized;
  url: string;
  /** Platform or school that issued it. */
  issuer?: string;
  /** Completion date, already formatted per language. */
  date?: Localized;
  /** True when url points to a verifiable certificate, not just the course page. */
  certificate?: boolean;
  /** True when the course goes in the résumé PDF (the site lists all of them). */
  cv?: boolean;
};

export type Contact = { label: string; handle: string; url: string; pending: boolean };

export type Step = { n: string; title: string; body: string };

export type AskQuestion = { id: string; text: Localized };

export type GardenPlantContent = {
  id: string;
  n: string;
  name: Localized;
  subtitle: Localized;
  paragraphs: { en: string[]; pt: string[] };
};

/** UI strings; every locale must have the same keys (checked in tests). */
export type UiStrings = Record<string, string | Record<string, string> | Step[]>;

export type SiteContent = {
  ui: { en: UiStrings; pt: UiStrings };
  cats: Category[];
  stack: string[];
  projects: Project[];
  articles: Article[];
  experience: Experience[];
  earlierExperience: EarlierExperience[];
  contacts: Contact[];
  education: Education[];
  courses: Course[];
  askQuestions: AskQuestion[];
  gardenPlants: GardenPlantContent[];
};
