import { bigquery } from "@/lib/bigquery";
import type { AnalyticsContext } from "./context";
import { needsDefaultProject, resolveEventsTable, sourceFailure } from "./config";
import { assembleWebReport, demoWebReport, type WebQueryRow, type WebReport } from "./web-model";
import { webAnalyticsQuery, webQueryParameters } from "./web-sql";

async function loadWeb(c: AnalyticsContext): Promise<WebReport> {
  if (process.env.MOMENT_DEMO === "true") return demoWebReport(c);
  const reasons: string[] = [];
  const errors: WebReport["meta"]["source_errors"] = [];
  if (!process.env.MOMENT_REPORT_TIME_ZONE) reasons.push("Report timezone not configured; UTC assumed");
  try {
    const defaultProject = needsDefaultProject(process.env) ? await bigquery.getProjectId() : undefined;
    const eventTable = resolveEventsTable(process.env, defaultProject);
    if (!eventTable) {
      reasons.push("GA4 events table not configured");
      return assembleWebReport(c, emptyRow(), { reasons, errors });
    }
    const [rows] = await bigquery.query({
      query: webAnalyticsQuery(eventTable),
      params: webQueryParameters(c, 1),
      maximumBytesBilled: process.env.MOMENT_MAXIMUM_BYTES_BILLED || "2000000000",
    });
    const row = (rows?.[0] || emptyRow()) as WebQueryRow;
    return assembleWebReport(c, row, { reasons, errors });
  } catch (e) {
    const issue = sourceFailure(e);
    console.error(`Moment web query failed [${issue.code}]`, e instanceof Error ? e.message : "Unknown error", e);
    errors.push({ source: "WebEvents", ...issue });
    reasons.push(`WebEvents [${issue.code}]: ${issue.message}`);
    return assembleWebReport(c, emptyRow(), { reasons, errors });
  }
}

function emptyRow(): WebQueryRow {
  return {
    visitors: 0, first_visit_events: 0, new_visitors: 0, returning_visitors: 0,
    sessions: 0, session_starts: 0, page_views: 0, checkin_events: 0, checkin_users: 0,
    daily: [], paths: [], navigations: [], cards: [], characters: [], actions: [],
    checkout_starts: [], checkout_results: [], checkins: [], geo: [], devices: [], browsers: [], languages: [],
  };
}

const cache = new Map<string, { at: number; result: Promise<WebReport> }>();
export function loadWebReport(c: AnalyticsContext): Promise<WebReport> {
  const key = JSON.stringify(c);
  const existing = cache.get(key);
  if (existing && Date.now() - existing.at < 30000) return existing.result;
  if (cache.size >= 20) cache.delete(cache.keys().next().value!);
  const result = loadWeb(c).catch(e => { cache.delete(key); throw e; });
  cache.set(key, { at: Date.now(), result });
  return result;
}
