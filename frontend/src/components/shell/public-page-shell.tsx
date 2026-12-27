import { readSessionCookies } from "@/lib/session-server";
import { PublicFooter } from "@/components/shell/public-footer";
import { PublicHeader } from "@/components/shell/public-header";

export async function PublicPageShell({ children }: { children: React.ReactNode }) {
  const { signedIn } = await readSessionCookies();
  return (
    <div className="page-tint min-h-screen">
      <PublicHeader signedIn={signedIn} />
      <div className="public-content relative">{children}</div>
      <PublicFooter />
    </div>
  );
}
