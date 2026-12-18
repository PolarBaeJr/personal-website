// Plain-language names for every stored field, and friendlier versions of
// the validation messages, for the admin pages. Pure, so client forms can
// import it.

export const FIELD_LABELS: Record<string, string> = {
  // site
  tagline: "Tagline",
  now: "Status line on your home page",
  about: "About you",
  focus: "Focus items",
  email: "Main email",
  emails: "Emails",
  links: "Links",
  location: "Location",
  footerLines: "Footer lines",
  avatar: "Photo",
  address: "Email address",
  // home
  projects: "Projects",
  experience: "Experience",
  mode: "Which jobs",
  picks: "Chosen jobs",
  balance: "T-account",
  accounting: "Accounting side",
  building: "Building side",
  // about
  competitions: "Case competitions and awards",
  clubs: "Clubs",
  hobbies: "Hobbies",
  testimonials: "Testimonials",
  name: "Name",
  role: "Role",
  result: "Result or award",
  start: "Start",
  end: "End",
  blurb: "Description",
  image: "Photo",
  src: "Photo file",
  alt: "Photo description",
  width: "Photo width",
  height: "Photo height",
  quote: "Quote",
  org: "Organisation",
  // projects
  slug: "Web address",
  title: "Title",
  summary: "One-line summary",
  description: "Description",
  category: "Category",
  tags: "Tags",
  kind: "Link type",
  draft: "Draft",
  images: "Photos",
  // socials
  rows: "Rows",
  icon: "Icon",
  quick: "Small icon under your name",
  copy: "Text to copy",
  include: "Your emails",
  // shared
  label: "Label",
  href: "Link",
  hidden: "Hidden from the site",
  // posts
  date: "Date",
  body: "Post text",
  // applications (role is above)
  company: "Company",
  status: "Status",
  dateApplied: "Date applied",
  deadline: "Deadline",
  url: "Link to the posting",
  notes: "Notes",
  resumeType: "Résumé sent",
  resumeVersion: "Résumé version",
  statusDate: "Date of this change",
  statusNote: "Note about this change",
  contact: "Point of contact",
  workMode: "Work mode",
  payPackage: "Pay package",
  appliedVia: "Applied via",
  term: "Term",
};

export const SECTION_LABELS: Record<string, string> = {
  site: "About you and contact details",
  home: "Home page",
  about: "Other involvements page",
  projects: "Projects",
  socials: "Links page",
};

// "post:my-post" -> "Post: my-post"
export function sectionLabel(section: string): string {
  if (section.startsWith("post:")) return `Post: ${section.slice("post:".length)}`;
  return SECTION_LABELS[section] ?? section;
}

export function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? key;
}

// "clubs[2].name" -> "Clubs, item 3, Name"
export function describePath(path: string): string {
  if (!path) return "This page";
  return path
    .split(/\.|(?=\[)/)
    .map((part) => {
      const index = /^\[(\d+)\]$/.exec(part);
      return index ? `item ${Number(index[1]) + 1}` : fieldLabel(part);
    })
    .join(", ");
}

// The patterns starting with a capital match zod's own default wording, not
// messages written in this repo, so check them whenever zod is upgraded.
const MESSAGES: [RegExp, string][] = [
  [/^must not be empty$/, "This can't be empty."],
  [/^Invalid input: expected \w+, received undefined$/, "This is required."],
  [/^Invalid option: expected one of /, "Pick one of the options."],
  [/^Invalid email address$/, "This isn't a valid email address."],
  [/^must start with "\/" or "https:\/\/"$/, 'Links start with "https://", or "/" for a page on this site.'],
  [/^must start with "\/"$/, 'This must start with "/".'],
  [/^must be one of emails\[\]\.address$/, "Pick one of your email addresses."],
  [/^duplicate slug$/, "Another project already uses this web address."],
  [/^must be lowercase words joined by hyphens$/, "Use lowercase letters, numbers and hyphens, like my-project."],
  [/^must be a project slug$/, "Pick one of your projects."],
  [/^must be a real date written YYYY-MM-DD$/, "Pick a real date."],
  [/^must not contain an email address$/, "This can't contain an email address."],
  [/^must not contain a phone number$/, "This can't contain a phone number."],
  [/^must not contain a LinkedIn URL$/, "This can't contain a LinkedIn link."],
  [/^must not contain the private phone number or address$/, "This can't contain your private phone number or address."],
  [/^Too small: expected array to have >=1 items$/, "Add at least one."],
  [/^Too big: expected string to have <=\d+ characters$/, "This is too long."],
  [/^must be at most \d+ bytes$/, "This post is too long."],
  [/^must be \/hobbies\//, "This photo isn't one uploaded here. Upload it again."],
  [/^width and height go together$/, "Upload the photo again."],
  [/^must start with "http:\/\/" or "https:\/\/"$/, 'Links start with "https://".'],
  [
    /^must not be before the previous status change \((.+)\)$/,
    "This is earlier than the status change before it. Pick that day or a later one.",
  ],
  [
    /^must not be after the next status change \((.+)\)$/,
    "This is later than the first status change in the history. Pick that day or an earlier one.",
  ],
  [
    /^must not be before the status change before it \((.+)\)$/,
    "This is earlier than the status change before it. Pick that day or a later one.",
  ],
  [
    /^a saved job has no applied date$/,
    "Saved jobs have no applied date. Pick another status first.",
  ],
  [/^only goes with a change of status$/, "This is only saved when the status changes."],
  [/^this résumé type has no version yet$/, "That résumé has no version yet. Pick another, or None."],
  [/^the \w+ résumé has no version \d+$/, "That résumé version doesn't exist. Pick another."],
  [/^needs resumeType too$/, "Pick which résumé first."],
  [/^clear resumeType and resumeVersion together$/, "Pick a résumé and a version, or None."],
  [/^send at least one field$/, "Nothing was changed."],
];

export function friendlyMessage(message: string): string {
  for (const [re, text] of MESSAGES) if (re.test(message)) return text;
  const clean = message.trim();
  return /[.!?]$/.test(clean) ? clean : `${clean}.`;
}

// Created/updated times are SQLite UTC "YYYY-MM-DD HH:MM:SS".
export function formatWhen(value: string): string {
  return `${value.slice(0, 16)} UTC`;
}

export function actorLabel(actor: string): string {
  if (actor === "admin") return "You (admin)";
  if (actor === "seed") return "Starting copy";
  if (actor === "api") return "API";
  if (actor === "claude-app") return "Claude (connected app)";
  if (actor === "sheet") return "The Google Sheet";
  return actor;
}
