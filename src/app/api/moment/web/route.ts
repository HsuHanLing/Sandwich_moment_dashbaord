import { NextResponse } from "next/server";
import { parseContext } from "@/lib/analytics/context";
import { loadWebReport } from "@/lib/analytics/web-service";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  let context;
  try {
    context = parseContext(new URL(request.url).searchParams);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Invalid query" }, { status: 400 });
  }
  try {
    const report = await loadWebReport(context);
    return NextResponse.json(report, {
      headers: {
        "Cache-Control": "private, no-store",
        "X-Moment-Data-Status": report.meta.status,
        "X-Moment-Timezone": context.timezone,
      },
    });
  } catch (e) {
    console.error("Moment web analytics failed", e instanceof Error ? e.message : "Unknown error");
    return NextResponse.json({ error: "Web analytics unavailable" }, { status: 503 });
  }
}
