/** "overview" = no section open; the others are the four sections on the vape. */
export type FocusKey = "overview" | "lung" | "relapse" | "cohort" | "runout";
export type SectionKey = Exclude<FocusKey, "overview">;

export interface SectionMeta {
  key: SectionKey;
  n: string;
  label: string;
  short: string;
  blurb: string;
}

/** Display order: 01 Vape life · 02 Craving times · 03 Lung health · 04 You vs. others */
export const SECTIONS: SectionMeta[] = [
  { key: "runout", n: "01", label: "Vape life", short: "Vape life", blurb: "How many puffs are left, and how long this vape will last." },
  { key: "relapse", n: "02", label: "Craving times", short: "Cravings", blurb: "The times of day you usually vape the most." },
  { key: "lung", n: "03", label: "Lung health", short: "Lungs", blurb: "How much your vaping may be hurting your lungs." },
  { key: "cohort", n: "04", label: "You vs. others", short: "Compare", blurb: "Your successful days, and how much you vape compared to 10,000 other people." },
];

export const sectionMeta = (k: SectionKey) => SECTIONS.find((s) => s.key === k)!;

/** Friendly aliases for deep links: ?section=life|cravings|lungs|compare */
export const SECTION_ALIAS: Record<string, SectionKey> = {
  runout: "runout",
  life: "runout",
  battery: "runout",
  relapse: "relapse",
  cravings: "relapse",
  lung: "lung",
  lungs: "lung",
  cohort: "cohort",
  compare: "cohort",
};
