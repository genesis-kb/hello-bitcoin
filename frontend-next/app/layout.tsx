import type { Metadata } from "next";
import { Fragment_Mono, Schibsted_Grotesk } from "next/font/google";
import "./globals.css";

// Fonts from the redesign: Schibsted Grotesk for text and headings, Fragment Mono for code.
// next/font downloads them at build time and serves them with the app (no Google request at runtime).
const schibsted = Schibsted_Grotesk({
  variable: "--font-schibsted",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
});

const fragment = Fragment_Mono({
  variable: "--font-fragment",
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
});

export const metadata: Metadata = {
  title: "Hello Bitcoin",
  description: "Learn Bitcoin by coding: hands-on exercises from books and conferences.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${schibsted.variable} ${fragment.variable} antialiased`}>
      <body className="min-h-screen">{children}</body>
    </html>
  );
}
