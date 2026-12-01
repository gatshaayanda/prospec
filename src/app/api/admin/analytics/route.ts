import { NextRequest, NextResponse } from "next/server";
import { hasProspecAdminSession } from "@/lib/admin-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const owner = await hasProspecAdminSession(request);
  if (!owner) return NextResponse.json({ error: "Authorised owner session required." }, { status: 401 });

  const token = process.env.VERCEL_API_TOKEN;
  const projectId = process.env.VERCEL_PROJECT_ID;
  const teamId = process.env.VERCEL_TEAM_ID;
  if (!token || !projectId) {
    return NextResponse.json({ configured: false, message: "Add the server-only VERCEL_API_TOKEN and VERCEL_PROJECT_ID to enable site-wide traffic reporting." });
  }

  const days = request.nextUrl.searchParams.get("period") === "7d" ? 7 : 30;
  const until = new Date();
  const since = new Date(until.getTime() - days * 24 * 60 * 60 * 1000);
  const url = new URL("https://api.vercel.com/v1/query/web-analytics/visits/count");
  url.searchParams.set("projectId", projectId);
  if (teamId) url.searchParams.set("teamId", teamId);
  url.searchParams.set("since", since.toISOString());
  url.searchParams.set("until", until.toISOString());

  try {
    const response = await fetch(url, { headers: { Authorization: "Bearer " + token, Accept: "application/json" }, cache: "no-store" });
    if (!response.ok) {
      return NextResponse.json({
        configured: true,
        error: response.status === 401 || response.status === 403
          ? "Vercel rejected the token or project access. Check its read permissions and project/team scope."
          : "Vercel Analytics could not return traffic data. Confirm Web Analytics is enabled for the production project.",
      }, { status: 502 });
    }
    const payload = await response.json() as { data?: { pageviews?: number; visitors?: number }; pageviews?: number; visitors?: number };
    const values = payload.data || payload;
    const pageviews = Number(values.pageviews);
    const visitors = Number(values.visitors);
    if (!Number.isFinite(pageviews) || !Number.isFinite(visitors)) return NextResponse.json({ configured: true, error: "Vercel returned an unexpected analytics response." }, { status: 502 });
    return NextResponse.json({ configured: true, period: days === 7 ? "7d" : "30d", pageviews, visitors, since: since.toISOString(), until: until.toISOString(), source: "Vercel Web Analytics" });
  } catch {
    return NextResponse.json({ configured: true, error: "Could not reach Vercel Analytics. Try again when connected." }, { status: 502 });
  }
}
