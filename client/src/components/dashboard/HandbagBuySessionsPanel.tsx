import { useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { ChevronDown, Download, ShoppingBag } from "lucide-react";
import * as XLSX from "xlsx-js-style";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { buildHandbagBuySessionWorkbook } from "@/lib/handbagBuySheetExport";
import {
  buildHandbagBuySessions,
  formatHandbagBuyQuantity,
  formatHandbagBuySessionDate,
  type HandbagBuyDisplayRow,
  type HandbagBuySummary,
} from "@shared/handbagBuySessions";

const ALL_BUY_ITEMS = {};
const QUERY_OPTIONS = {
  refetchOnMount: "always" as const,
  refetchOnWindowFocus: "always" as const,
};

function SavedBuyRows({
  rows,
  caption,
}: {
  rows: HandbagBuyDisplayRow[];
  caption: string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-muted/40 text-xs text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-2 text-left font-medium">
              Saved style / colour
            </th>
            {["AU", "USA", "NYC", "Total"].map(market => (
              <th
                key={market}
                scope="col"
                className="w-20 px-3 py-2 text-center font-medium"
              >
                {market}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map(row => (
            <tr key={row.id}>
              <th scope="row" className="px-4 py-3 text-left font-normal">
                <span className="block font-medium text-foreground whitespace-pre-wrap">
                  {row.style}
                </span>
                <span className="text-muted-foreground whitespace-pre-wrap">
                  {row.colour}
                </span>
                {row.currentMaterial && (
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Current material: {row.currentMaterial}
                  </span>
                )}
                {row.rangeStatus === "cancelled" && (
                  <span className="mt-1 block text-xs text-amber-700 dark:text-amber-400">
                    Cancelled / history · saved quantities retained
                  </span>
                )}
                {row.rangeStatus === "missing" && (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    No longer in range · saved quantities retained
                  </span>
                )}
              </th>
              {[
                row.auQty,
                row.usaQty,
                row.nycQty,
                row.auQty + row.usaQty + row.nycQty,
              ].map((quantity, index) => (
                <td
                  key={index}
                  className="px-3 py-3 text-center tabular-nums text-foreground"
                  aria-label={quantity === 0 ? "0 units" : undefined}
                >
                  {formatHandbagBuyQuantity(quantity)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MarketTotals({
  summary,
  label,
}: {
  summary: HandbagBuySummary;
  label: string;
}) {
  return (
    <dl aria-label={label} className="grid grid-cols-4 gap-2 text-center">
      {(
        [
          ["AU", summary.auQty],
          ["USA", summary.usaQty],
          ["NYC", summary.nycQty],
          ["Total units", summary.totalUnits],
        ] as const
      ).map(([market, quantity]) => (
        <div key={market}>
          <dt className="text-xs text-muted-foreground">{market}</dt>
          <dd
            className="mt-1 font-semibold tabular-nums text-foreground"
            aria-label={quantity === 0 ? "0 units" : undefined}
          >
            {formatHandbagBuyQuantity(quantity)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function SummaryCounts({ summary }: { summary: HandbagBuySummary }) {
  return (
    <p className="text-xs text-muted-foreground">
      {summary.colourwayCount} distinct colourways · {summary.savedRowCount}{" "}
      saved rows · {summary.boughtRowCount} rows with quantity
    </p>
  );
}

/** A handbag-only viewer. Quantity entry remains in /handbags; no mutations here. */
export default function HandbagBuySessionsPanel() {
  const [expandedSessionId, setExpandedSessionId] = useState<number | null>(
    null
  );
  const [exportingSessionId, setExportingSessionId] = useState(0);
  const exportInFlight = useRef(false);
  const sessionsQuery = trpc.handbag.listSessions.useQuery(
    undefined,
    QUERY_OPTIONS
  );
  const itemsQuery = trpc.handbag.listBuyItems.useQuery(
    ALL_BUY_ITEMS,
    QUERY_OPTIONS
  );
  const rangeQuery = trpc.handbag.listStyles.useQuery(undefined, QUERY_OPTIONS);

  const model = useMemo(() => {
    if (!sessionsQuery.data || !itemsQuery.data) return null;
    return buildHandbagBuySessions(
      sessionsQuery.data,
      itemsQuery.data,
      rangeQuery.isError ? undefined : rangeQuery.data
    );
  }, [
    sessionsQuery.data,
    itemsQuery.data,
    rangeQuery.data,
    rangeQuery.isError,
  ]);

  const hasError = sessionsQuery.isError || itemsQuery.isError;
  const isLoading = sessionsQuery.isLoading || itemsQuery.isLoading || !model;

  async function exportSession(sessionId: number) {
    if (exportInFlight.current) return;
    exportInFlight.current = true;
    setExportingSessionId(sessionId);
    try {
      // Read again at download time: cached quantities or range status must not
      // silently re-export a previous buy or a newly cancelled colourway.
      const [sessions, items, range] = await Promise.all([
        sessionsQuery.refetch({ throwOnError: true }),
        itemsQuery.refetch({ throwOnError: true }),
        rangeQuery.refetch({ throwOnError: true }),
      ]);
      if (
        sessions.isError ||
        items.isError ||
        range.isError ||
        !sessions.data ||
        !items.data ||
        !range.data
      ) {
        throw new Error(
          "Could not load the latest handbag buys. Please retry the export."
        );
      }
      const session = sessions.data.find(row => row.id === sessionId);
      if (!session)
        throw new Error(
          "This handbag session is no longer available. Refresh and choose a saved session."
        );
      const { wb, fileName, rowCount, excludedRowCount } =
        buildHandbagBuySessionWorkbook(session, items.data, range.data);
      XLSX.writeFile(wb, fileName, { bookType: "xlsx", cellStyles: true });
      toast.success(
        `Exported ${rowCount} handbag colourways from ${session.name}${excludedRowCount ? `; ${excludedRowCount} cancelled or removed colourways excluded` : ""}.`
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to export the handbag buy sheet."
      );
    } finally {
      exportInFlight.current = false;
      setExportingSessionId(0);
    }
  }

  return (
    <section className="space-y-4" aria-label="Handbag buy sessions">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-foreground">
            Handbag buy sessions
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Handbag sessions are shared across seasons.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Read-only saved buys. Expand a session to view its style and colour
            rows.
          </p>
        </div>
        <Link
          href="/handbags"
          className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium text-foreground transition-colors hover:border-amber-400 hover:bg-amber-50 hover:text-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          <ShoppingBag className="h-4 w-4" aria-hidden="true" />
          Enter handbag buys
        </Link>
      </div>

      {hasError ? (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50/50 p-4 text-sm text-foreground"
        >
          <p className="font-medium">
            Handbag buy sessions could not be loaded.
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Saved sessions and quantities are unavailable. Retry before viewing
            totals.
          </p>
          <button
            type="button"
            onClick={() => {
              void sessionsQuery.refetch();
              void itemsQuery.refetch();
            }}
            className="mt-3 rounded-lg border px-3 py-1.5 text-xs font-medium hover:border-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            Retry handbag sessions
          </button>
        </div>
      ) : isLoading || !model ? (
        <div
          role="status"
          className="rounded-xl border p-6 text-sm text-muted-foreground"
        >
          Loading handbag buy sessions…
        </div>
      ) : (
        <>
          {rangeQuery.isError && (
            <p role="status" className="text-xs text-muted-foreground">
              Current range details could not be loaded. Saved labels and
              quantities are still shown.
            </p>
          )}
          {model.sessions.length === 0 ? (
            <div className="rounded-xl border border-dashed p-8 text-center">
              <ShoppingBag
                className="mx-auto mb-3 h-8 w-8 text-muted-foreground"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-foreground">
                No handbag buy sessions yet
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Saved handbag sessions will appear here. Use Enter handbag buys
                for quantity entry.
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-3 rounded-xl border bg-card p-4 text-card-foreground">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold">All saved sessions</h3>
                  <span className="text-xs text-muted-foreground">
                    {model.sessions.length} sessions
                  </span>
                </div>
                <MarketTotals
                  summary={model.summary}
                  label="All saved handbag session totals"
                />
                <SummaryCounts summary={model.summary} />
              </div>
              <div className="space-y-3">
                {model.sessions.map(session => {
                  const expanded = expandedSessionId === session.id;
                  const date = formatHandbagBuySessionDate(session.createdAt);
                  const detailsId = `handbag-session-${session.id}-rows`;
                  return (
                    <article
                      key={session.id}
                      className={`overflow-hidden rounded-xl border bg-card text-card-foreground ${expanded ? "border-amber-400 ring-1 ring-amber-400/20" : "border-border"}`}
                    >
                      <button
                        type="button"
                        aria-expanded={expanded}
                        aria-controls={detailsId}
                        onClick={() =>
                          setExpandedSessionId(expanded ? null : session.id)
                        }
                        className="flex w-full items-center justify-between gap-3 p-4 text-left transition-colors hover:bg-amber-50/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-400"
                      >
                        <span className="min-w-0">
                          <span className="block break-words font-semibold text-foreground whitespace-pre-wrap">
                            {session.name}
                          </span>
                          <time
                            dateTime={date.dateTime}
                            className="mt-1 block text-xs font-normal text-muted-foreground"
                          >
                            {date.label}
                          </time>
                        </span>
                        <ChevronDown
                          aria-hidden="true"
                          className={`h-4 w-4 shrink-0 text-muted-foreground ${expanded ? "rotate-180" : ""}`}
                        />
                      </button>
                      <div className="space-y-3 px-4 pb-4">
                        <MarketTotals
                          summary={session.summary}
                          label={`Totals for ${session.name}`}
                        />
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <SummaryCounts summary={session.summary} />
                          <button
                            type="button"
                            aria-label={`Export handbag buy sheet for ${session.name}`}
                            aria-busy={exportingSessionId === session.id}
                            disabled={exportingSessionId !== 0}
                            onClick={() => void exportSession(session.id)}
                            className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium text-foreground transition-colors hover:border-amber-400 hover:bg-amber-50 hover:text-amber-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 disabled:pointer-events-none disabled:opacity-50"
                          >
                            <Download className="h-4 w-4" aria-hidden="true" />
                            {exportingSessionId === session.id
                              ? "Exporting…"
                              : "Export buy sheet"}
                          </button>
                        </div>
                      </div>
                      <div id={detailsId} hidden={!expanded}>
                        {expanded &&
                          (session.items.length === 0 ? (
                            <p className="border-t px-4 py-5 text-sm text-muted-foreground">
                              No saved buy rows in this session.
                            </p>
                          ) : (
                            <div className="border-t">
                              <p className="px-4 py-3 text-xs text-muted-foreground">
                                All saved rows, including zero quantities and
                                historical colourways. Range details, when
                                available, are current.
                              </p>
                              <SavedBuyRows
                                rows={session.items}
                                caption={`${session.name} — saved handbag buy rows`}
                              />
                            </div>
                          ))}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
          {model.unassignedItems.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-amber-300">
              <div className="p-4 text-sm text-foreground">
                <h3 className="font-medium">
                  Saved rows without a matching session
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  These saved quantities are retained below, but excluded from
                  session totals because their session is unavailable.
                </p>
              </div>
              <SavedBuyRows
                rows={model.unassignedItems}
                caption="Saved handbag rows without a matching session"
              />
            </div>
          )}
        </>
      )}
    </section>
  );
}
