import type { Metadata } from "next";
import { AdminPageHead } from "@/components/admin/AdminPageHead";
import { ApplicationEditor } from "@/components/admin/ApplicationEditor";
import { today } from "@/lib/admin/data";
import { loadResumeChoices } from "@/lib/applications/data";
import { requireOwner } from "@/lib/owner";

export const metadata: Metadata = {
  title: "Add application",
};

export default async function NewApplicationPage() {
  const owner = await requireOwner();
  const now = today();
  return (
    <>
      <AdminPageHead
        title="Add application"
        back={{ href: "/admin/applications", label: "Applications" }}
      />
      <ApplicationEditor
        mode="create"
        initial={{
          company: "",
          role: "",
          status: "applied",
          dateApplied: now,
          deadline: "",
          url: "",
          location: "",
          notes: "",
          resumeType: "",
          resumeVersion: "",
          contact: "",
          workMode: "",
          payPackage: "",
          appliedVia: "",
          term: "",
        }}
        csrf={owner.csrf}
        today={now}
        resumeVersions={loadResumeChoices()}
      />
    </>
  );
}
