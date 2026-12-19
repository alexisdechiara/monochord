import Link from "next/link";
import "./globals.css";

export default function NotFound() {
  return (
    <html lang="en">
      <body className="bg-background text-foreground grid min-h-dvh place-items-center p-8 font-sans">
        <div className="text-center">
          <p className="text-primary text-sm font-medium">404</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Page not found · Page introuvable</h1>
          <p className="mt-6 flex justify-center gap-4 text-sm">
            <Link className="underline underline-offset-4" href="/en/">English</Link>
            <Link className="underline underline-offset-4" href="/fr/">Français</Link>
          </p>
        </div>
      </body>
    </html>
  );
}
