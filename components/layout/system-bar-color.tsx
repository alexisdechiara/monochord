"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";

/**
 * Keeps the phone's status bar (`<meta name="theme-color">`) the colour
 * of the page. The server only knows the light theme; the visitor picks
 * dark in the browser. It shows most in the installed app, where that
 * bar sits right above the header.
 */
export function SystemBarColor() {
  const { resolvedTheme } = useTheme();
  const pathname = usePathname();
  useEffect(() => {
    // Next frame: next-themes changes the class on <html> in an effect
    // of its own, which runs after this one.
    const frame = requestAnimationFrame(() => {
      const color = getComputedStyle(document.body).backgroundColor;
      document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => meta.setAttribute("content", color));
    });
    return () => cancelAnimationFrame(frame);
  }, [resolvedTheme, pathname]);
  return null;
}
