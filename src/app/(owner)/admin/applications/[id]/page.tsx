import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AdminPageHead } from "@/components/admin/AdminPageHead";
import { ApplicationEditor } from "@/components/admin/ApplicationEditor";
import { ConfirmForm } from "@/components/admin/ConfirmForm";
import { deleteApplicationAction } from "@/app/(owner)/admin/actions";
import { today } from "@/lib/admin/data";
import { actorLabel } from "@/lib/admin/fields";
import {
  loadApplication,
  loadResumeChoices,
  parseApplicationId,
} from "@/lib/applications/data";
import { STATUS_LABELS } from "@/lib/applications/statuses";
import { requireOwner } from "@/lib/owner";

export const metadata: Metadata = {
  title: "Edit application",
};

export default async function EditApplicationPage({
  params,
}: PageProps<"/admin/applications/[id]">) {
  const owner = await requireOwner();
  const id = parseApplicationId((await params).id);
  const application = id === null ? undefined : loadApplication(id);
  if (!application) notFound();
  // Newest change first.
  const history = [...application.history].reverse();
  return (
    <>
      <AdminPageHead
        title={application.company}
        intro={application.role}
        back={{ href: "/admin/applications", label: "Applications" }}
      >
        <ConfirmForm
          action={deleteApplicationAction}
          fields={{ csrf: owner.csrf, id: String(application.id) }}
          label="Delete application"
          confirmText="Delete this application? Its status history goes too, and it can't be brought back."
          confirmLabel="Yes, delete"
          danger
        />
      </AdminPageHead>
      <ApplicationEditor
        mode="edit"
        id={application.id}
        initial={{
          company: application.company,
          role: application.role,
          status: application.status,
          dateApplied: application.dateApplied ?? "",
          deadline: application.deadline ?? "",
          url: application.url ?? "",
          location: application.location ?? "",
          notes: application.notes ?? "",
          resumeType: application.resumeType ?? "",
          resumeVersion:
            application.resumeVersion === null ? "" : String(application.resumeVersion),
          contact: application.contact ?? "",
          workMode: application.workMode ?? "",
          payPackage: application.payPackage ?? "",
          appliedVia: application.appliedVia ?? "",
          term: application.term ?? "",
        }}
        csrf={owner.csrf}
        today={today()}
        resumeVersions={loadResumeChoices()}
      />
      <section className="admin-section" aria-labelledby="history-title">
        <h2 id="history-title">Status history</h2>
        <ul className="admin-table">
          {history.map((t) => (
            <li key={t.id} className="admin-table-row">
              <div className="admin-table-main">
                <span className="admin-table-title">
                  {t.from === null
                    ? `Started at ${STATUS_LABELS[t.to]}`
                    : t.from === t.to
                      ? `${STATUS_LABELS[t.to]}: update`
                      : `${STATUS_LABELS[t.from]} to ${STATUS_LABELS[t.to]}`}
                </span>
                <span className="admin-table-meta">
                  {t.at ?? "Day not recorded"}, by {actorLabel(t.actor)}
                </span>
                {t.note && <span>{t.note}</span>}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
