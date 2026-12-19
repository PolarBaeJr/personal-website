import type { Metadata } from "next";
import Link from "next/link";
import { AdminPageHead } from "@/components/admin/AdminPageHead";
import { ChartCarousel } from "@/components/admin/ChartCarousel";
import { ChartFigure } from "@/components/charts/ChartFigure";
import { buildChart, type ChartName } from "@/lib/applications/charts/build";
import { NARROW, WIDE } from "@/lib/applications/charts/scene";
import { formatWhen } from "@/lib/admin/fields";
import {
  loadChartInputs,
  loadSyncStatus,
  loadTerms,
  parseTermParam,
} from "@/lib/applications/data";
import type { Application } from "@/lib/applications/schema";
import {
  APPLICATION_STATUSES,
  STATUS_LABELS,
  STATUS_TONES,
  WORK_MODE_LABELS,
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
  bad: "pill pill--rose",
};

// A link to the list with these two filters. An empty term means the
// applications that have no term.
function listHref(status: string | null, term: string | null | undefined): string {
  const query = [
    status === null ? "" : `status=${status}`,
    term === undefined ? "" : `term=${encodeURIComponent(term ?? "")}`,
  ]
    .filter(Boolean)
    .join("&");
  return query ? `/admin/applications?${query}` : "/admin/applications";
}

// The small line under each row. Never the contact: that is on the form
// only.
function metaLine(a: Application): string {
  const parts =
    a.status === "saved"
      ? [a.deadline ? `Closes ${a.deadline}` : "No closing date"]
      : [
          a.dateApplied ? `Applied ${a.dateApplied}` : "Applied, date not recorded",
          a.deadline ? `deadline ${a.deadline}` : "",
        ];
  parts.push(a.term ?? "", a.workMode ? WORK_MODE_LABELS[a.workMode] : "", a.location ?? "");
  return parts.filter(Boolean).join(", ");
}

export default async function AdminApplicationsPage({
  searchParams,
}: PageProps<"/admin/applications">) {
  await requireOwner();
  const { status, term } = await searchParams;
  const filter = typeof status === "string" && isApplicationStatus(status) ? status : null;
  // undefined: every term. null: the applications with no term.
  const termFilter = typeof term === "string" ? parseTermParam(term) : undefined;
  const everything = loadChartInputs();
  const terms = loadTerms();
  const sync = loadSyncStatus();
  const noTerm = everything.applications.filter((a) => a.term === null).length;
  const all =
    termFilter === undefined
      ? everything.applications
      : everything.applications.filter((a) => a.term === termFilter);
  const shown = filter ? all.filter((a) => a.status === filter) : [...all];
  // Saved jobs: the one that closes soonest first, those with no closing
  // date last.
  if (filter === "saved") {
    shown.sort((a, b) => (a.deadline ?? "9999").localeCompare(b.deadline ?? "9999") || b.id - a.id);
  }
  const count = (s: string) => all.filter((a) => a.status === s).length;

  // The charts follow the term, but not the status filter.
  const scope = termFilter === undefined ? undefined : (termFilter ?? "no term");
  const inputs = { ...everything, applications: all };
  const panels = CHARTS.map(({ id, label }) => {
    const { scene } = buildChart(id, inputs, scope);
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

      <section className="admin-section app-sync" aria-labelledby="sync-title">
        <h2 id="sync-title">Google Sheet</h2>
        {sync === null ? (
          <p>Not synced yet. Ask Claude to sync your applications with your Google Sheet.</p>
        ) : (
          <p>
            Last synced with your Google Sheet: {formatWhen(sync.appliedAt)}. {sync.summary.added}{" "}
            added, {sync.summary.updated} updated from the sheet, {sync.summary.sentBack} sent back
            to the sheet, {sync.summary.needLook} need a look.
          </p>
        )}
        {sync !== null && sync.waiting > 0 && (
          <p>
            {sync.waiting === 1
              ? "1 application here has changes waiting to go to the sheet."
              : `${sync.waiting} applications here have changes waiting to go to the sheet.`}
          </p>
        )}
        <p className="admin-muted">
          Changes you make here are copied to the sheet the next time Claude runs a sync. The sheet
          is the master copy: if the same thing changed in both places, the sheet wins.
        </p>
      </section>

      <section className="admin-section" aria-labelledby="applications-title">
        <h2 id="applications-title">All applications</h2>
        <nav aria-label="Filter by status">
          <ul className="app-filter">
            <li>
              <Link
                href={listHref(null, termFilter)}
                className="app-filter-link"
                aria-current={filter === null ? "page" : undefined}
              >
                All ({all.length})
              </Link>
            </li>
            {APPLICATION_STATUSES.map((s) => (
              <li key={s}>
                <Link
                  href={listHref(s, termFilter)}
                  className="app-filter-link"
                  aria-current={filter === s ? "page" : undefined}
                >
                  {STATUS_LABELS[s]} ({count(s)})
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        {(terms.length > 0 || termFilter !== undefined) && (
          <nav aria-label="Filter by term">
            <ul className="app-filter">
              <li>
                <Link
                  href={listHref(filter, undefined)}
                  className="app-filter-link"
                  aria-current={termFilter === undefined ? "page" : undefined}
                >
                  All terms ({everything.applications.length})
                </Link>
              </li>
              {terms.map((t) => (
                <li key={t.term}>
                  <Link
                    href={listHref(filter, t.term)}
                    className="app-filter-link"
                    aria-current={termFilter === t.term ? "page" : undefined}
                  >
                    {t.term} ({t.count})
                  </Link>
                </li>
              ))}
              {(noTerm > 0 || termFilter === null) && (
                <li>
                  <Link
                    href={listHref(filter, null)}
                    className="app-filter-link"
                    aria-current={termFilter === null ? "page" : undefined}
                  >
                    No term ({noTerm})
                  </Link>
                </li>
              )}
            </ul>
          </nav>
        )}
        {shown.length === 0 ? (
          <p className="admin-muted">
            {everything.applications.length === 0
              ? "No applications yet."
              : filter === null
                ? "None for this term."
                : termFilter === undefined
                  ? "None with this status."
                  : "None with this status for this term."}
          </p>
        ) : (
          <ul className="admin-table">
            {shown.map((a) => (
              <li key={a.id} className="admin-table-row">
                <div className="admin-table-main">
                  <span className="admin-table-title">{a.company}</span>
                  <span>{a.role}</span>
                  <span className="admin-table-meta">{metaLine(a)}</span>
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
