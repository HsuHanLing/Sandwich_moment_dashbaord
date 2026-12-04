import test from "node:test";
import assert from "node:assert/strict";
import { webAnalyticsQuery } from "../src/lib/analytics/web-sql.ts";
import { actionSuccessRate, assembleWebReport, maturedRetention, newVisitorsOrUnknown, type WebQueryRow } from "../src/lib/analytics/web-model.ts";
import type { AnalyticsContext } from "../src/lib/analytics/context.ts";

const context: AnalyticsContext = { start: "2026-11-26", end: "2026-12-02", days: 7, timezone: "UTC" };

test("web SQL keeps constant suffix pruning and distinct user counts in BigQuery", () => {
  const sql = webAnalyticsQuery("sandwich-original.analytics_474274728.events_*");
  assert.match(sql, /_TABLE_SUFFIX BETWEEN REPLACE\(@scan_start,'-',''\) AND REPLACE\(@end,'-',''\)/);
  assert.match(sql, /COUNT\(DISTINCT user_pseudo_id\)/);
  assert.doesNotMatch(sql, /_TABLE_SUFFIX NOT IN \(SELECT/);
  assert.doesNotMatch(sql, /INFORMATION_SCHEMA/);
  assert.match(sql, /event_platform='web' OR \(event_platform IS NULL AND ga_platform='WEB'\)/);
  assert.match(sql, /geo\.country IS NULL OR geo\.country NOT IN/);
  assert.match(sql, /daily_checkin_claimed/);
  assert.match(sql, /ga_platform='WEB'/);
  assert.match(sql, /device\.web_info\.browser/);
  assert.match(sql, /APPROX_QUANTILES\(duration_ms, 100 IGNORE NULLS\)/);
  assert.doesNotMatch(sql, /EXISTS\s*\(/);
  assert.doesNotMatch(sql, /amount_usd|revenue|currency/);
});

test("action success rate uses successes over total and ignores unconfirmed as failure", () => {
  assert.equal(actionSuccessRate(9, 10, 0, 1), 90);
  assert.equal(actionSuccessRate(0, 0), null);
});

test("new visitors stay unknown when first_visit never appears", () => {
  assert.equal(newVisitorsOrUnknown(0, 0), null);
  assert.equal(newVisitorsOrUnknown(3, 2), 2);
});

test("immature D7 retention stays null", () => {
  assert.equal(maturedRetention(null, null), null);
  assert.equal(maturedRetention(2, 10), 20);
});

test("assembled report hides new visitors without first_visit and omits revenue fields", () => {
  const row: WebQueryRow = {
    visitors: 10, first_visit_events: 0, new_visitors: 0, returning_visitors: 10,
    sessions: 12, session_starts: 11, page_views: 30,
    daily: [{
      date: "2026-11-26", visitors: 10, new_visitors: 0, returning_visitors: 10,
      sessions: 12, session_starts: 11, page_views: 30, card_users: 2, chat_entry_users: 1,
      checkout_starts: 0, action_successes: 4, action_total: 5,
      d1_cohort: null, d1_returned: null, d7_cohort: null, d7_returned: null,
    }],
    paths: [], navigations: [], cards: [], characters: [],
    actions: [{ action: "/api/x", method: "POST", total: 5, successes: 4, failed: 0, unconfirmed: 1, p50_ms: 10, p95_ms: 20 }],
    checkout_starts: [{ product_type: "coins", count: 1, users: 1 }],
    checkout_results: [{ product_type: "coins", outcome: "returned", count: 1, users: 1 }],
    checkins: [], geo: [], devices: [], browsers: [], languages: [],
  };
  const report = assembleWebReport(context, row);
  assert.equal(report.summary.new_visitors, null);
  assert.equal(report.daily[0].new_visitors, null);
  assert.equal(report.daily[0].d7_retention, null);
  assert.equal(report.actions[0].success_rate, 80);
  assert.equal("revenue" in report.summary, false);
  assert.equal("amount" in (report.checkout_results[0] as object), false);
});

test("checkout result rows never carry amount fields from the assembler", () => {
  const report = assembleWebReport(context, {
    visitors: 1, first_visit_events: 1, new_visitors: 1, returning_visitors: 0,
    sessions: 1, session_starts: 1, page_views: 1, daily: [],
    paths: [], navigations: [], cards: [], characters: [], actions: [],
    checkout_starts: [],
    checkout_results: [{ product_type: "subscription", outcome: "cancelled", count: 2, users: 2 }],
    checkins: [], geo: [], devices: [], browsers: [], languages: [],
  });
  for (const key of Object.keys(report.checkout_results[0])) {
    assert.equal(["product_type", "outcome", "count", "users"].includes(key), true);
  }
});
