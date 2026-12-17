// Kept apart from site.ts: NavLinks is a client component, and importing nav
// from site.ts would pull the seed email addresses into the client bundle.
export type NavItem = {
  label: string;
  href: string;
};

export type NavGroup = {
  label: string;
  items: NavItem[];
  // A page that sums the group up. The footer links to it instead of
  // listing every item; the header menu leaves it out.
  overview?: string;
};

export type NavEntry = NavItem | NavGroup;

// Header menu. A plain line is a link; a line with `items` is a dropdown.
// The footer lists every page from here automatically.
// Add a page = add one line (and its route folder).
export const nav: NavEntry[] = [
  {
    label: "About me",
    items: [
      { label: "Other involvements", href: "/about" },
      { label: "Blog", href: "/blog" },
      { label: "Contact", href: "/contact" },
      { label: "Socials", href: "/socials" },
    ],
  },
  { label: "Projects", href: "/projects" },
  {
    label: "Résumé",
    overview: "/resume",
    items: [
      { label: "Accounting", href: "/resume/accounting" },
      { label: "Auditing", href: "/resume/auditing" },
      { label: "Finance", href: "/resume/finance" },
      { label: "Tech", href: "/resume/tech" },
      { label: "General", href: "/resume/general" },
    ],
  },
  { label: "Playground", href: "/playground" },
];

export function isNavGroup(entry: NavEntry): entry is NavGroup {
  return "items" in entry;
}

export const navPages: NavItem[] = nav.flatMap((entry) => {
  if (!isNavGroup(entry)) return [entry];
  return entry.overview
    ? [{ label: entry.label, href: entry.overview }]
    : entry.items;
});
