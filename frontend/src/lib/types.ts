/** DTOs mirrored from backend/schemas.py. */

export type PaceStatus = "on_pace" | "overusing";
export type CheckinSource = "notification" | "in_app" | "craving_alert";

export interface Preset {
  key: string;
  label: string;
  rated_puffs: number;
  nicotine_pct: number;
  eliquid_ml: number | null;
  description: string;
}

export interface DeviceInfo {
  id: number;
  preset_key: string;
  label: string;
  rated_puffs: number;
  nicotine_pct: number;
  eliquid_ml: number | null;
  baseline_days: number;
  target_days: number;
  started_at: string;
  target_end_at: string;
  day_number: number;
  days_elapsed: number;
}

export interface Usage {
  capacity_puffs: number;
  capacity_source: "box" | "your_estimate" | "last_vapes";
  logged_puffs: number;
  estimated_used: number;
  remaining_puffs: number;
  remaining_pct: number;
  today_logged: number;
  today_estimated: number;
  daily_rate: number;
  daily_budget: number;
  budget_left_today: number;
}

export interface Pace {
  status: PaceStatus;
  has_data: boolean;
  projected_total_days: number;
  days_left_at_pace: number;
  target_days_left: number;
  empty_at_pace: string;
}

export interface Learning {
  checkins: number;
  covered_hours: number;
  confidence: "none" | "low" | "medium" | "high";
  last_checkin_at: string | null;
}

export interface Ladder {
  baseline_days: number;
  current_target_days: number;
  goal_days: number;
  steps: number[];
  next_target_days: number;
}

export interface VapeHistoryItem {
  label: string;
  started_at: string;
  days_lasted: number;
  target_days: number;
  ran_out: boolean;
  reached_target: boolean;
}

export interface TaperStatus {
  device: DeviceInfo;
  usage: Usage;
  pace: Pace;
  learning: Learning;
  ladder: Ladder;
  history: VapeHistoryItem[];
  finished_estimate: boolean;
  /** Day by day: estimated puffs vs that day's limit (success null = today, in progress). */
  days: DayResult[];
  successful_days: number;
  tracked_days: number;
  streak: number;
}

export interface DayResult {
  date: string; // YYYY-MM-DD
  puffs: number;
  limit: number;
  success: boolean | null;
  checkins: number;
}

export interface TimeWindow {
  start: string; // "14:00"
  end: string;
}

export interface NotificationSettings {
  /** Phase 1: "Did you puff?" check-ins */
  learning_enabled: boolean;
  /** Phase 2: an alert at the start of each craving window (independent of check-ins) */
  intervention_enabled: boolean;
  mode: "interval" | "windows";
  interval_hours: number;
  windows: TimeWindow[];
  wake_time: string;
  sleep_time: string;
  can_start_alerts: boolean;
  alerts_blocked_reason: string | null;
}

export type NotificationKind = "checkin" | "craving_alert" | "slip_checkin";

export interface ScheduledNotification {
  id: number;
  kind: NotificationKind;
  category: "VAPE_CHECKIN" | "CRAVING_ALERT";
  at: string;
  title: string;
  body: string;
  period_start: string | null;
  period_end: string | null;
  /** Craving alerts: the task the "Task done" button completes. */
  next_todo_id?: number | null;
}

/** The next peak-craving alert exactly as the backend will send it. */
export interface ComposedCravingAlert {
  title: string;
  body: string;
  /** The "Don't vape..." sentence (highlighted). */
  warning: string;
  /** What the user loses if they miss the task (highlighted). */
  consequence: string | null;
  next_todo_id: number | null;
  is_overusing: boolean;
  projected_days_left: number | null;
  target_days: number;
}

export interface TodoItem {
  id: number;
  title: string;
  deadline: string | null;
  consequence: string | null;
  completed: boolean;
  created_at: string;
}

export interface NewTodoInput {
  title: string;
  deadline: string;
  consequence: string;
}

export interface DuePrompt {
  kind: "checkin" | "slip_checkin";
  at: string;
  period_start: string;
  period_end: string;
  label: string;
}

export interface NotificationState {
  settings: NotificationSettings;
  upcoming: ScheduledNotification[];
  due: DuePrompt[];
  composed_craving_alert: ComposedCravingAlert | null;
}

export interface LungDriver {
  feature: "daily_puffs" | "nicotine_pct" | "tenure_years";
  label: string;
  value: string;
  contribution_pct: number;
  share: number;
}

export interface LungInsight {
  loss_pct: number;
  cohort_median_loss_pct: number;
  daily_puffs: number;
  drivers: LungDriver[];
  disclaimer: string;
}

export interface CravingWindow {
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
  /** Days you vaped more than usual in this window, out of the days Vapict saw it. */
  hit_days: number;
  seen_days: number;
  /** Times you said this craving time was right / wrong. */
  confirmed: number;
  denied: number;
}

/** A recent predicted craving time to ask about: "was this a craving time for you?" */
export interface CravingFeedbackPrompt {
  day: string;
  start_minute: number;
  end_minute: number;
  label: string;
  when: "now" | "today" | "yesterday";
}

export interface CravingInsight {
  ready: boolean;
  progress: number;
  message: string;
  checkins_used: number;
  days_used: number;
  smoothing_minutes: number;
  windows: CravingWindow[];
  hourly_profile: number[];
  now_minute: number;
  feedback_prompt: CravingFeedbackPrompt | null;
  feedback_yes: number;
  feedback_total: number;
}

export interface ForecastInsight {
  method: "learned" | "average";
  empty_at: string;
  hours_left: number;
  days_left: number;
  flat_days_left: number;
  target_end_at: string;
  on_track: boolean;
  days_vs_target: number;
  next_24h: number[];
  start_hour: number;
  horizon_capped: boolean;
}

export interface CohortInsight {
  top_pct: number;
  percentile: number;
  daily_puffs: number;
  cohort_size: number;
  cohort_median: number;
  p90_threshold: number;
  in_top_10: boolean;
  puffs_to_exit_top10: number;
}

export interface NewsCard {
  title: string;
  source: string;
  published: string;
  url: string;
  summary: string;
  origin: "curated" | "rss";
  reason: string;
  primary_signal?: string | null;
  date: string;
}

export interface Insights {
  lung: LungInsight;
  craving: CravingInsight;
  forecast: ForecastInsight;
  cohort: CohortInsight;
  news: NewsCard | null;
}

export interface Dashboard {
  user_id: string;
  timezone: string;
  generated_at: string;
  taper: TaperStatus;
  notifications: NotificationState;
  insights: Insights;
  todos: TodoItem[];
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

// ---- requests ----
export interface StartVapeInput {
  preset: string;
  rated_puffs?: number;
  nicotine_pct?: number;
  baseline_days: number;
  target_days?: number;
  years_vaping?: number;
  previous_vape?: "empty" | "not_empty";
}

export interface CheckinInput {
  did_you_puff: "yes" | "no";
  puffs_taken: number;
  period_start?: string;
  period_end?: string;
  estimated?: boolean;
  source?: CheckinSource;
}

export interface ScheduleInput {
  learning_enabled?: boolean;
  intervention_enabled?: boolean;
  mode?: "interval" | "windows";
  interval_hours?: number;
  windows?: TimeWindow[];
  wake_time?: string;
  sleep_time?: string;
}

export interface CheckinResult {
  checkin: { id: number; period_start: string; period_end: string; puffs_taken: number };
  duplicate: boolean;
  status: TaperStatus;
  /** After a "No": "Good! Focus on <task>, due <deadline>, so you don't <consequence>." */
  message: string | null;
}

export interface AuthResult {
  user_id: string;
  username: string;
  token: string | null;
}
