import { Suspense } from "react";

import { ResetPassword } from "@/components/auth/reset-password-form";
import { PublicPageShell } from "@/components/shell/public-page-shell";

export const metadata = { title: "New password" };

export default function ResetPasswordPage() {
  return (
    <PublicPageShell>
      <Suspense fallback={<main id="main-content" tabIndex={-1} className="min-h-[65vh]" />}>
        <ResetPassword />
      </Suspense>
    </PublicPageShell>
  );
}
