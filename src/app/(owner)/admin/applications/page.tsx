import type { Metadata } from "next";
import Link from "next/link";
import { AdminPageHead } from "@/components/admin/AdminPageHead";
import { ChartCarousel } from "@/components/admin/ChartCarousel";
import { ChartFigure } from "@/components/charts/ChartFigure";
import { buildChart, type ChartName } from "@/lib/applications/charts/build";
import { NARROW, WIDE } from "@/lib/applications/charts/scene";
import { loadChartInputs } from "@/lib/applications/data";
import {
  APPLICATION_STATUSES,
  STATUS_LABELS,
  STATUS_TONES,
  isApplicationStatus,
} from "@/lib/applications/statuses";
import { requireOwner } from "@/lib/owner";
import { getVariantMeta } from "@/lib/resume";

export const metadata: Metadata = {
  title: "Applications",
};

const CHARTS: { id: ChartName; label: string }[] = [
  { id: "flow", label: "Flow" },
  { id: "weekly", label: "Per week" },
  { id: "status", label: "Status" },
];

const PILL_CLASSES = {
  accent: "pill pill--cobalt",
  accent2: "pill pill--teal",
  muted: "pill pill--slate",
};

export default async function AdminApplicationsPage({
  searchParams,
}: PageProps<"/admin/applications">) {
  await requireOwner();
  const { status } = await searchParams;
  const filter = typeof status === "string" && isApplicationStatus(status) ? status : null;
  const inputs = loadChartInputs();
  const all = inputs.applications;
  const shown = filter ? all.filter((a) => a.status === filter) : all;
  const count = (s: string) => all.filter((a) => a.status === s).length;

  // The charts always cover every application, whatever the filter.
  const panels = CHARTS.map(({ id, label }) => {
    const { scene } = buildChart(id, inputs);
    return { id, label, content: <ChartFigure wide={scene(WIDE)} narrow={scene(NARROW)} /> };
  });

  return (
    <>
      <AdminPageHead
        title="Applications"
        intro="Your job applications and where each one stands. Only you can see this; none of it is on the site."
      >
        <Link href="/admin/applications/new" className="btn btn--primary admin-btn">
          Add application
        </Link>
      </AdminPageHead>

      <ChartCarousel panels={panels} />

      <section className="admin-section" aria-labelledby="applications-title">
        <h2 id="applications-title">All applications</h2>
        <nav aria-label="Filter by status">
          <ul className="app-filter">
            <li>
              <Link
                href="/admin/applications"
                className="app-filter-link"
                aria-current={filter === null ? "page" : undefined}
              >
                All ({all.length})
              </Link>
            </li>
            {APPLICATION_STATUSES.map((s) => (
              <li key={s}>
                <Link
                  href={`/admin/applications?status=${s}`}
                  className="app-filter-link"
                  aria-current={filter === s ? "page" : undefined}
                >
                  {STATUS_LABELS[s]} ({count(s)})
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {shown.length === 0 ? (
          <p className="admin-muted">
            {all.length === 0 ? "No applications yet." : "None with this status."}
          </p>
        ) : (
          <ul className="admin-table">
            {shown.map((a) => (
              <li key={a.id} className="admin-table-row">
                <div className="admin-table-main">
                  <span className="admin-table-title">{a.company}</span>
                  <span>{a.role}</span>
                  <span className="admin-table-meta">
                    Applied {a.dateApplied}
                    {a.deadline ? `, deadline ${a.deadline}` : ""}
                    {a.location ? `, ${a.location}` : ""}
                  </span>
                  <span className="app-row-tags">
                    <span className={PILL_CLASSES[STATUS_TONES[a.status]]}>
                      {STATUS_LABELS[a.status]}
                    </span>
                    {a.resumeType && a.resumeVersion !== null && (
                      <a
                        href={`/admin/resume/${a.resumeType}/versions/${a.resumeVersion}/pdf?variant=private`}
                        className="app-row-link"
                      >
                        {getVariantMeta(a.resumeType).label} résumé v{a.resumeVersion}
                        <span className="sr-only"> sent to {a.company}</span>
                      </a>
                    )}
                  </span>
                </div>
                <div className="admin-table-actions">
                  {a.url && (
                    <a href={a.url} className="admin-btn" target="_blank" rel="noreferrer noopener">
                      Posting<span className="sr-only"> for {a.company} (opens in a new tab)</span>
                    </a>
                  )}
                  <Link href={`/admin/applications/${a.id}`} className="admin-btn">
                    Edit<span className="sr-only"> {a.company}</span>
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
