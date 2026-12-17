import { EmailLink } from "@/components/ObfuscatedEmail";
import type { SiteEmail, SiteLink } from "@/content/site";
import { encodeEmail } from "@/lib/email-obfuscate";

type Props = {
  emails: SiteEmail[];
  links: SiteLink[];
  className?: string;
  linkClassName?: string;
};

export function ContactLinks({ emails, links, className, linkClassName }: Props) {
  return (
    <ul className={className}>
      {emails.map((email) => {
        // Keys are serialised into the server payload, so key on the token.
        const encoded = encodeEmail(email.address);
        return (
          <li key={encoded}>
            <EmailLink encoded={encoded} className={linkClassName} />
          </li>
        );
      })}
      {links.map((link) => (
        <li key={link.href}>
          <a href={link.href} className={linkClassName}>
            {link.label}
          </a>
        </li>
      ))}
    </ul>
  );
}
