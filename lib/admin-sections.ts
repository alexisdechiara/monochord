/**
 * Sections of the admin space, in display order. Pure: used by the
 * server layout and the client tabs.
 */
export const ADMIN_SECTIONS = ["appearance", "layout", "instance", "data", "ai"] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];

export const adminHref = (s: AdminSection) => `/admin/${s}`;
