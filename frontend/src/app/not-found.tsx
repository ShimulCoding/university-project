import { NotFoundMessage } from "@/components/shell/not-found-message";
import { PublicPageShell } from "@/components/shell/public-page-shell";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return <PublicPageShell><NotFoundMessage /></PublicPageShell>;
}
