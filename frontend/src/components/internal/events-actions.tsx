"use client";

import { useState } from "react";
import Link from "next/link";

import type { AppRole, EventStatus, ManagedEvent } from "@/types";
import { getMissingEventTeamRoles } from "@/lib/access";
import { apiFetchClient, patchJson, postJson } from "@/lib/api/client";
import { formatEnumLabel } from "@/lib/format";
import {
  FeedbackMessage,
  useActionState,
} from "@/components/internal/action-utils";
import { ConfirmButton } from "@/components/internal/confirm-button";
import { NewAccountLinks, type NewAccount } from "@/components/internal/new-account-links";
import {
  emptyEventDetails,
  eventDetailsFrom,
  EventDetailsFields,
  toEventDetailsPayload,
} from "@/components/internal/event-details-fields";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

type StatusStep = { status: EventStatus; label: string; result: string; undo?: string };

const cancelStep: StatusStep = {
  status: "ARCHIVED",
  label: "Cancel and archive",
  result: "The event disappears from the public site. Tell registered students yourself; the platform does not.",
};

/** What can happen next at each stage, in the words of the person deciding. */
const nextSteps: Record<EventStatus, StatusStep[]> = {
  DRAFT: [
    { status: "PUBLISHED", label: "Publish the event", result: "Everyone can see it, and students can register during the registration period." },
    { status: "ARCHIVED", label: "Archive the draft", result: "The draft is put away without ever being public." },
  ],
  PUBLISHED: [
    { status: "REGISTRATION_CLOSED", label: "Close registration", result: "No new students can register.", undo: "You can reopen registration later." },
    { status: "IN_PROGRESS", label: "Start the event", result: "The event shows as running and registration closes." },
    { status: "COMPLETED", label: "Finish the event", result: "The event is over. The Finance Controller can prepare the final accounts." },
    cancelStep,
  ],
  REGISTRATION_CLOSED: [
    { status: "PUBLISHED", label: "Reopen registration", result: "Students can register again if seats are left.", undo: "You can close registration again." },
    { status: "IN_PROGRESS", label: "Start the event", result: "The event shows as running." },
    { status: "COMPLETED", label: "Finish the event", result: "The event is over. The Finance Controller can prepare the final accounts." },
    cancelStep,
  ],
  IN_PROGRESS: [
    { status: "COMPLETED", label: "Finish the event", result: "The event is over. The Finance Controller can prepare the final accounts." },
  ],
  COMPLETED: [
    { status: "CLOSED", label: "Close the event", result: "Do this last. If the final accounts are not published yet, closing makes them out of date and Finance has to prepare them again." },
  ],
  CLOSED: [
    { status: "ARCHIVED", label: "Archive the event", result: "The event page is removed from the public site." },
  ],
  ARCHIVED: [],
};

type RequiredEventTeamRole = Extract<
  AppRole,
  | "EVENT_ADMIN"
  | "EVENT_MANAGEMENT_USER"
  | "FINANCIAL_CONTROLLER"
  | "ORGANIZATIONAL_APPROVER"
>;

const requiredEventTeamRoles: Array<{
  roleCode: RequiredEventTeamRole;
  label: string;
}> = [
  { roleCode: "EVENT_ADMIN", label: "Event Admin" },
  { roleCode: "EVENT_MANAGEMENT_USER", label: "Event Manager" },
  { roleCode: "FINANCIAL_CONTROLLER", label: "Finance Controller" },
  { roleCode: "ORGANIZATIONAL_APPROVER", label: "Approver" },
];

type AssignableEventTeamRole = Extract<
  AppRole,
  RequiredEventTeamRole | "COMPLAINT_REVIEW_AUTHORITY"
>;

const assignableEventTeamRoles: Array<{
  roleCode: AssignableEventTeamRole;
  label: string;
}> = [
  ...requiredEventTeamRoles,
  { roleCode: "COMPLAINT_REVIEW_AUTHORITY", label: "Complaint Reviewer" },
];

type TeamMemberDraft = {
  fullName: string;
  email: string;
};

function createEmptyTeamDrafts() {
  return requiredEventTeamRoles.reduce(
    (drafts, role) => ({
      ...drafts,
      [role.roleCode]: {
        fullName: "",
        email: "",
      },
    }),
    {} as Record<RequiredEventTeamRole, TeamMemberDraft>,
  );
}

export function EventCreateForm() {
  const [details, setDetails] = useState(emptyEventDetails);
  const [slug, setSlug] = useState("");
  const [teamMembers, setTeamMembers] = useState(createEmptyTeamDrafts);
  const [created, setCreated] = useState<{ event: ManagedEvent; newAccounts: NewAccount[] } | null>(null);
  const { feedback, isPending, clearFeedback, runAction } = useActionState();

  const updateTeamMember = (
    roleCode: RequiredEventTeamRole,
    field: keyof TeamMemberDraft,
    value: string,
  ) => {
    clearFeedback();
    setTeamMembers((current) => ({
      ...current,
      [roleCode]: { ...current[roleCode], [field]: value },
    }));
  };

  if (created) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">{created.event.title} is saved as a draft</CardTitle>
          <CardDescription>
            Nobody outside the team can see it yet. Check the details and the team, then publish it.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 pt-0">
          <NewAccountLinks accounts={created.newAccounts} needSetupCode />
          <div className="flex flex-wrap gap-3">
            <Button asChild>
              <Link href={`/dashboard/events?eventId=${created.event.id}#details-panel`}>Check and publish</Link>
            </Button>
            <Button type="button" variant="outline" onClick={() => setCreated(null)}>Create another event</Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Create event</CardTitle>
        <CardDescription>
          The event starts as a draft. The event team can change these details later.
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <form
          className="space-y-5"
          onSubmit={(submitEvent) => {
            submitEvent.preventDefault();
            void runAction(async () => {
              const result = await postJson<{ event: ManagedEvent; newAccounts: NewAccount[] }>("/events", {
                // Empty details are left out: a new event has nothing to clear.
                ...Object.fromEntries(Object.entries(toEventDetailsPayload(details)).filter(([, value]) => value !== null)),
                slug: slug.trim() || undefined,
                status: "DRAFT",
                teamMembers: requiredEventTeamRoles.map(({ roleCode }) => ({
                  roleCode,
                  fullName: teamMembers[roleCode].fullName.trim() || undefined,
                  email: teamMembers[roleCode].email.trim(),
                })),
              });
              setDetails(emptyEventDetails);
              setSlug("");
              setTeamMembers(createEmptyTeamDrafts());
              setCreated(result);
            }, "Event draft created with its team.");
          }}
        >
          <EventDetailsFields
            draft={details}
            onChange={(changes) => {
              clearFeedback();
              setDetails((current) => ({ ...current, ...changes }));
            }}
          />
          <Field label="Web address name" description="Small letters, numbers and hyphens. Empty means it is made from the title.">
            <Input
              value={slug}
              onChange={(event) => {
                clearFeedback();
                setSlug(event.target.value);
              }}
              placeholder="cse-tech-fest-2027"
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              minLength={3}
              maxLength={160}
            />
          </Field>
          <fieldset className="min-w-0 space-y-4 rounded-[1rem] border border-border/70 bg-panel-muted p-4">
            <legend className="px-1 text-sm font-semibold text-foreground">Event team</legend>
            <p className="text-sm leading-6 text-muted-foreground">
              Four different people. Type the email they use here; if they have no account yet, also give a name. New people choose their own password with a link that you get afterwards.
            </p>
            {requiredEventTeamRoles.map((role) => {
              const draft = teamMembers[role.roleCode];
              const update = (field: keyof TeamMemberDraft) => (event: React.ChangeEvent<HTMLInputElement>) =>
                updateTeamMember(role.roleCode, field, event.target.value);
              return (
                <div key={role.roleCode} className="grid gap-3 md:grid-cols-2">
                  <Field label={`${role.label} email`}>
                    <Input type="email" value={draft.email} onChange={update("email")} placeholder="name@example.com" required />
                  </Field>
                  <Field label={`${role.label} name (new account)`}>
                    <Input value={draft.fullName} onChange={update("fullName")} minLength={2} maxLength={100} />
                  </Field>
                </div>
              );
            })}
          </fieldset>
          <FeedbackMessage feedback={feedback} />
          <Button type="submit" disabled={isPending}>
            {isPending ? "Creating event…" : "Create event"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

export function EventEditForm({ event }: { event: ManagedEvent }) {
  const [draft, setDraft] = useState(() => eventDetailsFrom(event));
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  const saved = toEventDetailsPayload(eventDetailsFrom(event));
  // Only what was changed is sent, so the audit log names exactly that.
  const changes = Object.fromEntries(
    Object.entries(toEventDetailsPayload(draft)).filter(([key, value]) => value !== saved[key as keyof typeof saved]),
  );
  const hasChanges = Object.keys(changes).length > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Event details</CardTitle>
        <CardDescription>
          {event.status === "COMPLETED" || event.status === "CLOSED"
            ? "Changing anything now makes unfinished accounts reports out of date, so Finance has to prepare them again."
            : "Changes show on the public page straight away. Registered students are not told automatically."}
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-0">
        <form
          className="space-y-5"
          onSubmit={(submitEvent) => {
            submitEvent.preventDefault();
            void runAction(async () => {
              const { event: next } = await patchJson<{ event: ManagedEvent }>(`/events/${event.id}`, changes);
              setDraft(eventDetailsFrom(next));
            }, "Event details saved.");
          }}
        >
          <EventDetailsFields
            draft={draft}
            onChange={(update) => {
              clearFeedback();
              setDraft((current) => ({ ...current, ...update }));
            }}
          />
          <FeedbackMessage feedback={feedback} />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={isPending || !hasChanges}>
              {isPending ? "Saving…" : "Save event details"}
            </Button>
            {hasChanges ? (
              <Button type="button" variant="outline" disabled={isPending} onClick={() => setDraft(eventDetailsFrom(event))}>
                Undo my changes
              </Button>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

export function EventStatusControl({ event }: { event: ManagedEvent }) {
  const steps = nextSteps[event.status];
  const { feedback, isPending, runAction } = useActionState();
  const missingRoles = event.status === "DRAFT" ? getMissingEventTeamRoles(event) : [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Next step for this event</CardTitle>
        <CardDescription>Now: {formatEnumLabel(event.status)}.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 pt-0">
        {steps.length === 0 ? (
          <p className="text-sm leading-6 text-muted-foreground">This event is archived. Nothing more can change.</p>
        ) : null}
        {steps.map((step) => {
          const blocked = step.status === "PUBLISHED" && missingRoles.length > 0;
          return (
            <div key={step.status} className="space-y-3 rounded-[1rem] border border-border/70 bg-panel-muted p-4">
              <div>
                <div className="text-sm font-semibold">{step.label}</div>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{step.result}</p>
                {blocked ? (
                  <p className="mt-2 text-sm text-destructive">
                    First add to the team: {missingRoles.map(formatEnumLabel).join(", ")}.
                  </p>
                ) : null}
              </div>
              <ConfirmButton
                size="sm"
                variant={step.status === "ARCHIVED" ? "danger" : "default"}
                disabled={blocked}
                isPending={isPending}
                question={`${step.label}? ${step.undo ?? "This cannot be undone."}`}
                confirmLabel={`Yes, ${step.label.charAt(0).toLowerCase()}${step.label.slice(1)}`}
                onConfirm={() =>
                  void runAction(
                    () => patchJson(`/events/${event.id}`, { status: step.status }),
                    "Event status updated.",
                  )
                }
              >
                {step.label}
              </ConfirmButton>
            </div>
          );
        })}
        <FeedbackMessage feedback={feedback} />
      </CardContent>
    </Card>
  );
}

export function EventTeamManagement({ event }: { event: ManagedEvent }) {
  const [newAccounts, setNewAccounts] = useState<NewAccount[]>([]);
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  const activeWith = (roleCode: AppRole) => event.teamMembers.filter((member) => member.roleCode === roleCode && member.user.status === "ACTIVE");
  const missing = requiredEventTeamRoles.filter((role) => activeWith(role.roleCode).length === 0);
  const members = assignableEventTeamRoles.flatMap((role) => event.teamMembers.filter((member) => member.roleCode === role.roleCode));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Event team</CardTitle>
        <CardDescription>
          {missing.length === 0
            ? "Everybody the event needs is here. A Complaint Reviewer is optional."
            : `Still missing: ${missing.map((role) => role.label).join(", ")}.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6 pt-0">
        <ul className="divide-y divide-border border-y border-border">
          {members.map((member) => {
            const isLast =
              requiredEventTeamRoles.some((role) => role.roleCode === member.roleCode) &&
              member.user.status === "ACTIVE" &&
              activeWith(member.roleCode).length === 1;
            return (
              <li key={member.id} className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-success">{formatEnumLabel(member.roleCode)}</div>
                  <Link href={`/dashboard/users?userId=${member.user.id}#details-panel`} className="focus-ring mt-1 inline-block break-words rounded text-sm font-semibold underline-offset-4 hover:underline">
                    {member.user.fullName}
                  </Link>
                  <div className="mt-1 break-all text-xs text-muted-foreground">{member.user.email}</div>
                  {member.user.status !== "ACTIVE" ? <div className="mt-1 text-xs text-destructive">This account cannot sign in.</div> : null}
                </div>
                {isLast ? (
                  <p className="text-xs leading-5 text-muted-foreground sm:max-w-48 sm:text-right">To replace this person, add the new one first.</p>
                ) : (
                  <ConfirmButton
                    size="sm"
                    variant="outline"
                    isPending={isPending}
                    question={`${member.user.fullName} can no longer open this event as ${formatEnumLabel(member.roleCode)}. What they did stays recorded.`}
                    confirmLabel="Yes, take off the team"
                    onConfirm={() =>
                      void runAction(async () => {
                        await apiFetchClient<void>(`/events/${event.slug}/team-members/${member.id}`, { method: "DELETE" });
                      }, `${member.user.fullName} is no longer ${formatEnumLabel(member.roleCode)}.`)
                    }
                  >
                    Take off the team<span className="sr-only">: {member.user.fullName}</span>
                  </ConfirmButton>
                )}
              </li>
            );
          })}
        </ul>

        <form
          className="space-y-4"
          onChange={clearFeedback}
          onSubmit={(submitEvent) => {
            submitEvent.preventDefault();
            const form = submitEvent.currentTarget;
            const data = new FormData(form);
            const text = (name: string) => data.get(name)?.toString().trim() || undefined;
            void runAction(async () => {
              setNewAccounts([]);
              const result = await postJson<{ newAccounts: NewAccount[] }>(`/events/${event.slug}/team-members`, {
                roleCode: text("roleCode"),
                email: text("email"),
                fullName: text("fullName"),
              });
              setNewAccounts(result.newAccounts);
              form.reset();
            }, "Added to the team.");
          }}
        >
          <h3 className="text-sm font-semibold">Add somebody</h3>
          <div className="grid gap-4 md:grid-cols-3">
            <Field label="Role">
              <Select name="roleCode" options={assignableEventTeamRoles.map((role) => ({ value: role.roleCode, label: role.label }))} />
            </Field>
            <Field label="Email">
              <Input name="email" type="email" maxLength={255} placeholder="name@example.com" required />
            </Field>
            <Field label="Name, if the account is new">
              <Input name="fullName" minLength={2} maxLength={100} />
            </Field>
          </div>
          <FeedbackMessage feedback={feedback} />
          <NewAccountLinks accounts={newAccounts} needSetupCode />
          <Button type="submit" disabled={isPending}>{isPending ? "Saving…" : "Add to the team"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}
