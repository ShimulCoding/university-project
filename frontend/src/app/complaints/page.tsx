import Link from "next/link";
import { AlertTriangle, ArrowRight, MessageSquareText } from "lucide-react";

import { queryPage } from "@/lib/api/list";
import { ApiError } from "@/lib/api/shared";
import { getCurrentUser, listMyComplaints } from "@/lib/api/student";
import { formatDateTime, formatEnumLabel, getComplaintStateTone } from "@/lib/format";
import { PublicPageShell } from "@/components/shell/public-page-shell";
import { StudentAccessPanel } from "@/components/student/student-access-panel";
import { StudentSessionCard } from "@/components/student/student-session-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListPagination } from "@/components/ui/list-pagination";
import { PageHeader } from "@/components/ui/page-header";
import { StatePanel } from "@/components/ui/state-panel";

export const metadata = { title: "My complaints" };
export const dynamic = "force-dynamic";

export default async function MyComplaintsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  try {
    const [params, user] = await Promise.all([searchParams, getCurrentUser()]);
    if (!user) {
      return (
        <PublicPageShell>
          <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
            <PageHeader title="My complaints" description="Only you and the people who review a complaint can read it, so sign in first." />
            <div className="mt-8">
              <StudentAccessPanel title="Sign in to see your complaints" description="Use the account you sent the complaint with." />
            </div>
          </main>
        </PublicPageShell>
      );
    }
    const complaints = await listMyComplaints(queryPage(params.page));

    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <PageHeader
            title="My complaints"
            description="Open a complaint to read the answer or to write back."
            action={
              <Button asChild size="sm">
                <Link href="/complaints/new">Submit complaint<ArrowRight className="h-4 w-4" /></Link>
              </Button>
            }
          />
          <div className="mt-8 grid items-start gap-6 xl:grid-cols-[minmax(0,1.1fr)_360px]">
            <div className="space-y-4">
              {complaints.length === 0 ? (
                <StatePanel
                  icon={MessageSquareText}
                  title="You haven’t submitted a complaint yet"
                  description="If something went wrong, tell us. You will see the answer here."
                  action={<Button asChild size="sm"><Link href="/complaints/new">Submit complaint</Link></Button>}
                />
              ) : (
                <ul className="space-y-4">
                  {complaints.map((complaint) => (
                    <li key={complaint.id}>
                      <Link
                        href={`/complaints/${complaint.id}`}
                        className="focus-ring block rounded-2xl border border-border bg-panel p-5 transition-colors hover:border-primary/30"
                      >
                        <span className="flex flex-wrap items-center gap-2">
                          <Badge variant={getComplaintStateTone(complaint.state)}>{formatEnumLabel(complaint.state)}</Badge>
                          {complaint.lastMessage?.fromReviewer && complaint.state !== "CLOSED" ? <Badge variant="warning">They wrote to you</Badge> : null}
                        </span>
                        <span className="mt-3 block break-words text-lg font-semibold">{complaint.subject}</span>
                        <span className="mt-1 block text-sm leading-6 text-muted-foreground">
                          {complaint.reference}, {complaint.event?.title ?? "general complaint"}
                          <br />
                          Last change {formatDateTime(complaint.updatedAt)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              <ListPagination pagination={complaints.pagination} />
            </div>
            <StudentSessionCard user={user} />
          </div>
        </main>
      </PublicPageShell>
    );
  } catch (error) {
    return (
      <PublicPageShell>
        <main id="main-content" tabIndex={-1} className="section-shell py-12 sm:py-16">
          <StatePanel icon={AlertTriangle} tone="error" title="Your complaints could not be loaded" description={error instanceof ApiError ? error.message : "Please try again in a moment."} />
        </main>
      </PublicPageShell>
    );
  }
}
