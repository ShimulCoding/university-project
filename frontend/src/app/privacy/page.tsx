import type { Metadata } from "next";
import Link from "next/link";

import { PublicPageShell } from "@/components/shell/public-page-shell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = {
  title: "How we use your information",
  description: "What this site keeps about you, why, and who can see it.",
};

const sections: { title: string; points: string[] }[] = [
  {
    title: "What we keep",
    points: [
      "Your account: name, Student ID, batch, department, section and email address. Your password is stored only in a scrambled form that nobody can read back.",
      "Your event registrations, including ones you cancel, and your phone number if you give one.",
      "The payment proofs you upload, with the payment method, reference and amount.",
      "Concerns you submit, with any evidence you attach.",
      "A security log of sign-ins and important actions, with the network address and browser that were used.",
    ],
  },
  {
    title: "Why we keep it",
    points: [
      "To register you for events and confirm your payment.",
      "To keep each event’s accounts correct, so they can be checked later.",
      "To answer your concerns.",
      "To protect accounts from misuse.",
    ],
  },
  {
    title: "Who can see it",
    points: [
      "The team assigned to an event sees what its role needs for that event. For example, the finance controller checks payment proofs.",
      "An event’s organizers can download its registration list to run the event. Every download is recorded.",
      "System administrators manage accounts and can read the security log.",
      "The public sees only approved totals in financial summaries. Names, Student IDs, contact details and payment proofs are never published.",
      "We do not sell your information, show advertising or use tracking cookies. The only cookies here keep you signed in.",
    ],
  },
  {
    title: "How it is protected",
    points: [
      "Connections are encrypted, and every uploaded file is scanned for viruses.",
      "Backups are encrypted, stored separately and replaced after about two months.",
      "Staff accounts need a second sign-in step.",
    ],
  },
  {
    title: "How long we keep it",
    points: [
      "Registrations, payment proofs and the security log are part of an event’s accounts. They are not deleted automatically.",
      "You can ask us to correct your details, or ask what we keep about you.",
    ],
  },
];

export default function PrivacyPage() {
  return (
    <PublicPageShell>
      <main id="main-content" tabIndex={-1} className="section-shell space-y-8 py-10 sm:py-14">
        <PageHeader
          eyebrow="Privacy"
          title="How we use your information"
          description="What this site keeps about you, why we need it, and who can see it."
        />
        <div className="grid items-start gap-6 lg:grid-cols-2">
          {sections.map((section) => (
            <Card key={section.title}>
              <CardHeader>
                <CardTitle>{section.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="list-disc space-y-3 pl-5 text-sm leading-7 text-muted-foreground">
                  {section.points.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
          <Card>
            <CardHeader>
              <CardTitle>Questions or corrections</CardTitle>
            </CardHeader>
            <CardContent className="text-sm leading-7 text-muted-foreground">
              Talk to the team of your event or to the MU CSE Society. If you have an account, you can also{" "}
              <Link href="/complaints/new" className="focus-ring rounded font-medium text-foreground underline underline-offset-4">
                send us a private message
              </Link>
              .
            </CardContent>
          </Card>
        </div>
      </main>
    </PublicPageShell>
  );
}
