"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { EditorForm } from "@/components/admin/EditorForm";
import { Select, TextArea, TextField } from "@/components/admin/Fields";
import { useSaveForm } from "@/components/admin/useSaveForm";
import { saveApplicationAction } from "@/app/(owner)/admin/actions";
import {
  APPLICATION_STATUSES,
  STATUS_LABELS,
  WORK_MODES,
  WORK_MODE_LABELS,
  type ApplicationStatus,
  type WorkMode,
} from "@/lib/applications/statuses";
import type { ResumeType } from "@/lib/resume-types";

// The form's working copy: every field as the text in its input.
export type ApplicationDraft = {
  company: string;
  role: string;
  status: ApplicationStatus;
  dateApplied: string;
  deadline: string;
  url: string;
  location: string;
  notes: string;
  resumeType: ResumeType | "";
  resumeVersion: string;
  contact: string;
  workMode: WorkMode | "";
  payPackage: string;
  appliedVia: string;
  term: string;
};

type ResumeChoice = {
  type: ResumeType;
  label: string;
  versions: { versionNo: number; note: string; isCurrent: boolean }[];
};

const STATUS_OPTIONS = APPLICATION_STATUSES.map((status) => ({
  value: status,
  label: STATUS_LABELS[status],
}));

const WORK_MODE_OPTIONS: { value: WorkMode | ""; label: string }[] = [
  { value: "", label: "Not set" },
  ...WORK_MODES.map((mode) => ({ value: mode, label: WORK_MODE_LABELS[mode] })),
];

// A saved job has no applied date, and an empty date means the day isn't
// known.
function required(draft: ApplicationDraft) {
  return {
    company: draft.company.trim(),
    role: draft.role.trim(),
    status: draft.status,
    dateApplied: draft.status === "saved" ? null : draft.dateApplied || null,
  };
}

function resumeVersion(draft: ApplicationDraft): number | undefined {
  return draft.resumeType && draft.resumeVersion ? Number(draft.resumeVersion) : undefined;
}

// A new application: blank optional fields are left out.
function serializeCreate(draft: ApplicationDraft) {
  return {
    ...required(draft),
    deadline: draft.deadline || undefined,
    url: draft.url.trim() || undefined,
    location: draft.location.trim() || undefined,
    notes: draft.notes.trim() || undefined,
    contact: draft.contact.trim() || undefined,
    workMode: draft.workMode || undefined,
    payPackage: draft.payPackage.trim() || undefined,
    appliedVia: draft.appliedVia.trim() || undefined,
    term: draft.term.trim() || undefined,
    resumeType: draft.resumeType || undefined,
    resumeVersion: resumeVersion(draft),
  };
}

// A change: blank optional fields are sent as null, which clears them.
function serializeEdit(draft: ApplicationDraft) {
  return {
    ...required(draft),
    deadline: draft.deadline || null,
    url: draft.url.trim() || null,
    location: draft.location.trim() || null,
    notes: draft.notes.trim() || null,
    contact: draft.contact.trim() || null,
    workMode: draft.workMode || null,
    payPackage: draft.payPackage.trim() || null,
    appliedVia: draft.appliedVia.trim() || null,
    term: draft.term.trim() || null,
    resumeType: draft.resumeType || null,
    resumeVersion: draft.resumeType ? resumeVersion(draft) : null,
  };
}

export function ApplicationEditor({
  mode,
  id,
  initial,
  csrf,
  today,
  resumeVersions,
}: {
  mode: "create" | "edit";
  id?: number;
  initial: ApplicationDraft;
  csrf: string;
  today: string;
  resumeVersions: ResumeChoice[];
}) {
  const router = useRouter();
  // The day and note of a status change are kept apart from the working
  // copy: they describe one save, so they must not count as unsaved changes
  // once it is done.
  const [statusDate, setStatusDate] = useState(today);
  const [statusNote, setStatusNote] = useState("");
  const form = useSaveForm({
    initial,
    version: null,
    serialize: mode === "create" ? serializeCreate : serializeEdit,
    action: saveApplicationAction,
    onSaved:
      mode === "create"
        ? () => router.push("/admin/applications")
        : () => {
            setStatusDate(today);
            setStatusNote("");
            // The status history under the form is rendered on the server.
            router.refresh();
          },
  });
  const { data, setData } = form;
  const savedStatus = (JSON.parse(form.state.savedJson) as { status: ApplicationStatus }).status;
  const statusChanged = mode === "edit" && data.status !== savedStatus;
  const versions = resumeVersions.find((choice) => choice.type === data.resumeType)?.versions ?? [];

  // Leaving Saved means it was sent: start the applied date at today.
  function pickStatus(status: ApplicationStatus) {
    const sent = data.status === "saved" && status !== "saved" && !data.dateApplied;
    setData({ ...data, status, dateApplied: sent ? today : data.dateApplied });
  }

  function pickResume(resumeType: ResumeType | "") {
    const list = resumeVersions.find((choice) => choice.type === resumeType)?.versions ?? [];
    const version = list.find((v) => v.isCurrent) ?? list[0];
    setData({ ...data, resumeType, resumeVersion: version ? String(version.versionNo) : "" });
  }

  return (
    <EditorForm
      form={form}
      csrf={csrf}
      hidden={{
        mode,
        id: id === undefined ? "" : String(id),
        statusDate: statusChanged ? statusDate : "",
        statusNote: statusChanged ? statusNote : "",
      }}
      showNote={false}
      saveLabel={mode === "create" ? "Add application" : "Save"}
    >
      <section className="admin-fieldset" aria-label="The job">
        <div className="admin-field-row">
          <TextField
            label="Company"
            path="company"
            value={data.company}
            onChange={(company) => setData({ ...data, company })}
          />
          <TextField
            label="Role"
            path="role"
            value={data.role}
            onChange={(role) => setData({ ...data, role })}
          />
        </div>
        <div className="admin-field-row">
          <TextField
            label="Link to the posting"
            type="url"
            path="url"
            placeholder="https://"
            value={data.url}
            onChange={(url) => setData({ ...data, url })}
          />
          <TextField
            label="Location"
            path="location"
            value={data.location}
            onChange={(location) => setData({ ...data, location })}
          />
        </div>
        <div className="admin-field-row">
          <Select
            label="Work mode"
            path="workMode"
            value={data.workMode}
            onChange={(workMode) => setData({ ...data, workMode })}
            options={WORK_MODE_OPTIONS}
          />
          <TextField
            label="Term"
            path="term"
            hint="Like 2027-01 Spring."
            value={data.term}
            onChange={(term) => setData({ ...data, term })}
          />
          <TextField
            label="Pay package"
            path="payPackage"
            value={data.payPackage}
            onChange={(payPackage) => setData({ ...data, payPackage })}
          />
        </div>
        <div className="admin-field-row">
          <TextField
            label="Point of contact"
            path="contact"
            value={data.contact}
            onChange={(contact) => setData({ ...data, contact })}
          />
          <TextField
            label="Applied via"
            path="appliedVia"
            value={data.appliedVia}
            onChange={(appliedVia) => setData({ ...data, appliedVia })}
          />
        </div>
      </section>

      <section className="admin-fieldset" aria-label="Progress">
        <div className="admin-field-row">
          <Select
            label="Status"
            path="status"
            hint={
              mode === "edit"
                ? "Changing this adds a line to the status history below."
                : undefined
            }
            value={data.status}
            onChange={pickStatus}
            options={STATUS_OPTIONS}
          />
          {data.status !== "saved" && (
            <TextField
              label="Date applied"
              type="date"
              path="dateApplied"
              hint="Leave empty if you don't know the day."
              value={data.dateApplied}
              onChange={(dateApplied) => setData({ ...data, dateApplied })}
            />
          )}
          <TextField
            label="Deadline"
            type="date"
            path="deadline"
            hint="Optional."
            value={data.deadline}
            onChange={(deadline) => setData({ ...data, deadline })}
          />
        </div>
        {data.status === "saved" && (
          <p className="admin-hint">Saved jobs have no applied date yet.</p>
        )}
        {statusChanged && (
          <div className="admin-field-row">
            <TextField
              label="Date of this change"
              type="date"
              path="statusDate"
              hint={`When it became ${STATUS_LABELS[data.status]}. It can be in the past.`}
              value={statusDate}
              onChange={setStatusDate}
            />
            <TextField
              label="Note about this change"
              path="statusNote"
              hint="Optional."
              value={statusNote}
              onChange={setStatusNote}
            />
          </div>
        )}
      </section>

      <section className="admin-fieldset" aria-label="Résumé and notes">
        <div className="admin-field-row">
          <Select
            label="Résumé sent"
            path="resumeType"
            value={data.resumeType}
            onChange={pickResume}
            options={[
              { value: "", label: "None" },
              ...resumeVersions.map((choice) => ({ value: choice.type, label: choice.label })),
            ]}
          />
          {data.resumeType && (
            <Select
              label="Résumé version"
              path="resumeVersion"
              value={data.resumeVersion}
              onChange={(resumeVersion) => setData({ ...data, resumeVersion })}
              options={
                versions.length === 0
                  ? [{ value: "", label: "No versions yet" }]
                  : versions.map((v) => ({
                      value: String(v.versionNo),
                      label: `Version ${v.versionNo}${v.isCurrent ? " (live now)" : ""}${
                        v.note ? `: ${v.note}` : ""
                      }`,
                    }))
              }
            />
          )}
        </div>
        <TextArea
          label="Notes"
          path="notes"
          hint="Only you see these."
          value={data.notes}
          rows={6}
          onChange={(notes) => setData({ ...data, notes })}
        />
      </section>
    </EditorForm>
  );
}
