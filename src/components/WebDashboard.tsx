"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useLocale } from "@/contexts/LocaleContext";
import type { WebReport } from "@/lib/analytics/web-model";

type Range = { days: number; end: string };
type Column = { key: string; title: string; format?: "percent" | "decimal"; note?: string };
type Row = Record<string, unknown>;
const COLORS = ["#49a44c", "#818cf8", "#f59e0b", "#f472b6", "#38bdf8", "#a3e635", "#fb7185", "#94a3b8"];
const axisTick = { fontSize: 11, fill: "var(--secondary-text)" };
const tipStyle = { contentStyle: { background: "var(--card-bg)", border: "1px solid var(--border)", borderRadius: 8, fontSize: 12 }, labelStyle: { color: "var(--foreground)" } };
const memory = new Map<string, { data: WebReport; at: number }>();

function useWebReport(range: Range, geo: string) {
  const key = useMemo(() => {
    const params = new URLSearchParams({ days: String(range.days) });
    if (range.end) params.set("end", range.end);
    if (geo) params.set("geo", geo);
    return `/api/moment/web?${params}`;
  }, [range.days, range.end, geo]);
  const [state, setState] = useState<{ key: string; data: WebReport | null; error: string; loading: boolean }>({ key: "", data: null, error: "", loading: true });
  useEffect(() => {
    const controller = new AbortController(); let live = true;
    const cached = memory.get(key);
    const request = cached && Date.now() - cached.at < 30000
      ? Promise.resolve(cached.data)
      : fetch(key, { signal: controller.signal, cache: "no-store" }).then(async r => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
        return body as WebReport;
      });
    request.then(data => { if (live) { memory.set(key, { data, at: Date.now() }); setState({ key, data, error: "", loading: false }); } })
      .catch(e => { if (live && e.name !== "AbortError") setState({ key, data: null, error: e.message, loading: false }); });
    return () => { live = false; controller.abort(); };
  }, [key]);
  return state.key === key ? state : { key, data: null, error: "", loading: true };
}

function fmt(value: unknown, kind?: Column["format"]) {
  if (value === null || value === undefined || typeof value === "number" && !Number.isFinite(value)) return "—";
  if (typeof value !== "number") return String(value);
  if (kind === "percent") return `${value.toFixed(1)}%`;
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: kind === "decimal" ? 2 : 0 }).format(value);
}

function HoverNote({ text, className, children }: { text?: string; className?: string; children: React.ReactNode }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const [style, setStyle] = useState<React.CSSProperties | null>(null);
  const place = () => {
    const rect = anchor.current?.getBoundingClientRect();
    if (!rect || !text) return;
    const width = 320;
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - width - 8);
    const below = window.innerHeight - rect.bottom;
    setStyle(below >= 150
      ? { position: "fixed", top: rect.bottom + 6, left, width, zIndex: 80 }
      : { position: "fixed", top: Math.max(8, rect.top - 6), left, width, transform: "translateY(-100%)", zIndex: 80 });
  };
  useEffect(() => {
    if (!style) return;
    const close = () => setStyle(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [style]);
  return <span ref={anchor} className={className} onMouseEnter={place} onMouseLeave={() => setStyle(null)} onFocus={place} onBlur={() => setStyle(null)}>
    {children}
    {style && text && createPortal(<span role="tooltip" style={style} className="pointer-events-none whitespace-pre-line rounded-lg border border-[var(--border)] bg-[var(--card-bg)] px-3 py-2 text-left text-[11px] font-normal normal-case leading-relaxed text-[var(--secondary-text)] shadow-lg">{text}</span>, document.body)}
  </span>;
}
function Hint({ text }: { text?: string }) {
  if (!text) return null;
  return <HoverNote text={text}><span tabIndex={0} className="ml-1 cursor-help text-[10px] leading-none text-[var(--secondary-text)]">ⓘ</span></HoverNote>;
}
function Card({ label, value, kind, note }: { label: string; value: unknown; kind?: Column["format"]; note?: string }) {
  const body = <div className="h-full rounded-xl border border-[var(--card-stroke)] bg-[var(--card-bg)] p-4">
    <div className="flex items-start justify-between gap-2 text-xs text-[var(--secondary-text)]"><span>{label}</span>{note && <span className="cursor-help text-[10px]">ⓘ</span>}</div>
    <div className="mt-2 text-2xl font-semibold tabular-nums">{fmt(value, kind)}</div>
  </div>;
  return note ? <HoverNote text={note} className="block h-full">{body}</HoverNote> : body;
}
function Grid({ children }: { children: React.ReactNode }) { return <div className="my-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{children}</div>; }
function Table({ rows, columns }: { rows: object[]; columns: Column[] }) {
  return <div className="my-4 overflow-auto rounded-xl border border-[var(--border)]"><table className="w-full whitespace-nowrap text-left text-xs"><thead className="bg-[var(--background)]"><tr>{columns.map(c => <th key={c.key} className="px-4 py-3 font-medium"><span className="inline-flex items-center">{c.title}<Hint text={c.note} /></span></th>)}</tr></thead>
    <tbody>{rows.length ? rows.map((row, i) => <tr key={i} className="border-t border-[var(--border)]">{columns.map(c => <td key={c.key} className="px-4 py-3 tabular-nums">{fmt((row as Row)[c.key], c.format)}</td>)}</tr>) : <tr><td colSpan={columns.length} className="p-4 text-[var(--secondary-text)]">—</td></tr>}</tbody></table></div>;
}
function ChartBox({ title, note, height = 280, children }: { title: string; note?: string; height?: number; children: React.ReactNode }) {
  return <div className="mt-6"><h3 className="flex items-center font-semibold">{title}<Hint text={note} /></h3><div className="mt-3" style={{ height }}>{children}</div></div>;
}
function SharePie({ rows, sliceNote }: { rows: { name: string; users: number }[]; sliceNote: (name: string) => string }) {
  const data = rows.filter(r => r.users > 0);
  const total = data.reduce((n, r) => n + r.users, 0) || 1;
  return <div className="h-[320px]"><ResponsiveContainer width="100%" height="100%"><PieChart>
    <Pie data={data} dataKey="users" nameKey="name" cx="50%" cy="38%" innerRadius={48} outerRadius={78} paddingAngle={1}>{data.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie>
    <Tooltip content={(props: { active?: boolean; payload?: ReadonlyArray<{ name?: unknown; value?: unknown }> }) => {
      const row = props.payload?.[0];
      if (!props.active || row?.name == null) return null;
      const users = Number(row.value);
      return <div className="max-w-sm whitespace-pre-line rounded-lg border border-[var(--border)] bg-[var(--card-bg)] px-3 py-2 text-[11px] leading-relaxed text-[var(--secondary-text)] shadow-lg">{`${sliceNote(String(row.name))}\n${`結果：${fmt(users)}（${(users / total * 100).toFixed(1)}%）`}`}</div>;
    }} />
    <Legend verticalAlign="bottom" wrapperStyle={{ fontSize: 11, lineHeight: "16px" }} />
  </PieChart></ResponsiveContainer></div>;
}
function top(rows: { name: string; users: number }[], limit = 8, otherLabel: string) {
  const sorted = rows.filter(r => r.name && r.users > 0).sort((a, b) => b.users - a.users);
  const rest = sorted.slice(limit).reduce((n, r) => n + r.users, 0);
  return rest > 0 ? [...sorted.slice(0, limit), { name: otherLabel, users: rest }] : sorted.slice(0, limit);
}

const cardLabels: Record<string, [string, string]> = {
  card_profile_open: ["打開角色資料", "Open profile"],
  card_rose: ["點免費玫瑰", "Free rose click"],
  card_photo_request: ["點索圖", "Ask for photo"],
  chat_from_card: ["卡片進聊天", "Chat from card"],
};

export function WebDashboard() {
  const { locale, setLocale } = useLocale(); const zh = locale === "zh";
  const text = (cn: string, en: string) => zh ? cn : en;
  const calc = (event: string, formulaZh: string, formulaEn: string) => text(`埋點：${event}\n計算：${formulaZh}`, `Event: ${event}\nCalculation: ${formulaEn}`);
  const [range, setRange] = useState<Range>({ days: 7, end: "" });
  const [geo, setGeo] = useState(""); const [draftGeo, setDraftGeo] = useState("");
  const [authEnabled, setAuthEnabled] = useState(false);
  useEffect(() => { fetch("/api/auth/status").then(r => r.json()).then(r => setAuthEnabled(r.enabled === true)).catch(() => {}); }, []);
  const state = useWebReport(range, geo);
  const other = text("其他", "Other");

  return <div className="min-h-screen bg-[var(--background)] text-[var(--foreground)]">
    <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--card-bg)] px-4 py-4">
      <div className="mx-auto flex max-w-[1500px] flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#18181b] text-xl font-bold text-pink-400">M.</span>
          <h1 className="font-semibold">{text("Moment Web 分析", "Moment Web Analytics")}</h1>
        </div>
        <nav className="flex flex-wrap gap-1 text-sm">
          <Link href="/" className="rounded-full px-3 py-2 text-[var(--secondary-text)]">{text("App 儀表板", "App dashboard")}</Link>
          <span className="rounded-full bg-[var(--accent)] px-3 py-2 text-white">{text("Web", "Web")}</span>
        </nav>
        <div className="flex items-center gap-3 text-xs">
          <button onClick={() => setLocale(zh ? "en" : "zh")}>{zh ? "English" : "中文"}</button>
          {authEnabled && <button onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); memory.clear(); window.location.href = "/login"; }}>{text("登出", "Sign out")}</button>}
        </div>
      </div>
    </header>
    <main className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6">
      <p className="mb-4 rounded-xl border border-[var(--border)] bg-[var(--card-bg)] p-3 text-xs leading-relaxed text-[var(--secondary-text)]">
        {text(
          "身分是瀏覽器分析 ID（user_pseudo_id），不是業務帳號。點擊、客戶端返回與到帳分開統計；結帳事件沒有金額，頁面不顯示收入。",
          "Identity is the browser analytics ID (user_pseudo_id), not an account. Clicks, client returns and settlement stay separate; checkout events have no amount, so this page shows no revenue.",
        )}
      </p>
      <form className="mb-6 flex flex-wrap items-end gap-3 text-xs" onSubmit={e => { e.preventDefault(); setGeo(draftGeo); }}>
        <label>{text("期間", "Period")}
          <select value={range.days} onChange={e => setRange(r => ({ ...r, days: Number(e.target.value) }))} className="mt-1 block rounded-lg border border-[var(--border)] bg-[var(--card-bg)] p-2">
            {[1, 7, 14, 30, 90].map(n => <option key={n} value={n}>{n === 1 ? text("今天", "Today") : `${n} ${text("天", "days")}`}</option>)}
          </select>
        </label>
        <label>{text("截至", "Ending")}
          <input type="date" value={range.end} onChange={e => setRange(r => ({ ...r, end: e.target.value }))} className="mt-1 block rounded-lg border border-[var(--border)] bg-[var(--card-bg)] p-2" />
        </label>
        <label>{text("國家（英文名稱）", "Country (English name)")}
          <input value={draftGeo} onChange={e => setDraftGeo(e.target.value)} placeholder={text("全部", "All")} className="mt-1 block rounded-lg border border-[var(--border)] bg-[var(--card-bg)] p-2" />
        </label>
        <button type="submit" className="rounded-lg bg-[var(--accent)] px-4 py-2 text-white">{text("套用篩選", "Apply filters")}</button>
      </form>

      {state.loading && <p role="status" className="py-8 text-sm text-[var(--secondary-text)]">{text("載入中…", "Loading…")}</p>}
      {state.error && <p role="alert" className="my-4 rounded-xl border border-rose-400/40 p-4 text-sm">{state.error}</p>}
      {state.data && (() => {
        const d = state.data;
        return <>
          <div className="mb-4 text-xs text-[var(--secondary-text)]">{d.meta.start} → {d.meta.end} · {d.meta.timezone} · {text("更新", "Updated")} {new Date(d.meta.updated_at).toLocaleTimeString()} {d.meta.demo && <strong className="ml-2 text-amber-600">DEMO / 示範資料</strong>}</div>
          {d.meta.source_errors.length > 0 && <div role="alert" className="my-4 rounded-xl border border-rose-400/40 p-4 text-sm">{d.meta.source_errors.map(e => <p key={`${e.source}:${e.code}`}>{e.source}: {e.message}</p>)}</div>}
          {d.meta.reasons.length > 0 && <div className="my-4 rounded-xl border border-amber-400/40 p-4 text-xs text-[var(--secondary-text)]">{d.meta.reasons.map(r => <p key={r}>{r}</p>)}</div>}

          <section className="mb-6 rounded-2xl border border-[var(--card-stroke)] bg-[var(--card-bg)] p-4 sm:p-6" aria-label={text("用戶基礎", "User basics")}>
            <h2 className="text-lg font-semibold">{text("用戶基礎", "User basics")}</h2>
            <Grid>
              <Card label={text("期間訪客", "Visitors")} value={d.summary.visitors} note={calc("page_view", "count(distinct user_pseudo_id) WHERE page_view 且 platform=web", "count(distinct user_pseudo_id) WHERE page_view and platform=web")} />
              <Card label={text("新訪客", "New visitors")} value={d.summary.new_visitors} note={calc("first_visit", "count(distinct user_pseudo_id) WHERE first_visit 且 GA platform=WEB\n整段沒有 first_visit 時顯示 —", "count(distinct user_pseudo_id) WHERE first_visit and GA platform=WEB\nShows — when no first_visit events exist")} />
              <Card label={text("回訪訪客", "Returning visitors")} value={d.summary.returning_visitors} note={calc("page_view − first_visit", "期間有 page_view、且期間沒有 first_visit 的去重人數", "Distinct page_view users with no first_visit in the period")} />
              <Card label={text("平均日活", "Average daily visitors")} value={d.summary.dau} kind="decimal" note={calc("page_view", "sum(每日訪客) / 天數", "sum(daily visitors) / days")} />
              <Card label={text("工作階段（PV）", "Sessions (from PV)")} value={d.summary.sessions} note={calc("page_view.ga_session_id", "count(distinct ga_session_id) on page_view\n與 session_start 次數分開，不相加", "count(distinct ga_session_id) on page_view\nSeparate from session_start counts; do not add them")} />
              <Card label={text("session_start 次數", "session_start count")} value={d.summary.session_starts} note={calc("session_start", "count(session_start) WHERE GA platform=WEB", "count(session_start) WHERE GA platform=WEB")} />
              <Card label={text("每人頁次", "Pages / visitor")} value={d.summary.pages_per_visitor} kind="decimal" note={calc("page_view", "count(page_view) / count(distinct user_pseudo_id)", "count(page_view) / count(distinct user_pseudo_id)")} />
              <Card label={text("D1 留存", "D1 retention")} value={d.summary.d1_retention} kind="percent" note={calc("first_visit → page_view", "first_visit 當日隊列，次日仍有 page_view 的比例；觀察未滿顯示 —", "Share of that day's first_visit cohort with page_view next day; — until mature")} />
              <Card label={text("D7 留存", "D7 retention")} value={d.summary.d7_retention} kind="percent" note={calc("first_visit → page_view", "first_visit 當日隊列，第 7 天仍有 page_view 的比例；觀察未滿顯示 —", "Share of that day's first_visit cohort with page_view on day 7; — until mature")} />
              <Card label={text("Daily checkin 次數", "Daily checkin events")} value={d.summary.checkin_events} note={calc("daily_checkin_claimed", "count(daily_checkin_claimed)\n已簽到或沒有可領日的正常返回也可能上報", "count(daily_checkin_claimed)\nAlready-claimed or empty-day returns can fire")} />
              <Card label={text("Daily checkin 人數", "Daily checkin users")} value={d.summary.checkin_users} note={calc("daily_checkin_claimed", "count(distinct user_pseudo_id) WHERE daily_checkin_claimed", "count(distinct user_pseudo_id) WHERE daily_checkin_claimed")} />
            </Grid>
            <ChartBox title={text("每日訪客", "Daily visitors")} note={text("訪客是當天有 page_view 的去重 user_pseudo_id。", "Visitors are distinct user_pseudo_id with page_view that day.")}>
              <ResponsiveContainer width="100%" height="100%"><LineChart data={d.daily}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="date" tick={axisTick} /><YAxis tick={axisTick} allowDecimals={false} /><Tooltip {...tipStyle} /><Legend />
                <Line dataKey="visitors" name={text("訪客", "Visitors")} stroke="#49a44c" dot={false} strokeWidth={2} />
                <Line dataKey="new_visitors" name={text("新訪客", "New")} stroke="#f59e0b" dot={false} strokeWidth={2} />
                <Line dataKey="returning_visitors" name={text("回訪", "Returning")} stroke="#818cf8" dot={false} strokeWidth={2} />
              </LineChart></ResponsiveContainer>
            </ChartBox>
            <Table rows={d.daily} columns={[
              { key: "date", title: text("日期", "Date") },
              { key: "visitors", title: text("訪客", "Visitors") },
              { key: "new_visitors", title: text("新訪客", "New") },
              { key: "returning_visitors", title: text("回訪", "Returning") },
              { key: "sessions", title: text("工作階段", "Sessions") },
              { key: "page_views", title: text("PV", "PV") },
              { key: "card_users", title: text("卡片互動人數", "Card users") },
              { key: "chat_entry_users", title: text("聊天入口人數", "Chat entry users") },
              { key: "checkout_starts", title: text("結帳發起", "Checkout starts") },
              { key: "checkins", title: text("Daily checkin", "Daily checkin"), note: calc("daily_checkin_claimed", "當天 count(daily_checkin_claimed)", "count(daily_checkin_claimed) that day") },
              { key: "action_success_rate", title: text("操作成功率", "Action success"), format: "percent", note: text("success=1 / action_result 總數；unconfirmed 不算失敗", "success=1 / action_result total; unconfirmed is not failure") },
              { key: "d1_retention", title: text("D1", "D1"), format: "percent" },
              { key: "d7_retention", title: text("D7", "D7"), format: "percent" },
            ]} />
            <div className="mt-8 grid gap-8 lg:grid-cols-2 xl:grid-cols-4">
              <div><h3 className="mb-1 font-semibold">{text("地區", "Regions")}</h3><SharePie rows={top(d.geo, 8, other)} sliceNote={name => calc("page_view → geo.country", `每位訪客取期間最後一次 page_view 的國家後去重：${name}`, `Last page_view country per visitor, then distinct: ${name}`)} /></div>
              <div><h3 className="mb-1 font-semibold">{text("裝置", "Devices")}</h3><SharePie rows={top(d.devices, 8, other)} sliceNote={name => calc("device.category", `最後一次 page_view 的裝置：${name}`, `Last page_view device: ${name}`)} /></div>
              <div><h3 className="mb-1 font-semibold">{text("瀏覽器", "Browsers")}</h3><SharePie rows={top(d.browsers, 8, other)} sliceNote={name => calc("device.web_info.browser", `最後一次 page_view 的瀏覽器：${name}`, `Last page_view browser: ${name}`)} /></div>
              <div><h3 className="mb-1 font-semibold">{text("語言", "Languages")}</h3><SharePie rows={top(d.languages, 8, other)} sliceNote={name => calc("device.language", `最後一次 page_view 的語言：${name}`, `Last page_view language: ${name}`)} /></div>
            </div>
          </section>

          <section className="mb-6 rounded-2xl border border-[var(--card-stroke)] bg-[var(--card-bg)] p-4 sm:p-6" aria-label={text("流量", "Traffic")}>
            <h2 className="text-lg font-semibold">{text("流量", "Traffic")}</h2>
            <ChartBox title={text("熱門路徑", "Top paths")} note={calc("page_view.page_path", "count(page_view) 與去重人數，排除 /admin", "page_view counts and users; /admin excluded")} height={Math.max(240, Math.min(d.paths.length, 12) * 28)}>
              <ResponsiveContainer width="100%" height="100%"><BarChart data={d.paths.slice(0, 12)} layout="vertical" margin={{ left: 16 }}><XAxis type="number" tick={axisTick} allowDecimals={false} /><YAxis type="category" dataKey="path" width={140} tick={axisTick} /><Tooltip {...tipStyle} /><Bar dataKey="count" name={text("次數", "Events")} fill="#49a44c" radius={[0, 4, 4, 0]} /></BarChart></ResponsiveContainer>
            </ChartBox>
            <Table rows={d.paths} columns={[{ key: "path", title: text("路徑", "Path") }, { key: "count", title: text("次數", "Count") }, { key: "users", title: text("人數", "Users") }]} />
            <Table rows={d.navigations} columns={[{ key: "destination", title: text("導向 to", "Navigate to") }, { key: "count", title: text("次數", "Count") }, { key: "users", title: text("人數", "Users") }]} />
          </section>

          <section className="mb-6 rounded-2xl border border-[var(--card-stroke)] bg-[var(--card-bg)] p-4 sm:p-6" aria-label={text("卡片", "Cards")}>
            <h2 className="flex items-center text-lg font-semibold">{text("卡片互動", "Card actions")}<Hint text={text("點擊不是送花成功、出圖成功或進入聊天成功。", "Clicks are not rose delivery, image success or chat creation.")} /></h2>
            <Grid>{d.cards.map(r => {
              const label = cardLabels[r.event] || [r.event, r.event];
              return <Card key={r.event} label={text(label[0], label[1])} value={r.users} note={calc(r.event, `次數 ${r.count}；人數 ${r.users}；佔訪客 ${fmt(r.share, "percent")}`, `count ${r.count}; users ${r.users}; share of visitors ${fmt(r.share, "percent")}`)} />;
            })}</Grid>
            <Table rows={d.characters} columns={[{ key: "character_id", title: "character_id" }, { key: "count", title: text("次數", "Count") }, { key: "users", title: text("人數", "Users") }]} />
          </section>

          <section className="mb-6 rounded-2xl border border-[var(--card-stroke)] bg-[var(--card-bg)] p-4 sm:p-6" aria-label={text("可靠性", "Reliability")}>
            <h2 className="flex items-center text-lg font-semibold">{text("操作結果", "Action results")}<Hint text={text("success=1 為正常返回；failed 與 unconfirmed 分開。status 不是原始 HTTP 碼。", "success=1 is a normal return; failed and unconfirmed stay separate. status is not the raw HTTP code.")} /></h2>
            <Table rows={d.actions} columns={[
              { key: "action", title: "action" }, { key: "method", title: "method" },
              { key: "total", title: text("總數", "Total") }, { key: "successes", title: text("成功", "Success") },
              { key: "failed", title: text("失敗", "Failed") }, { key: "unconfirmed", title: text("待確認", "Unconfirmed") },
              { key: "success_rate", title: text("成功率", "Success rate"), format: "percent" },
              { key: "p50_ms", title: "p50 ms", format: "decimal" }, { key: "p95_ms", title: "p95 ms", format: "decimal" },
            ]} />
          </section>

          <section className="mb-6 rounded-2xl border border-[var(--card-stroke)] bg-[var(--card-bg)] p-4 sm:p-6" aria-label={text("結帳", "Checkout")}>
            <h2 className="flex items-center text-lg font-semibold">{text("結帳流程", "Checkout flow")}<Hint text={text("沒有金額、幣種或訂單 ID。returned 不是到帳。", "No amount, currency or order ID. returned is not settlement.")} /></h2>
            <Table rows={d.checkout_starts} columns={[{ key: "product_type", title: "product_type" }, { key: "count", title: text("發起次數", "Starts") }, { key: "users", title: text("人數", "Users") }]} />
            <Table rows={d.checkout_results} columns={[{ key: "product_type", title: "product_type" }, { key: "outcome", title: "outcome" }, { key: "count", title: text("次數", "Count") }, { key: "users", title: text("人數", "Users") }]} />
          </section>

          <section className="mb-6 rounded-2xl border border-[var(--card-stroke)] bg-[var(--card-bg)] p-4 sm:p-6" aria-label={text("簽到", "Check-in")}>
            <h2 className="flex items-center text-lg font-semibold">{text("簽到回報", "Check-in returns")}<Hint text={text("已簽到或沒有可領日的正常返回也可能上報，不當成新增領獎成功。", "Already-claimed or empty-day returns can fire; this is not new reward success.")} /></h2>
            <Table rows={d.checkins} columns={[{ key: "day", title: "day" }, { key: "count", title: text("次數", "Count") }, { key: "users", title: text("人數", "Users") }]} />
          </section>
        </>;
      })()}
    </main>
  </div>;
}
