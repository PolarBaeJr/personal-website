import { Suspense } from "react";
import { io } from "next/cache";
import { ContactNote } from "@/components/ContactNote";
import { CopyButton } from "@/components/CopyButton";
import { EditLink } from "@/components/EditLink";
import { EmailLink } from "@/components/ObfuscatedEmail";
import { Skeleton } from "@/components/Skeleton";
import { displayUrl, type Site } from "@/content/site";
import { getSite } from "@/lib/content";
import { encodeEmail } from "@/lib/email-obfuscate";

const reasons = [
  "You need a teammate for a case competition or hackathon",
  "You're building something fun and want another pair of hands",
  "You want to nerd out about accounting, the CPA path or a coding project",
  "You're up for a coffee chat",
];

function ContactRows({ site }: { site: Site }) {
  return (
    <dl className="contact-rows">
      {site.emails.map((email) => {
        // Keys are serialised into the server payload, so key on the token.
        const encoded = encodeEmail(email.address);
        return (
          <div key={encoded} className="contact-row">
            <dt>{email.label}</dt>
            <dd className="contact-value">
              <EmailLink encoded={encoded} className="text-link" />
              <CopyButton text={encoded} encoded />
            </dd>
          </div>
        );
      })}
      {site.links.map((link) => (
        <div key={link.href} className="contact-row">
          <dt>{link.label}</dt>
          <dd>
            <a href={link.href} className="text-link">
              {displayUrl(link.href)}
            </a>
          </dd>
        </div>
      ))}
      <div className="contact-row">
        <dt>Location</dt>
        <dd>{site.location}</dd>
      </div>
    </dl>
  );
}

async function LiveContactRows() {
  await io();
  return <ContactRows site={await getSite()} />;
}

async function LiveContactNote() {
  await io();
  return <ContactNote to={encodeEmail((await getSite()).email)} />;
}

// Shared by /contact (h2 subheads) and the home page (h3, under its own h2).
export function ContactBlock({ headingLevel = 2 }: { headingLevel?: 2 | 3 }) {
  const H = headingLevel === 3 ? "h3" : "h2";
  return (
    <div className="contact-grid">
      <div className="contact-info">
        <H className="contact-subhead">Good reasons to reach out</H>
        <ul className="check-list">
          {reasons.map((reason) => (
            <li key={reason}>
              <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
                <path
                  d="M3 8.5 6.5 12 13 4.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              {reason}
            </li>
          ))}
        </ul>

        <EditLink href="/admin/site#edit-emails" label="Edit contact details" />
        <Suspense fallback={<Skeleton lines={5} />}>
          <LiveContactRows />
        </Suspense>
      </div>

      <section aria-labelledby="contact-note-heading">
        <H id="contact-note-heading" className="contact-subhead">
          Write me a note
        </H>
        <Suspense fallback={<Skeleton lines={6} minHeight="16rem" />}>
          <LiveContactNote />
        </Suspense>
      </section>
    </div>
  );
}
