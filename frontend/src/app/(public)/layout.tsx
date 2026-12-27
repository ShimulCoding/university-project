import { PublicPageShell } from "@/components/shell/public-page-shell";

/** The header and footer stay in place while the page between them changes. */
export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return <PublicPageShell>{children}</PublicPageShell>;
}
