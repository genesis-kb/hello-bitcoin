import type { Metadata } from "next";

// The page sets the real title once it has loaded (the problem's name). This route title differs from
// other routes', so leaving the page always replaces it.
export const metadata: Metadata = { title: "Problem · Hello Bitcoin" };

export default function Layout({ children }: LayoutProps<"/problem">) {
  return children;
}
