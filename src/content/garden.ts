export type GardenItemRef = {
  ft: number;
  fb: number;
  fl: number;
  fr: number;
};

export type GardenItemMarker = {
  mx: number;
  my: number;
};

export type GardenItem = {
  id: string;
  img: string;
  shelf: "top" | "bottom";
  x: number;
  mobileX?: number;
  h: number;
  dy?: number;
  ref: GardenItemRef;
  ar: number;
  potFrac?: number;
  marker?: GardenItemMarker;
  kind?: "plant" | "tablet";
  decorative?: boolean;
  hideOnMobile?: boolean;
};

export type GardenBreakpoint = {
  min: number;
  aspect: number;
  scale: number;
  shelfSpread: number;
};

export const GARDEN_SHELF_LAYOUT = {
  SHELF1: 0.4145,
  SHELF2: 0.7887,
  SHELF_L: 0.036,
  SHELF_W: 0.934,
  DESKTOP_ASPECT: 2.177,
} as const;

export const GARDEN_SHELF_IMG = "/images/garden/shelf.webp";
export const GARDEN_MARKER_IMG = "/images/garden/marker.webp";

export const GARDEN_BREAKPOINTS: GardenBreakpoint[] = [
  { min: 1100, aspect: 2.177, scale: 1, shelfSpread: 1 },
  { min: 760, aspect: 1.85, scale: 1, shelfSpread: 1 },
  { min: 480, aspect: 1.55, scale: 1.08, shelfSpread: 1 },
  { min: 0, aspect: 1.3, scale: 1.16, shelfSpread: 1 },
];

export const GARDEN_ITEMS: GardenItem[] = [
  {
    id: "lavanda",
    img: "/images/garden/plant-3.webp",
    shelf: "top",
    x: 10.44,
    h: 194,
    ref: { ft: 0.094, fb: 0.925, fl: 0.15, fr: 0.833 },
    ar: 0.75,
    marker: { mx: 0.5, my: 0.25 },
  },
  {
    id: "girassol",
    img: "/images/garden/plant-4.webp",
    shelf: "top",
    x: 23,
    h: 216,
    ref: { ft: 0.144, fb: 0.9, fl: 0.208, fr: 0.792 },
    ar: 0.75,
    marker: { mx: 0.5, my: 0.12 },
  },
  {
    id: "rosa",
    img: "/images/garden/plant-5.webp",
    shelf: "top",
    x: 37,
    h: 192,
    ref: { ft: 0.144, fb: 0.925, fl: 0.133, fr: 0.867 },
    ar: 0.75,
    marker: { mx: 0.5, my: 0.3 },
  },
  {
    id: "orquidea",
    img: "/images/garden/plant-6.webp",
    shelf: "top",
    x: 52,
    h: 218,
    ref: { ft: 0.15, fb: 0.912, fl: 0.075, fr: 0.95 },
    ar: 0.75,
    marker: { mx: 0.5, my: 0.3 },
  },
  {
    id: "tomate",
    img: "/images/garden/plant-7.webp",
    shelf: "top",
    x: 66,
    h: 185,
    ref: { ft: 0.081, fb: 0.944, fl: 0.117, fr: 0.892 },
    ar: 0.75,
    marker: { mx: 0.5, my: 0.55 },
  },
  {
    id: "coleus",
    img: "/images/garden/plant-8.webp",
    shelf: "top",
    x: 78,
    h: 152,
    ref: { ft: 0.169, fb: 0.906, fl: 0.117, fr: 0.908 },
    ar: 0.75,
    marker: { mx: 0.5, my: 0.35 },
  },
  {
    id: "bromelia",
    img: "/images/garden/plant-16.webp",
    shelf: "top",
    x: 89,
    h: 115,
    dy: -0.04,
    ref: { ft: 0.169, fb: 0.906, fl: 0.117, fr: 0.908 },
    ar: 0.75,
    marker: { mx: 0.5, my: 0.35 },
  },
  {
    id: "morango",
    img: "/images/garden/plant-9.webp",
    shelf: "bottom",
    x: 10.78,
    h: 132,
    ref: { ft: 0.244, fb: 0.9, fl: 0.083, fr: 0.908 },
    ar: 0.75,
    marker: { mx: 0.5, my: 0.55 },
  },
  {
    id: "bordo",
    img: "/images/garden/plant-10.webp",
    shelf: "bottom",
    x: 22.5,
    mobileX: 22.2,
    h: 160,
    ref: { ft: 0.225, fb: 0.856, fl: 0.117, fr: 0.875 },
    ar: 0.75,
    marker: { mx: 0.5, my: 0.3 },
  },
  {
    id: "piteco",
    img: "/images/garden/obj-piteco-gold.webp",
    shelf: "bottom",
    x: 33,
    mobileX: 33.6,
    h: 185,
    dy: 0.04,
    ref: { ft: 0, fb: 1, fl: 0, fr: 1 },
    ar: 0.75,
    decorative: true,
  },
  {
    id: "monstera",
    img: "/images/garden/plant-11.webp",
    shelf: "bottom",
    x: 43,
    mobileX: 45,
    h: 174,
    ref: { ft: 0.119, fb: 0.894, fl: 0.067, fr: 0.95 },
    ar: 0.75,
    marker: { mx: 0.5, my: 0.3 },
  },
  {
    id: "oregano",
    img: "/images/garden/plant-12.webp",
    shelf: "bottom",
    x: 54,
    mobileX: 56.4,
    h: 125,
    ref: { ft: 0.142, fb: 0.9, fl: 0.183, fr: 0.808 },
    ar: 1,
    marker: { mx: 0.5, my: 0.35 },
  },
  {
    id: "salvia",
    img: "/images/garden/plant-13.webp",
    shelf: "bottom",
    x: 63,
    mobileX: 67.8,
    h: 145,
    ref: { ft: 0.15, fb: 0.917, fl: 0.233, fr: 0.817 },
    ar: 1,
    marker: { mx: 0.5, my: 0.35 },
  },
  {
    id: "espada",
    img: "/images/garden/plant-14.webp",
    shelf: "bottom",
    x: 72,
    mobileX: 79.2,
    h: 185,
    ref: { ft: 0.144, fb: 0.95, fl: 0.217, fr: 0.842 },
    ar: 0.75,
    marker: { mx: 0.5, my: 0.45 },
  },
  {
    id: "tablet",
    img: "/images/garden/tablet.webp",
    shelf: "bottom",
    x: 81,
    h: 120.36,
    ref: { ft: 0.1, fb: 0.902, fl: 0.18, fr: 0.821 },
    ar: 1024 / 683,
    kind: "tablet",
    hideOnMobile: true,
  },
  {
    id: "jiboia",
    img: "/images/garden/plant-15.webp",
    shelf: "bottom",
    x: 90.7,
    h: 153,
    ref: { ft: 0.163, fb: 0.894, fl: 0.183, fr: 0.842 },
    ar: 0.75,
    potFrac: 0.54,
    marker: { mx: 0.42, my: 0.4 },
  },
];
