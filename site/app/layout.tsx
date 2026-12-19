import type { ReactNode } from "react";

// Each language has its own root layout in app/[locale]; app/page.tsx
// renders its own <html> to pick one.
export default function RootLayout({ children }: { children: ReactNode }) {
  return children;
}
