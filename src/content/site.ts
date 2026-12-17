import type { Site } from "@/lib/content-store/schema";

export type { Site, SiteEmail, SiteLink } from "@/lib/content-store/schema";

// Fixed in code: root metadata, the header, the /socials initials and the
// T-account total read these at build time.
export const siteIdentity = {
  name: "Matthew Cheng",
  description: "Accounting student who also builds software.",
};

// Seed for the "site" section. The live copy is in the content DB; edit it
// through the API (or MCP). Changes here reach the DB only through
// reset_content_to_seed.
export const siteSeed: Site = {
  tagline: "Accounting student who also builds software.",
  now: "",
  focus: ["Accounting", "CPA path", "Coding projects"],
  about: [
    "I'm a third-year student at SFU's Beedie School of Business, studying accounting and working toward my CPA.",
    "Outside of class I build coding projects, and I like understanding how the code behind them works.",
  ],
  email: "matthewcheng833@gmail.com",
  emails: [
    { label: "Email", address: "matthewcheng833@gmail.com" },
    { label: "School email", address: "wkc10@sfu.ca" },
  ],
  links: [
    {
      label: "LinkedIn",
      href: "https://www.linkedin.com/in/matthew-cheng-79b382292/",
    },
    { label: "GitHub", href: "https://github.com/PolarBaeJr" },
  ],
  location: "Burnaby, BC",
  footerLines: [
    "Accounting student, SFU Beedie School of Business",
    "Burnaby, BC",
  ],
};

export { isNavGroup, nav, navPages } from "./nav";
export type { NavEntry, NavGroup, NavItem } from "./nav";

// "https://github.com/PolarBaeJr" -> "github.com/PolarBaeJr"
export function displayUrl(href: string): string {
  return href.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
}
