/** The profile's pages: route + message key in the `Tabs` namespace. Client-safe. */
export const PROFILE_TABS = [
  { href: "/", key: "overview" },
  { href: "/listens", key: "listens" },
  { href: "/stats", key: "stats" },
  { href: "/loves", key: "loves" },
  { href: "/relations", key: "relations" },
] as const;

export type ProfileTabKey = (typeof PROFILE_TABS)[number]["key"];
