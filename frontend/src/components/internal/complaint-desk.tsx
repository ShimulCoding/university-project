import Link from "next/link";
import { AlertTriangle, CheckCheck, SearchX, ShieldAlert } from "lucide-react";

import { isSystemAdmin } from "@/lib/access";
import { listComplaintReviewQueue } from "@/lib/api/internal";
import { queryPage } from "@/lib/api/list";
import { ApiError } from "@/lib/api/shared";
import { getComplaint } from "@/lib/api/student";
import { waitsForReviewer } from "@/lib/complaints";
import { buildRelativeHref } from "@/lib/detail-query";
import { formatDateTime, formatEnumLabel, getComplaintStateTone } from "@/lib/format";
import type { ComplaintRecord, EventSummary, UserProfile } from "@/types";
import { ComplaintConversation, ComplaintEvidence } from "@/components/complaints/conversation";
import { ComplaintAnswerCard, PassComplaintCard } from "@/components/internal/complaints-actions";
import { FilterCard } from "@/components/internal/filter-card";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { InfoItem } from "@/components/ui/info-item";
import { Input } from "@/components/ui/input";
import { ListPagination } from "@/components/ui/list-pagination";
import { Select } from "@/components/ui/select";
import { StatePanel } from "@/components/ui/state-panel";

const stateOptions = [
  { value: "MINE", label: "Yours to solve" },
  { value: "OPEN", label: "All open" },
  { value: "RESOLVED", label: "Answered" },
  { value: "CLOSED", label: "Closed" },
  { value: "ALL", label: "All" },
];

function whyReadOnly(complaint: ComplaintRecord, user: UserProfile) {
  if (complaint.submittedBy?.id === user.id) return "You sent this complaint yourself, so somebody else has to review it.";
  if (complaint.state === "CLOSED") return "This complaint is closed.";
  return complaint.withSystemAdmin
    ? "The System Admin has this complaint now. You can read it until they hand it back."
    : "This event's own team answers it. You can read it, and they can pass it to you.";
}

async function loadSelected(id: string | undefined) {
  if (!id) return null;
  try {
    return await getComplaint(id);
  } catch (error) {
    if (error instanceof ApiError && [400, 403, 404].includes(error.status)) return null;
    throw error;
  }
}

/** The complaints of one event, or of the whole platform for the System Admin. */
export async function ComplaintDesk({
  user,
  basePath,
  query,
  event,
  events,
}: {
  user: UserProfile;
  basePath: string;
  query: Record<string, string | string[] | undefined>;
  /** Set in an event's workspace. */
  event?: EventSummary;
  /** The System Admin can filter by event. */
  events?: EventSummary[];
}) {
  const text = (value: string | string[] | undefined) => (typeof value === "string" && value.trim() ? value.trim() : undefined);
  const search = text(query.search);
  // Inside an event the System Admin mostly reads along.
  const state = stateOptions.find((option) => option.value === query.state)?.value ?? (event && isSystemAdmin(user) ? "OPEN" : "MINE");
  const eventId = event?.id ?? text(query.eventId);

  try {
    const complaints = await listComplaintReviewQueue({ page: queryPage(query.page), eventId, state, search });
    // A link from an email opens its complaint even when the list does not show it.
    const selected = (await loadSelected(text(query.complaintId))) ?? (await loadSelected(complaints[0]?.id));

    return (
      <div className="flex flex-col gap-6 pb-8">
        <section className="workspace-intro">
          <h1 className="text-3xl font-semibold leading-tight tracking-tight lg:text-4xl">Complaints</h1>
          <p className="mt-3 max-w-3xl leading-7 text-muted-foreground">
            {event
              ? "Read what happened, answer the student, and pass it on when somebody else can help better. Keep what you read here to yourself."
              : "You answer general complaints, complaints about an event's own team, and the ones event teams pass to you. The others are here to read."}
          </p>
        </section>

        <FilterCard resetHref={basePath}>
          <Field label="Show">
            <Select key={state} name="state" defaultValue={state} options={stateOptions} />
          </Field>
          {events ? (
            <Field label="Event">
              <Select key={eventId ?? "all"} name="eventId" defaultValue={eventId ?? ""} options={[{ value: "", label: "All" }, ...events.map((item) => ({ value: item.id, label: item.title }))]} />
            </Field>
          ) : null}
          <Field label="Search">
            <Input name="search" type="search" defaultValue={search ?? ""} maxLength={200} placeholder="CMP number, subject or student" />
          </Field>
        </FilterCard>

        <div className="grid items-start gap-6 2xl:grid-cols-[380px_minmax(0,1fr)]">
          <Card>
            <CardHeader>
              <CardTitle className="text-xl">{stateOptions.find((option) => option.value === state)?.label} ({complaints.pagination.totalItems})</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 pt-0">
              {complaints.length === 0 ? (
                <StatePanel
                  icon={search ? SearchX : CheckCheck}
                  title={search ? "Nothing found" : "Nothing here"}
                  description={search ? "Check the number, or choose All under Show." : state === "MINE" ? "No complaint is waiting for you." : "Choose another list under Show."}
                />
              ) : (
                <ul className="space-y-3">
                  {complaints.map((complaint) => {
                    const isSelected = complaint.id === selected?.id;
                    return (
                      <li key={complaint.id}>
                        <Link
                          href={`${buildRelativeHref(basePath, query, { complaintId: complaint.id })}#details-panel`}
                          aria-current={isSelected ? "true" : undefined}
                          className={`focus-ring block rounded-xl border p-4 ${isSelected ? "border-primary bg-primary/5" : "border-border hover:border-primary/30"}`}
                        >
                          <span className="flex flex-wrap gap-2">
                            <Badge variant={getComplaintStateTone(complaint.state)}>{formatEnumLabel(complaint.state)}</Badge>
                            {waitsForReviewer(complaint) ? <Badge variant="warning">{complaint.lastMessage ? "Student wrote" : "No answer yet"}</Badge> : null}
                            {complaint.aboutEventTeam ? <Badge variant="danger">About the event team</Badge> : null}
                          </span>
                          <span className="mt-2 block break-words font-semibold">{complaint.subject}</span>
                          <span className="mt-1 block text-xs leading-5 text-muted-foreground">
                            {complaint.reference}, {complaint.submittedBy?.fullName ?? "unknown sender"}
                            {event ? "" : `, ${complaint.event?.title ?? "general"}`}
                            <br />
                            {formatDateTime(complaint.updatedAt)}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              <ListPagination pagination={complaints.pagination} />
            </CardContent>
          </Card>

          <div id="details-panel" className="scroll-mt-6 space-y-6">
            {selected ? (
              <div key={selected.id} className="space-y-6">
                <Card>
                  <CardHeader>
                    <div className="flex flex-wrap gap-2">
                      <Badge variant={getComplaintStateTone(selected.state)}>{formatEnumLabel(selected.state)}</Badge>
                      {selected.aboutEventTeam ? <Badge variant="danger">About the event team, who cannot see it</Badge> : null}
                    </div>
                    <CardTitle className="mt-2 break-words text-2xl">{selected.subject}</CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-3 pt-0 sm:grid-cols-2 lg:grid-cols-4">
                    <InfoItem label="Reference"><span className="font-mono">{selected.reference}</span></InfoItem>
                    <InfoItem label="From">
                      {selected.submittedBy?.fullName ?? "Unknown sender"}
                      {selected.submittedBy ? <span className="block break-all text-xs font-normal text-muted-foreground">{selected.submittedBy.email}</span> : null}
                    </InfoItem>
                    <InfoItem label="Event">{selected.event?.title ?? "None, general complaint"}</InfoItem>
                    <InfoItem label="Sent">{formatDateTime(selected.createdAt)}</InfoItem>
                  </CardContent>
                </Card>
                <ComplaintConversation complaint={selected} reader="reviewer" />
                <ComplaintEvidence complaint={selected} />
                {selected.review?.canAct && selected.state !== "CLOSED" ? (
                  <>
                    <ComplaintAnswerCard key={selected.id} complaintId={selected.id} state={selected.state} />
                    {selected.review.passTo.length > 0 ? <PassComplaintCard key={selected.review.passTo.join()} complaintId={selected.id} passTo={selected.review.passTo} /> : null}
                  </>
                ) : (
                  <p className="px-1 text-sm leading-6 text-muted-foreground">{whyReadOnly(selected, user)}</p>
                )}
                <details className="rounded-2xl border border-border bg-panel p-5">
                  <summary className="focus-ring cursor-pointer rounded text-sm font-semibold">Steps and internal notes ({selected.routingHistory.length})</summary>
                  <ol className="mt-4 space-y-4 border-l border-border pl-4 text-sm leading-6">
                    {selected.routingHistory.map((step) => (
                      <li key={step.id}>
                        <span className="font-medium">{formatEnumLabel(step.state)}{step.toRole ? `: ${formatEnumLabel(step.toRole.code)}` : ""}</span>
                        <span className="block text-muted-foreground">
                          {formatDateTime(step.createdAt)}
                          {step.routedBy ? ` by ${step.routedBy.fullName}` : ""}
                        </span>
                        {step.note ? <span className="mt-1 block whitespace-pre-wrap break-words">{step.note}</span> : null}
                      </li>
                    ))}
                  </ol>
                </details>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  } catch (error) {
    const denied = error instanceof ApiError && error.status === 403;
    return (
      <StatePanel
        isWholePage
        icon={denied ? ShieldAlert : AlertTriangle}
        tone={denied ? "warning" : "error"}
        title={denied ? "Not part of your role" : "The complaints could not be loaded"}
        description={denied ? "The Event Admin, Approver and Complaint Reviewer answer this event's complaints." : error instanceof ApiError ? error.message : "Please try again in a moment."}
      />
    );
  }
}
