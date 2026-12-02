import { useCallback, useEffect, useState } from "react";
import { fetchSalesReport } from "../lib/api";
import {
  formatPhnomPenhDate,
  formatPhnomPenhDateTime,
  formatUsd,
  todayPhnomPenh,
} from "../lib/format";
import type { SalesReport } from "../lib/types";

export function ReportsPage() {
  const [period, setPeriod] = useState<"day" | "week">("day");
  const [selectedDate, setSelectedDate] = useState<string>(() => todayPhnomPenh());
  const [report, setReport] = useState<SalesReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchSalesReport(selectedDate, period);
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load sales report.");
    } finally {
      setLoading(false);
    }
  }, [selectedDate, period]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  return (
    <div className="space-y-6">
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#E7DDD1] pb-5">
        <div>
          <p className="text-xs font-medium text-[#6E5D52]">
            SQL Sales Summary · Asia/Phnom_Penh · Weeks start Monday
          </p>
          <h1 className="font-[var(--font-display)] text-2xl sm:text-3xl font-semibold text-[#231710] mt-1">
            Reports
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            role="group"
            aria-label="Report period"
            className="inline-flex items-center gap-1 p-1 bg-[#F3ECE2] rounded-lg"
          >
            <button
              type="button"
              onClick={() => setPeriod("day")}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                period === "day"
                  ? "bg-white text-[#231710] shadow-xs"
                  : "text-[#6E5D52] hover:text-[#231710]"
              }`}
            >
              Daily
            </button>
            <button
              type="button"
              onClick={() => setPeriod("week")}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                period === "week"
                  ? "bg-white text-[#231710] shadow-xs"
                  : "text-[#6E5D52] hover:text-[#231710]"
              }`}
            >
              Weekly
            </button>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="report-date" className="text-xs font-medium text-[#6E5D52]">
              Date:
            </label>
            <input
              id="report-date"
              type="date"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) {
                  setSelectedDate(e.target.value);
                }
              }}
              className="px-3 py-1.5 text-xs font-mono bg-white border border-[#D8CBBF] rounded-lg text-[#231710] focus:border-[#2E5E4E] focus:outline-none"
            />
          </div>
        </div>
      </header>

      {error && (
        <div
          role="alert"
          className="bg-[#FFF7ED] border border-[#FED7AA] text-[#9A3412] rounded-xl p-4 flex items-center justify-between gap-4"
        >
          <p className="text-sm">{error}</p>
          <button
            type="button"
            onClick={() => void loadReport()}
            className="px-3.5 py-1.5 text-xs font-semibold text-white bg-[#9A3412] rounded-lg whitespace-nowrap"
          >
            Retry
          </button>
        </div>
      )}

      {report && (
        <div className="text-xs text-[#6E5D52] flex flex-wrap items-center gap-2">
          <span className="font-medium text-[#231710]">
            Period:{" "}
            {report.period === "day"
              ? formatPhnomPenhDate(report.start_date)
              : `${formatPhnomPenhDate(report.start_date)} – ${formatPhnomPenhDate(report.end_date_inclusive)}`}
          </span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            [{formatPhnomPenhDateTime(report.period_start_at)},{" "}
            {formatPhnomPenhDateTime(report.period_end_at)}) Asia/Phnom_Penh
          </span>
          <span aria-hidden="true">·</span>
          <span>Completed orders only (filtered by completion time)</span>
        </div>
      )}

      {/* Totals strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E7DDD1] rounded-xl p-5">
          <p className="text-xs font-medium text-[#6E5D52]">Completed Orders</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#231710] mt-2">
            {loading ? "—" : report?.completed_orders ?? 0}
          </p>
        </div>

        <div className="bg-white border border-[#E7DDD1] rounded-xl p-5">
          <p className="text-xs font-medium text-[#6E5D52]">Total Cups</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#231710] mt-2">
            {loading ? "—" : report?.total_cups ?? 0}
          </p>
        </div>

        <div className="bg-white border border-[#E7DDD1] rounded-xl p-5">
          <p className="text-xs font-medium text-[#6E5D52]">Redeemed Free Cups</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#231710] mt-2">
            {loading ? "—" : report?.redeemed_cups ?? 0}
          </p>
        </div>

        <div className="bg-white border border-[#E7DDD1] rounded-xl p-5">
          <p className="text-xs font-medium text-[#6E5D52]">Net Revenue (USD)</p>
          <p className="font-mono tabular-nums text-2xl font-semibold text-[#2E5E4E] mt-2">
            {loading ? "—" : formatUsd(report?.revenue_cents ?? 0)}
          </p>
        </div>
      </section>

      {/* Per-drink table */}
      <section className="bg-white border border-[#E7DDD1] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E7DDD1] flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-[var(--font-display)] text-lg font-semibold text-[#231710]">
            Sales by Drink
          </h2>
          {report?.top_drink && (
            <p className="text-xs text-[#6E5D52]">
              Top seller:{" "}
              <span className="font-semibold text-[#231710]">{report.top_drink.name}</span>{" "}
              <span className="font-mono tabular-nums">({report.top_drink.cups} cups)</span>
            </p>
          )}
        </div>

        {loading ? (
          <div className="p-6 text-sm text-[#6E5D52]">Calculating report…</div>
        ) : !report || report.items.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-[#231710]">
              No completed orders in this period
            </p>
            <p className="text-xs text-[#6E5D52]">
              Pending and preparing orders are excluded until marked done.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E7DDD1] text-xs font-medium text-[#6E5D52] bg-[#FAF6F0]/60">
                  <th className="py-3 px-4">Drink</th>
                  <th className="py-3 px-4 text-right">Cups</th>
                  <th className="py-3 px-4 text-right">Redeemed Cups</th>
                  <th className="py-3 px-4 text-right">Paid Cups</th>
                  <th className="py-3 px-4 text-right">Net Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7DDD1] text-sm">
                {report.items.map((item) => (
                  <tr key={item.menu_item_id} className="hover:bg-[#FAF6F0]/70 transition-colors">
                    <td className="py-3 px-4 font-medium text-[#231710]">{item.name}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#231710]">
                      {item.cups}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#6E5D52]">
                      {item.redeemed_cups}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-[#6E5D52]">
                      {item.paid_cups}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-[#231710]">
                      {formatUsd(item.revenue_cents)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-[#D8CBBF] bg-[#FAF6F0]/80 text-sm font-semibold text-[#231710]">
                  <td className="py-3 px-4">Total</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {report.total_cups}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {report.redeemed_cups}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    {report.total_cups - report.redeemed_cups}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[#2E5E4E]">
                    {formatUsd(report.revenue_cents)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
