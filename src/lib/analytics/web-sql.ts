import type { AnalyticsContext } from "./context";
import { shiftDate } from "./context.ts";
import { identifier } from "./sql.ts";

const param = (key: string) => `(SELECT COALESCE(p.value.string_value, CAST(p.value.int_value AS STRING), CAST(p.value.double_value AS STRING), CAST(p.value.float_value AS STRING)) FROM UNNEST(event_params) p WHERE p.key='${key}')`;
const paramNum = (key: string) => `SAFE_CAST((SELECT COALESCE(p.value.int_value, p.value.double_value, p.value.float_value) FROM UNNEST(event_params) p WHERE p.key='${key}') AS FLOAT64)`;

export function webQueryParameters(c: AnalyticsContext, historyDays = 1) {
  return { start: c.start, scan_start: shiftDate(c.start, -historyDays), end: c.end, timezone: c.timezone, geo: c.geo || "" };
}

const MANUAL = `'page_view','navigate','card_profile_open','card_rose','card_photo_request','chat_from_card','daily_checkin_claimed','action_result','checkout_start','checkout_result'`;

/** Single scan of events_*; all COUNT(DISTINCT) and percentiles happen in BigQuery. */
export function webAnalyticsQuery(table: string): string {
  return `WITH scanned AS (
    SELECT *, _TABLE_SUFFIX AS source_suffix FROM ${identifier(table)}
    WHERE ((_TABLE_SUFFIX BETWEEN REPLACE(@scan_start,'-','') AND REPLACE(@end,'-',''))
      OR (_TABLE_SUFFIX BETWEEN CONCAT('intraday_',REPLACE(@scan_start,'-','')) AND CONCAT('intraday_',REPLACE(@end,'-',''))))
      AND REGEXP_CONTAINS(_TABLE_SUFFIX,r'^(intraday_)?[0-9]{8}$')
  ), source AS (
    SELECT * FROM scanned
    QUALIFY source_suffix=MIN(source_suffix) OVER(PARTITION BY event_date)
  ), base AS (
    SELECT FORMAT_DATE('%F',PARSE_DATE('%Y%m%d',event_date)) AS date, event_name AS event, user_pseudo_id,
      ${param("ga_session_id")} AS ga_session_id,
      LOWER(${param("platform")}) AS event_platform,
      ${param("page_path")} AS page_path,
      ${param("to")} AS navigate_to,
      ${param("character_id")} AS character_id,
      ${param("action")} AS action_name,
      ${param("method")} AS method,
      SAFE_CAST(${paramNum("success")} AS INT64) AS success,
      ${paramNum("duration_ms")} AS duration_ms,
      ${param("outcome")} AS outcome,
      ${param("product_type")} AS product_type,
      SAFE_CAST(${paramNum("day")} AS INT64) AS checkin_day,
      geo.country AS country, device.category AS device_category,
      device.web_info.browser AS browser, device.language AS language,
      platform AS ga_platform, TIMESTAMP_MICROS(event_timestamp) AS occurred_at
    FROM source
    WHERE geo.country NOT IN ('China','Hong Kong','Singapore') AND (@geo='' OR geo.country=@geo)
  ), manual AS (
    SELECT * FROM base
    WHERE event_platform='web' AND event IN (${MANUAL})
      AND (page_path IS NULL OR NOT STARTS_WITH(page_path,'/admin'))
      AND date BETWEEN @start AND @end
  ), auto AS (
    SELECT * FROM base
    WHERE ga_platform='WEB' AND event IN ('first_visit','session_start')
      AND date BETWEEN @start AND @end
  ), page_views AS (
    SELECT * FROM manual WHERE event='page_view'
  ), first_visits AS (
    SELECT * FROM auto WHERE event='first_visit'
  ), visitor_attrs AS (
    SELECT user_pseudo_id,
      ARRAY_AGG(STRUCT(country, device_category, browser, language) ORDER BY occurred_at DESC LIMIT 1)[OFFSET(0)] AS attr
    FROM page_views GROUP BY user_pseudo_id
  ), cohorts AS (
    SELECT user_pseudo_id, MIN(date) AS first_date FROM first_visits GROUP BY user_pseudo_id
  ), page_days AS (
    SELECT DISTINCT user_pseudo_id, date FROM page_views
  ), retention AS (
    SELECT c.first_date AS date,
      COUNT(*) AS cohort_size,
      COUNTIF(DATE_ADD(PARSE_DATE('%F',c.first_date), INTERVAL 1 DAY) <= DATE(@end)
        AND EXISTS(SELECT 1 FROM page_days p WHERE p.user_pseudo_id=c.user_pseudo_id
          AND p.date=FORMAT_DATE('%F',DATE_ADD(PARSE_DATE('%F',c.first_date), INTERVAL 1 DAY)))) AS d1_returned,
      COUNTIF(DATE_ADD(PARSE_DATE('%F',c.first_date), INTERVAL 7 DAY) <= DATE(@end)
        AND EXISTS(SELECT 1 FROM page_days p WHERE p.user_pseudo_id=c.user_pseudo_id
          AND p.date=FORMAT_DATE('%F',DATE_ADD(PARSE_DATE('%F',c.first_date), INTERVAL 7 DAY)))) AS d7_returned,
      DATE_ADD(PARSE_DATE('%F',c.first_date), INTERVAL 1 DAY) <= DATE(@end) AS d1_ready,
      DATE_ADD(PARSE_DATE('%F',c.first_date), INTERVAL 7 DAY) <= DATE(@end) AS d7_ready
    FROM cohorts c GROUP BY c.first_date
  ), daily AS (
    SELECT d.date,
      (SELECT COUNT(DISTINCT user_pseudo_id) FROM page_views p WHERE p.date=d.date) AS visitors,
      (SELECT COUNT(DISTINCT user_pseudo_id) FROM first_visits f WHERE f.date=d.date) AS new_visitors,
      (SELECT COUNT(DISTINCT p.user_pseudo_id) FROM page_views p
        WHERE p.date=d.date AND NOT EXISTS(SELECT 1 FROM first_visits f WHERE f.user_pseudo_id=p.user_pseudo_id AND f.date=d.date)) AS returning_visitors,
      (SELECT COUNT(DISTINCT ga_session_id) FROM page_views p WHERE p.date=d.date AND ga_session_id IS NOT NULL) AS sessions,
      (SELECT COUNT(*) FROM auto a WHERE a.date=d.date AND a.event='session_start') AS session_starts,
      (SELECT COUNT(*) FROM page_views p WHERE p.date=d.date) AS page_views,
      (SELECT COUNT(DISTINCT user_pseudo_id) FROM manual m WHERE m.date=d.date
        AND m.event IN ('card_profile_open','card_rose','card_photo_request','chat_from_card')) AS card_users,
      (SELECT COUNT(DISTINCT user_pseudo_id) FROM manual m WHERE m.date=d.date AND m.event='chat_from_card') AS chat_entry_users,
      (SELECT COUNT(*) FROM manual m WHERE m.date=d.date AND m.event='checkout_start') AS checkout_starts,
      (SELECT COUNTIF(success=1) FROM manual m WHERE m.date=d.date AND m.event='action_result') AS action_successes,
      (SELECT COUNT(*) FROM manual m WHERE m.date=d.date AND m.event='action_result') AS action_total,
      r.cohort_size AS d1_cohort, r.d1_returned, r.d1_ready, r.d7_returned, r.d7_ready
    FROM UNNEST(GENERATE_DATE_ARRAY(DATE(@start), DATE(@end))) AS day
    CROSS JOIN UNNEST([STRUCT(FORMAT_DATE('%F', day) AS date)]) d
    LEFT JOIN retention r ON r.date=d.date
  )
  SELECT
    (SELECT COUNT(DISTINCT user_pseudo_id) FROM page_views) AS visitors,
    (SELECT COUNT(*) FROM first_visits) AS first_visit_events,
    (SELECT COUNT(DISTINCT user_pseudo_id) FROM first_visits) AS new_visitors,
    (SELECT COUNT(DISTINCT p.user_pseudo_id) FROM page_views p
      WHERE NOT EXISTS(SELECT 1 FROM first_visits f WHERE f.user_pseudo_id=p.user_pseudo_id)) AS returning_visitors,
    (SELECT COUNT(DISTINCT ga_session_id) FROM page_views WHERE ga_session_id IS NOT NULL) AS sessions,
    (SELECT COUNT(*) FROM auto WHERE event='session_start') AS session_starts,
    (SELECT COUNT(*) FROM page_views) AS page_views,
    ARRAY(SELECT AS STRUCT date, visitors, new_visitors, returning_visitors, sessions, session_starts, page_views,
      card_users, chat_entry_users, checkout_starts, action_successes, action_total,
      IF(d1_ready, d1_cohort, NULL) AS d1_cohort,
      IF(d1_ready, d1_returned, NULL) AS d1_returned,
      IF(d7_ready, d1_cohort, NULL) AS d7_cohort,
      IF(d7_ready, d7_returned, NULL) AS d7_returned
      FROM daily ORDER BY date) AS daily,
    ARRAY(SELECT AS STRUCT page_path AS path, COUNT(*) AS count, COUNT(DISTINCT user_pseudo_id) AS users
      FROM page_views WHERE page_path IS NOT NULL GROUP BY path ORDER BY count DESC LIMIT 30) AS paths,
    ARRAY(SELECT AS STRUCT navigate_to AS destination, COUNT(*) AS count, COUNT(DISTINCT user_pseudo_id) AS users
      FROM manual WHERE event='navigate' AND navigate_to IS NOT NULL GROUP BY destination ORDER BY count DESC LIMIT 30) AS navigations,
    ARRAY(SELECT AS STRUCT event, COUNT(*) AS count, COUNT(DISTINCT user_pseudo_id) AS users
      FROM manual WHERE event IN ('card_profile_open','card_rose','card_photo_request','chat_from_card')
      GROUP BY event ORDER BY count DESC) AS cards,
    ARRAY(SELECT AS STRUCT character_id, COUNT(*) AS count, COUNT(DISTINCT user_pseudo_id) AS users
      FROM manual WHERE event IN ('card_profile_open','card_rose','card_photo_request','chat_from_card')
        AND character_id IS NOT NULL
      GROUP BY character_id ORDER BY count DESC LIMIT 20) AS characters,
    ARRAY(SELECT AS STRUCT action_name AS action, method,
      COUNT(*) AS total, COUNTIF(success=1) AS successes,
      COUNTIF(outcome='failed') AS failed, COUNTIF(outcome='unconfirmed') AS unconfirmed,
      APPROX_QUANTILES(duration_ms, 100 IGNORE NULLS)[OFFSET(50)] AS p50_ms,
      APPROX_QUANTILES(duration_ms, 100 IGNORE NULLS)[OFFSET(95)] AS p95_ms
      FROM manual WHERE event='action_result' AND action_name IS NOT NULL
      GROUP BY action, method ORDER BY total DESC LIMIT 30) AS actions,
    ARRAY(SELECT AS STRUCT COALESCE(product_type,'(none)') AS product_type, COUNT(*) AS count, COUNT(DISTINCT user_pseudo_id) AS users
      FROM manual WHERE event='checkout_start' GROUP BY product_type ORDER BY count DESC) AS checkout_starts,
    ARRAY(SELECT AS STRUCT COALESCE(product_type,'(none)') AS product_type, COALESCE(outcome,'(none)') AS outcome,
      COUNT(*) AS count, COUNT(DISTINCT user_pseudo_id) AS users
      FROM manual WHERE event='checkout_result' GROUP BY product_type, outcome ORDER BY count DESC) AS checkout_results,
    ARRAY(SELECT AS STRUCT checkin_day AS day, COUNT(*) AS count, COUNT(DISTINCT user_pseudo_id) AS users
      FROM manual WHERE event='daily_checkin_claimed' GROUP BY day ORDER BY count DESC) AS checkins,
    ARRAY(SELECT AS STRUCT attr.country AS name, COUNT(*) AS users FROM visitor_attrs
      WHERE attr.country IS NOT NULL GROUP BY name ORDER BY users DESC) AS geo,
    ARRAY(SELECT AS STRUCT attr.device_category AS name, COUNT(*) AS users FROM visitor_attrs
      WHERE attr.device_category IS NOT NULL GROUP BY name ORDER BY users DESC) AS devices,
    ARRAY(SELECT AS STRUCT attr.browser AS name, COUNT(*) AS users FROM visitor_attrs
      WHERE attr.browser IS NOT NULL GROUP BY name ORDER BY users DESC) AS browsers,
    ARRAY(SELECT AS STRUCT attr.language AS name, COUNT(*) AS users FROM visitor_attrs
      WHERE attr.language IS NOT NULL GROUP BY name ORDER BY users DESC) AS languages`;
}
