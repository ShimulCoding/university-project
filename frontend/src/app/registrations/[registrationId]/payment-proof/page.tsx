import Link from "next/link";
import { AlertTriangle, ArrowLeft, ShieldCheck } from "lucide-react";
import { notFound } from "next/navigation";

import { getCurrentUser, getRegistration } from "@/lib/api/student";
import { ApiError } from "@/lib/api/shared";
import { formatEnumLabel, getPaymentStateTone } from "@/lib/format";
import { PaymentInstructions } from "@/components/student/next-step-card";
import { PaymentProofForm } from "@/components/student/payment-proof-form";
import { ParticipationSteps } from "@/components/student/participation-steps";
import { StudentAccessPanel } from "@/components/student/student-access-panel";
import { StudentSessionCard } from "@/components/student/student-session-card";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const dynamic = "force-dynamic";

export default async function PaymentProofPage({
  params,
}: {
  params: Promise<{ registrationId: string }>;
}) {
  const { registrationId } = await params;

  try {
    const user = await getCurrentUser();

    if (!user) {
      return (
        <PublicPageShell>
          <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
            <PageHeader
              eyebrow="Payment proof"
              title="Sign in to submit payment proof"
              description="A payment proof belongs to your own registration, so sign in with your student account first."
            />
            <div className="mt-8">
              <StudentAccessPanel
                title="Sign in to continue"
                description="Use the account you registered with."
              />
            </div>
          </main>
        </PublicPageShell>
      );
    }

    const registration = await getRegistration(registrationId);
    const blocked = !registration.paymentRequired
      ? { tone: "success" as const, title: "This event is free", description: "There is nothing to pay. Your seat is confirmed." }
      : registration.paymentState === "VERIFIED"
        ? { tone: "success" as const, title: "Your payment is already confirmed", description: "You do not need to send anything else." }
        : registration.paymentState === "PENDING_VERIFICATION"
          ? { tone: "warning" as const, title: "We are still checking your last proof", description: "Wait for the result before you send another one." }
          : null;

    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <PageHeader
            eyebrow="Payment proof"
            title={`Your payment for ${registration.event.title}`}
            description={`Registration code ${registration.registrationCode}. Pay first, then fill in this form.`}
            action={
              registration.paymentRequired ? (
                <Badge variant={getPaymentStateTone(registration.paymentState)}>
                  {formatEnumLabel(registration.paymentState)}
                </Badge>
              ) : undefined
            }
          />

          <div className="mt-6"><ParticipationSteps current={2} complete={blocked?.tone === "success"} paymentRequired={registration.paymentRequired} /></div>

          <div className="mt-8 grid items-start gap-6 xl:grid-cols-[minmax(0,1.1fr)_360px]">
            <div className="space-y-6">
              <Link href={`/registrations/${registration.id}`} className="focus-ring flex w-fit items-center gap-2 rounded-lg text-sm font-medium text-muted-foreground hover:text-success">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to my registration
              </Link>
              {blocked ? (
                <StatePanel icon={blocked.tone === "success" ? ShieldCheck : AlertTriangle} tone={blocked.tone} title={blocked.title} description={blocked.description} />
              ) : (
                <>
                  <PaymentInstructions event={registration.event} />
                  <PaymentProofForm registrationId={registration.id} fee={registration.event.registrationFee} />
                </>
              )}
            </div>

            <StudentSessionCard user={user} />
          </div>
        </main>
      </PublicPageShell>
    );
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      notFound();
    }

    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <PageHeader
            eyebrow="Payment proof"
            title="Payment proof could not be prepared"
            description="The private registration context for this proof submission is not available right now."
          />
          <div className="mt-10">
            <StatePanel
              icon={AlertTriangle}
              tone="error"
              title="Payment proof submission is unavailable"
              description={
                error instanceof ApiError
                  ? error.message
                  : "An unexpected error prevented the payment-proof flow from loading."
              }
            />
          </div>
        </main>
      </PublicPageShell>
    );
  }
}
