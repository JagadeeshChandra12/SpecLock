import type { SpecDiffField } from "@/lib/database/types";

function formatFieldValue(
  val: string | number | null,
  unit: string | null
): string {
  if (val === null || val === undefined || val === "") {
    return "—";
  }
  return unit ? `${val} ${unit}` : String(val);
}

export function SpecDiffTable({
  diff,
  beforeHeading,
  afterHeading,
  showOnlyChanged = false,
}: {
  diff: SpecDiffField[];
  beforeHeading: string;
  afterHeading: string;
  showOnlyChanged?: boolean;
}) {
  const rows = showOnlyChanged ? diff.filter((d) => d.changed) : diff;

  if (rows.length === 0) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-500">
        No field differences between the selected specifications.
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
          <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            <tr>
              <th scope="col" className="px-4 py-2.5 w-44">
                Field
              </th>
              <th scope="col" className="px-4 py-2.5">
                {beforeHeading}
              </th>
              <th scope="col" className="px-4 py-2.5">
                {afterHeading}
              </th>
              <th scope="col" className="px-4 py-2.5 w-24 text-right">
                Delta
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr
                key={row.field}
                className={
                  row.changed
                    ? "bg-amber-50/50"
                    : "bg-white hover:bg-slate-50/60"
                }
              >
                <td className="px-4 py-2.5 font-medium text-slate-700">
                  {row.label}
                </td>
                <td
                  className={`px-4 py-2.5 tabular-nums ${
                    row.changed
                      ? "bg-rose-50/60 text-rose-900 line-through decoration-rose-400"
                      : "text-slate-600"
                  }`}
                >
                  {formatFieldValue(row.before, row.unit)}
                </td>
                <td
                  className={`px-4 py-2.5 tabular-nums ${
                    row.changed
                      ? "bg-emerald-50/70 font-semibold text-emerald-950"
                      : "text-slate-700"
                  }`}
                >
                  {formatFieldValue(row.after, row.unit)}
                </td>
                <td className="px-4 py-2.5 text-right">
                  {row.changed ? (
                    <span className="inline-flex items-center rounded bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-amber-800">
                      Changed
                    </span>
                  ) : (
                    <span className="text-[11px] text-slate-400">Same</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
