export interface Driver {
  feature: string;
  label: string;
  value: string;
  contribution_pct: number;
  share: number;
}

export interface LungCard {
  loss_pct: number;
  headline: string;
  reason: string;
  drivers: Driver[];
  cohort_median_loss_pct: number;
  daily_puffs: number;
  avg_puff_duration_ms: number;
  long_draws_per_day: number;
  disclaimer: string;
  model: string;
}

export interface RelapseWindow {
  start_minute: number;
  end_minute: number;
  start_label: string;
  end_label: string;
  label: string;
  peak_label: string;
  lift: number;
  status: "active" | "upcoming";
  seconds_to_start: number;
  seconds_to_end: number;
  avg_puffs_in_window: number;
}

export interface RelapseCard {
  windows: RelapseWindow[];
  next_window_index: number | null;
  hourly_profile: number[];
  now_minute: number;
  model: string;
}

export interface Reservoir {
  pct: number;
  runout_at: string;
  remaining_seconds: number;
  puffs_left: number | null;
}

export interface DepletionCard {
  remaining_seconds: number;
  remaining_label: string;
  depletion_at: string;
  depletion_label: string;
  limiting_factor: "battery" | "e_liquid";
  battery: Reservoir;
  e_liquid: Reservoir;
  naive_remaining_seconds: number;
  naive_label: string;
  forecast_next_24h: number[];
  forecast_start_hour: number;
  model: string;
}

export interface PercentileCard {
  top_pct: number;
  percentile: number;
  daily_puffs: number;
  cohort_size: number;
  cohort_median: number;
  p90_threshold: number;
  in_top_10: boolean;
  puffs_to_exit_top10: number;
  headline: string;
  subline: string;
  histogram: number[];
  user_bin: number;
  model: string;
}

export interface NewsCard {
  title: string;
  source: string;
  published: string;
  url: string;
  summary: string;
  origin: string;
  score: number;
  matched_signals: string[];
  reason: string;
  date: string;
  primary_signal?: string;
}

export interface BleStatus {
  connected: boolean;
  link_mode: string;
  device_name: string;
  device_id: string;
  firmware: string;
  service_uuid: string;
  rssi_dbm: number;
  last_packet_at: string | null;
  last_packet_age_s: number | null;
  last_packet_hex: string | null;
  packets_total: number;
  puffs_today: number;
  puffs_last_24h: number;
  battery_pct: number;
  battery_voltage_mv: number | null;
  e_liquid_pct: number;
  coil_wattage: number;
  nicotine_strength_pct: number;
}

export interface Dashboard {
  user_id: number;
  user_name: string;
  generated_at: string;
  sim_now: string;
  sim_offset_hours: number;
  ble: BleStatus;
  lung: LungCard;
  relapse: RelapseCard;
  depletion: DepletionCard;
  percentile: PercentileCard;
  news: NewsCard | null;
}

export interface IngestPacket {
  timestamp: string;
  puff_duration_ms: number;
  coil_wattage: number;
  battery_voltage_mv: number;
  e_liquid_remaining_pct: number;
  kind: string;
  raw_hex: string | null;
}

export interface IngestResult {
  ingested: number;
  packets: IngestPacket[];
  sim_now: string;
  message: string;
}

export interface RankedArticle extends NewsCard {
  relevance: number;
  is_today: boolean;
}

export interface NewsFeed {
  today: NewsCard | null;
  articles: RankedArticle[];
  signals: { key: string; label: string; weight: number }[];
  date: string;
  corpus_size: number;
}
