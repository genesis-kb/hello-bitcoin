import type { Metadata } from "next";

// The page sets the real title once it has loaded. This route title differs from other routes', so
// leaving the page always replaces it.
export const metadata: Metadata = { title: "Problem editor · Hello Bitcoin" };

export default function Layout({ children }: LayoutProps<"/admin/problem">) {
  return children;
}
