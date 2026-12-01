"use client";

import { useCallback, useEffect, useState } from "react";

type Report = { configured: boolean; period?: "7d" | "30d"; pageviews?: number; visitors?: number; message?: string; error?: string };

export default function VercelAnalyticsReport() {
  const [period, setPeriod] = useState<"7d" | "30d">("30d");
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/admin/analytics?period=" + period, { cache: "no-store" });
      const result = await response.json() as Report;
      if (!response.ok && response.status !== 502) throw new Error(result.error || "Analytics report is unavailable.");
      setReport(result);
    } catch (error) {
      setReport({ configured: true, error: error instanceof Error ? error.message : "Analytics report is unavailable." });
    } finally { setLoading(false); }
  }, [period]);
  useEffect(() => { void load(); }, [load]);
  const number = (value: number) => new Intl.NumberFormat("en").format(value);
  return (
    <section className="sd-vercel-analytics" aria-labelledby="sd-vercel-analytics-title">
      <div className="sd-vercel-analytics-head">
        <div><span className="sd-kicker">VERCEL WEB ANALYTICS</span><h3 id="sd-vercel-analytics-title">Actual site traffic</h3></div>
        <div className="sd-vercel-periods" role="group" aria-label="Traffic report period">
          <button type="button" aria-pressed={period === "7d"} onClick={() => setPeriod("7d")}>7 days</button>
          <button type="button" aria-pressed={period === "30d"} onClick={() => setPeriod("30d")}>30 days</button>
          <button type="button" onClick={() => void load()} disabled={loading}>{loading ? "Loading…" : "Refresh ↻"}</button>
        </div>
      </div>
      {loading && <p className="sd-vercel-state" role="status">Loading aggregate traffic from Vercel…</p>}
      {!loading && report && !report.configured && <p className="sd-vercel-state">Provider report needs configuration. {report.message}</p>}
      {!loading && report?.error && <p className="sd-vercel-state is-error" role="alert">{report.error}</p>}
      {!loading && report?.configured && !report.error && <div className="sd-vercel-metrics">
        <article><span>Page views</span><strong>{number(report.pageviews || 0)}</strong></article>
        <article><span>Unique visitors · daily privacy scope</span><strong>{number(report.visitors || 0)}</strong></article>
      </div>}
      <p className="sd-vercel-footer">Aggregate, anonymised Vercel traffic for the selected period. It is separate from customer records and this-browser journey events. Speed Insights collection is installed separately; its Core Web Vitals are reviewed in the Vercel project dashboard.</p>
    </section>
  );
}
