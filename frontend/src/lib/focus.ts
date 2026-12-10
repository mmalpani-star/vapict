export type FocusKey = "overview" | "lung" | "relapse" | "runout" | "cohort" | "news";

export const FOCUS_LABEL: Record<FocusKey, string> = {
  overview: "Overview · ¾ front",
  lung: "01 Lung impact · macro on airway",
  relapse: "02 Craving windows · side profile",
  runout: "03 Run-out · top-down tilt",
  cohort: "04 Cohort rank · isometric",
  news: "05 Evidence · low hero",
};

/** Plain-English copy used by the Guide drawer and inline module banners. */
export const GUIDE = {
  overview:
    "Vapict connects to a smart Bluetooth vape and automatically records every puff: how long it lasts, how strong it is and when it happens. It turns those habits into five simple readouts that warn you before a craving hits and show how the health damage is adding up.",
  lung: "Shows an estimate of how much your vaping habit reduces your lung efficiency compared to a non-vaper, plus the main habit causing it (like taking extra-long puffs or high nicotine).",
  relapse:
    "Learns your daily routine and highlights the two times of day you are most likely to binge-vape, so you can prepare ahead of time.",
  runout:
    "Predicts the exact time your battery or pod will run empty, factoring in your upcoming craving spikes rather than assuming you puff at the same speed all day.",
  cohort:
    "Compares your daily puff count against 10,000 other vapers to show how heavy your usage is (for example, 'Top 10%' means you vape more than 90% of users).",
  news: "Picks one real medical study or health alert each day that directly matches your personal vaping habit (like late-night puffing hurting deep sleep).",
  demo: "The buttons on the 3D stage are a live simulator. They send the same Bluetooth packets a real device would, so you can watch all five readouts recalculate when the user takes a puff, has a craving binge, or skips ahead through the day.",
} as const;
