import type { Metadata } from "next";

// The page sets the real title once it has loaded ("Programming Bitcoin · Hello Bitcoin"). This route
// title differs from other routes', so leaving the page always replaces it.
export const metadata: Metadata = { title: "Book · Hello Bitcoin" };

export default function Layout({ children }: LayoutProps<"/book">) {
  return children;
}
