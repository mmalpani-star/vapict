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

/** Display order: 01 Lungs · 02 Cravings · 03 You vs. others · 04 Battery & pod */
export const SECTIONS: SectionMeta[] = [
  { key: "lung", n: "01", label: "Lung health", short: "Lungs", blurb: "How much your vaping may be hurting your lungs." },
  { key: "relapse", n: "02", label: "Craving times", short: "Cravings", blurb: "The times of day you usually vape the most." },
  { key: "cohort", n: "03", label: "You vs. others", short: "Compare", blurb: "How much you vape compared to 10,000 other people who vape." },
  { key: "runout", n: "04", label: "Battery & pod", short: "Battery", blurb: "When your vape will run out, based on how you actually use it." },
];

export const sectionMeta = (k: SectionKey) => SECTIONS.find((s) => s.key === k)!;

/** Friendly aliases for deep links: ?section=lungs|cravings|compare|battery */
export const SECTION_ALIAS: Record<string, SectionKey> = {
  lung: "lung",
  lungs: "lung",
  relapse: "relapse",
  cravings: "relapse",
  cohort: "cohort",
  compare: "cohort",
  runout: "runout",
  battery: "runout",
};

/** Plain-English copy for the guide tour. */
export const GUIDE = {
  overview:
    "Vapict connects to your vape and keeps track of every puff for you. Tap the labels on the vape to see how it's affecting your lungs, when you crave it most, how you compare to others, and when it will run out.",
  lung: "An estimate of how much your vaping is hurting your lungs compared to someone who doesn't vape, and which of your habits cause it most.",
  relapse: "Vapict learns your daily routine and shows the two times of day you usually vape the most, so you can plan ahead.",
  cohort: "Shows how much you vape compared to 10,000 other people who vape. 'More than 90 out of 100' means you're one of the heaviest users.",
  runout:
    "Tells you when your battery or pod will run out. It knows you vape more at certain times of day, so it's more accurate than a simple guess.",
  demo: "These buttons pretend to be a real vape so you can try it out. Take a puff, do a binge, or skip ahead in time, and watch the numbers change.",
} as const;
