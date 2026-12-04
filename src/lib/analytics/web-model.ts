import type { AnalyticsContext } from "./context";
import { dates, shiftDate } from "./context.ts";

export type WebNamedCount = { name: string; users: number };
export type WebPathRow = { path: string; count: number; users: number };
export type WebNavRow = { destination: string; count: number; users: number };
export type WebCardRow = { event: string; count: number; users: number; share: number | null };
export type WebCharacterRow = { character_id: string; count: number; users: number };
export type WebActionRow = {
  action: string; method: string | null; total: number; successes: number; failed: number; unconfirmed: number;
  success_rate: number | null; p50_ms: number | null; p95_ms: number | null;
};
export type WebCheckoutStart = { product_type: string; count: number; users: number };
export type WebCheckoutResult = { product_type: string; outcome: string; count: number; users: number };
export type WebCheckinRow = { day: number | null; count: number; users: number };
export type WebDailyRow = {
  date: string; visitors: number; new_visitors: number | null; returning_visitors: number;
  sessions: number; session_starts: number; page_views: number; card_users: number; chat_entry_users: number;
  checkout_starts: number; checkins: number; action_success_rate: number | null;
  d1_retention: number | null; d7_retention: number | null;
  d1_cohort: number | null; d1_returned: number | null; d7_cohort: number | null; d7_returned: number | null;
};

export type WebReport = {
  meta: {
    start: string; end: string; days: number; timezone: string; geo?: string;
    updated_at: string; demo: boolean; status: "complete" | "partial";
    reasons: string[]; source_errors: { source: string; code: string; message: string }[];
    identity: "user_pseudo_id";
  };
  summary: {
    visitors: number; new_visitors: number | null; returning_visitors: number;
    dau: number; sessions: number; session_starts: number; page_views: number;
    pages_per_visitor: number | null; checkin_events: number; checkin_users: number;
    d1_retention: number | null; d7_retention: number | null;
  };
  daily: WebDailyRow[];
  paths: WebPathRow[];
  navigations: WebNavRow[];
  cards: WebCardRow[];
  characters: WebCharacterRow[];
  actions: WebActionRow[];
  checkout_starts: WebCheckoutStart[];
  checkout_results: WebCheckoutResult[];
  checkins: WebCheckinRow[];
  geo: WebNamedCount[];
  devices: WebNamedCount[];
  browsers: WebNamedCount[];
  languages: WebNamedCount[];
};

export type WebQueryRow = {
  visitors: number;
  first_visit_events: number;
  new_visitors: number;
  returning_visitors: number;
  sessions: number;
  session_starts: number;
  page_views: number;
  checkin_events?: number;
  checkin_users?: number;
  daily: {
    date: string; visitors: number; new_visitors: number; returning_visitors: number;
    sessions: number; session_starts: number; page_views: number; card_users: number;
    chat_entry_users: number; checkout_starts: number; checkins?: number; action_successes: number; action_total: number;
    d1_cohort: number | null; d1_returned: number | null; d7_cohort: number | null; d7_returned: number | null;
  }[];
  paths: WebPathRow[];
  navigations: WebNavRow[];
  cards: { event: string; count: number; users: number }[];
  characters: WebCharacterRow[];
  actions: {
    action: string; method: string | null; total: number; successes: number; failed: number; unconfirmed: number;
    p50_ms: number | null; p95_ms: number | null;
  }[];
  checkout_starts: WebCheckoutStart[];
  checkout_results: WebCheckoutResult[];
  checkins: WebCheckinRow[];
  geo: WebNamedCount[];
  devices: WebNamedCount[];
  browsers: WebNamedCount[];
  languages: WebNamedCount[];
};

const ratio = (n: number, d: number): number | null => d > 0 ? n / d * 100 : null;
const divide = (n: number, d: number): number | null => d > 0 ? n / d : null;

export function assembleWebReport(c: AnalyticsContext, row: WebQueryRow, opts?: { demo?: boolean; reasons?: string[]; errors?: WebReport["meta"]["source_errors"] }): WebReport {
  const hasFirstVisit = Number(row.first_visit_events) > 0;
  const visitors = Number(row.visitors) || 0;
  const daily = (row.daily || []).map(d => {
    const actionTotal = Number(d.action_total) || 0;
    const d1Cohort = d.d1_cohort == null ? null : Number(d.d1_cohort);
    const d1Returned = d.d1_returned == null ? null : Number(d.d1_returned);
    const d7Cohort = d.d7_cohort == null ? null : Number(d.d7_cohort);
    const d7Returned = d.d7_returned == null ? null : Number(d.d7_returned);
    return {
      date: d.date,
      visitors: Number(d.visitors) || 0,
      new_visitors: hasFirstVisit ? Number(d.new_visitors) || 0 : null,
      returning_visitors: Number(d.returning_visitors) || 0,
      sessions: Number(d.sessions) || 0,
      session_starts: Number(d.session_starts) || 0,
      page_views: Number(d.page_views) || 0,
      card_users: Number(d.card_users) || 0,
      chat_entry_users: Number(d.chat_entry_users) || 0,
      checkout_starts: Number(d.checkout_starts) || 0,
      checkins: Number(d.checkins) || 0,
      action_success_rate: ratio(Number(d.action_successes) || 0, actionTotal),
      d1_cohort: d1Cohort, d1_returned: d1Returned,
      d7_cohort: d7Cohort, d7_returned: d7Returned,
      d1_retention: d1Cohort == null || d1Returned == null ? null : ratio(d1Returned, d1Cohort),
      d7_retention: d7Cohort == null || d7Returned == null ? null : ratio(d7Returned, d7Cohort),
    };
  });
  const d1Eligible = daily.filter(d => d.d1_cohort != null);
  const d7Eligible = daily.filter(d => d.d7_cohort != null);
  const reasons = [...(opts?.reasons || [])];
  const errors = opts?.errors || [];
  return {
    meta: {
      start: c.start, end: c.end, days: c.days, timezone: c.timezone, geo: c.geo,
      updated_at: new Date().toISOString(), demo: Boolean(opts?.demo),
      status: reasons.length || errors.length ? "partial" : "complete",
      reasons, source_errors: errors, identity: "user_pseudo_id",
    },
    summary: {
      visitors,
      new_visitors: hasFirstVisit ? Number(row.new_visitors) || 0 : null,
      returning_visitors: Number(row.returning_visitors) || 0,
      dau: visitors ? daily.reduce((n, d) => n + d.visitors, 0) / c.days : 0,
      sessions: Number(row.sessions) || 0,
      session_starts: Number(row.session_starts) || 0,
      page_views: Number(row.page_views) || 0,
      pages_per_visitor: divide(Number(row.page_views) || 0, visitors),
      checkin_events: Number(row.checkin_events) || 0,
      checkin_users: Number(row.checkin_users) || 0,
      d1_retention: ratio(d1Eligible.reduce((n, d) => n + (d.d1_returned || 0), 0), d1Eligible.reduce((n, d) => n + (d.d1_cohort || 0), 0)),
      d7_retention: ratio(d7Eligible.reduce((n, d) => n + (d.d7_returned || 0), 0), d7Eligible.reduce((n, d) => n + (d.d7_cohort || 0), 0)),
    },
    daily,
    paths: row.paths || [],
    navigations: row.navigations || [],
    cards: (row.cards || []).map(r => ({ ...r, share: ratio(r.users, visitors) })),
    characters: row.characters || [],
    actions: (row.actions || []).map(r => ({
      ...r,
      success_rate: ratio(Number(r.successes) || 0, Number(r.total) || 0),
      p50_ms: r.p50_ms == null ? null : Number(r.p50_ms),
      p95_ms: r.p95_ms == null ? null : Number(r.p95_ms),
    })),
    checkout_starts: row.checkout_starts || [],
    checkout_results: row.checkout_results || [],
    checkins: row.checkins || [],
    geo: row.geo || [],
    devices: row.devices || [],
    browsers: row.browsers || [],
    languages: row.languages || [],
  };
}

export function demoWebReport(c: AnalyticsContext): WebReport {
  const dayList = dates(c);
  const first = dayList[0];
  const last = dayList[dayList.length - 1];
  const dailyRaw = dayList.map((date, i) => {
    const visitors = 40 + i * 3;
    const newVisitors = 8 + (i % 3);
    const d1Ready = shiftDate(date, 1) <= c.end;
    const d7Ready = shiftDate(date, 7) <= c.end;
    return {
      date, visitors, new_visitors: newVisitors, returning_visitors: visitors - newVisitors,
      sessions: visitors + 5, session_starts: visitors + 2, page_views: visitors * 4,
      card_users: 12 + i, chat_entry_users: 6 + (i % 4), checkout_starts: 2 + (i % 2), checkins: 3 + (i % 2),
      action_successes: 18, action_total: 20,
      d1_cohort: d1Ready ? newVisitors : null,
      d1_returned: d1Ready ? Math.round(newVisitors * 0.35) : null,
      d7_cohort: d7Ready ? newVisitors : null,
      d7_returned: d7Ready ? Math.round(newVisitors * 0.18) : null,
    };
  });
  return assembleWebReport(c, {
    visitors: 120, first_visit_events: 40, new_visitors: 40, returning_visitors: 80,
    sessions: 150, session_starts: 140, page_views: 480, checkin_events: 27, checkin_users: 20,
    daily: dailyRaw,
    paths: [{ path: "/", count: 200, users: 90 }, { path: "/chat/:id", count: 120, users: 45 }, { path: "/moments/:id", count: 80, users: 30 }],
    navigations: [{ destination: "/chat/:id", count: 60, users: 40 }, { destination: "/", count: 30, users: 25 }],
    cards: [
      { event: "card_profile_open", count: 90, users: 50 },
      { event: "chat_from_card", count: 40, users: 28 },
      { event: "card_rose", count: 25, users: 18 },
      { event: "card_photo_request", count: 15, users: 12 },
    ],
    characters: [{ character_id: "char-a", count: 40, users: 22 }, { character_id: "char-b", count: 28, users: 16 }],
    actions: [
      { action: "/api/chat/send", method: "SOCKET", total: 50, successes: 46, failed: 3, unconfirmed: 1, p50_ms: 120, p95_ms: 400 },
      { action: "/api/checkin", method: "POST", total: 20, successes: 19, failed: 1, unconfirmed: 0, p50_ms: 80, p95_ms: 200 },
    ],
    checkout_starts: [{ product_type: "coins", count: 12, users: 10 }, { product_type: "subscription", count: 5, users: 5 }],
    checkout_results: [
      { product_type: "coins", outcome: "returned", count: 8, users: 7 },
      { product_type: "coins", outcome: "cancelled", count: 3, users: 3 },
      { product_type: "subscription", outcome: "failed", count: 1, users: 1 },
    ],
    checkins: [{ day: 1, count: 15, users: 15 }, { day: 2, count: 8, users: 8 }, { day: null, count: 4, users: 4 }],
    geo: [{ name: "United States", users: 50 }, { name: "Japan", users: 30 }, { name: "United Kingdom", users: 20 }],
    devices: [{ name: "desktop", users: 70 }, { name: "mobile", users: 45 }, { name: "tablet", users: 5 }],
    browsers: [{ name: "Chrome", users: 80 }, { name: "Safari", users: 30 }, { name: "Firefox", users: 10 }],
    languages: [{ name: "en", users: 70 }, { name: "ja", users: 25 }, { name: "zh-tw", users: 15 }],
  }, { demo: true, reasons: [`Demo web sample for ${first} → ${last}`] });
}

/** Pure helpers for unit tests. */
export function actionSuccessRate(successes: number, total: number, _failed = 0, _unconfirmed = 0): number | null {
  return ratio(successes, total);
}
export function newVisitorsOrUnknown(firstVisitEvents: number, distinctNew: number): number | null {
  return firstVisitEvents > 0 ? distinctNew : null;
}
export function maturedRetention(returned: number | null, cohort: number | null): number | null {
  if (returned == null || cohort == null) return null;
  return ratio(returned, cohort);
}
