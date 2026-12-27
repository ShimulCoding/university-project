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
import { PasswordInput } from "@/components/ui/password-input";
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
  password: string;
};

function createEmptyTeamDrafts() {
  return requiredEventTeamRoles.reduce(
    (drafts, role) => ({
      ...drafts,
      [role.roleCode]: {
        fullName: "",
        email: "",
        password: "",
      },
    }),
    {} as Record<RequiredEventTeamRole, TeamMemberDraft>,
  );
}

export function EventCreateForm() {
  const [details, setDetails] = useState(emptyEventDetails);
  const [slug, setSlug] = useState("");
  const [teamMembers, setTeamMembers] = useState(createEmptyTeamDrafts);
  const [created, setCreated] = useState<ManagedEvent | null>(null);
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
          <CardTitle className="text-xl">{created.title} is saved as a draft</CardTitle>
          <CardDescription>
            Nobody outside the team can see it yet. Check the details and the team, then publish it.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3 pt-0">
          <Button asChild>
            <Link href={`/dashboard/events?eventId=${created.id}#details-panel`}>Check and publish</Link>
          </Button>
          <Button type="button" variant="outline" onClick={() => setCreated(null)}>Create another event</Button>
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
              const { event } = await postJson<{ event: ManagedEvent }>("/events", {
                // Empty details are left out: a new event has nothing to clear.
                ...Object.fromEntries(Object.entries(toEventDetailsPayload(details)).filter(([, value]) => value !== null)),
                slug: slug.trim() || undefined,
                status: "DRAFT",
                teamMembers: requiredEventTeamRoles.map(({ roleCode }) => ({
                  roleCode,
                  fullName: teamMembers[roleCode].fullName.trim() || undefined,
                  email: teamMembers[roleCode].email.trim(),
                  password: teamMembers[roleCode].password || undefined,
                })),
              });
              setDetails(emptyEventDetails);
              setSlug("");
              setTeamMembers(createEmptyTeamDrafts());
              setCreated(event);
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
              Four different people. Type the email they use here; if they have no account yet, also give a name and a first password.
            </p>
            {requiredEventTeamRoles.map((role) => {
              const draft = teamMembers[role.roleCode];
              const update = (field: keyof TeamMemberDraft) => (event: React.ChangeEvent<HTMLInputElement>) =>
                updateTeamMember(role.roleCode, field, event.target.value);
              return (
                <div key={role.roleCode} className="grid gap-3 md:grid-cols-3">
                  <Field label={`${role.label} email`}>
                    <Input type="email" value={draft.email} onChange={update("email")} placeholder="name@example.com" required />
                  </Field>
                  <Field label={`${role.label} name (new account)`}>
                    <Input value={draft.fullName} onChange={update("fullName")} minLength={2} maxLength={100} />
                  </Field>
                  <Field label={`${role.label} password (new account)`}>
                    <PasswordInput
                      value={draft.password}
                      onChange={update("password")}
                      minLength={8}
                      maxLength={72}
                      autoComplete="new-password"
                      placeholder="Empty for an existing account"
                    />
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
  const [roleCode, setRoleCode] =
    useState<AssignableEventTeamRole>("EVENT_ADMIN");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { feedback, isPending, clearFeedback, runAction } = useActionState();
  const requiredRoleCodes = new Set(
    requiredEventTeamRoles.map((role) => role.roleCode),
  );
  const roleCounts = event.teamMembers.reduce<Record<string, number>>(
    (counts, member) => {
      if (member.user.status === "ACTIVE")
        counts[member.roleCode] = (counts[member.roleCode] ?? 0) + 1;
      return counts;
    },
    {},
  );
  const canAssign =
    email.trim().length > 0 && (password.length === 0 || password.length >= 8);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Event team assignments</CardTitle>
        <CardDescription>
          Assign personnel only to this event. Existing accounts can be reused
          across events by email; provide a temporary password only when
          creating a new account.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 pt-0">
        <div className="grid gap-2 sm:grid-cols-2">
          {requiredEventTeamRoles.map((role) => (
            <div
              key={role.roleCode}
              className="rounded-lg border border-border p-3 text-sm"
            >
              <span className="font-semibold">{role.label}</span>
              <p
                className={
                  roleCounts[role.roleCode]
                    ? "mt-1 text-muted-foreground"
                    : "mt-1 text-destructive"
                }
              >
                {roleCounts[role.roleCode]
                  ? `${roleCounts[role.roleCode]} active account(s)`
                  : "Active assignment required"}
              </p>
            </div>
          ))}
        </div>
        <div className="space-y-3">
          {event.teamMembers.map((member) => {
            const isOnlyRequiredMember =
              requiredRoleCodes.has(member.roleCode as RequiredEventTeamRole) &&
              member.user.status === "ACTIVE" &&
              roleCounts[member.roleCode] === 1;

            return (
              <div
                key={member.id}
                className="flex flex-col gap-3 rounded-[1rem] border border-border/70 bg-panel-muted px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="font-semibold text-foreground">
                    {member.user.fullName}
                  </div>
                  <div className="mt-1 text-sm text-muted-foreground">
                    {member.user.email}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    Account: {formatEnumLabel(member.user.status)}
                  </div>
                  <div className="mt-1 text-xs font-medium uppercase tracking-wider text-primary">
                    {formatEnumLabel(member.roleCode)}
                  </div>
                </div>
                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  disabled={isPending || isOnlyRequiredMember}
                  title={
                    isOnlyRequiredMember
                      ? "Assign a replacement for this required role before revoking it."
                      : "Revoke this event assignment"
                  }
                  onClick={() =>
                    void runAction(
                      () =>
                        apiFetchClient<void>(
                          `/events/${event.slug}/team-members/${member.id}`,
                          { method: "DELETE" },
                        ),
                      "Event team assignment revoked.",
                    )
                  }
                >
                  Revoke assignment
                </Button>
              </div>
            );
          })}
        </div>

        <div className="grid gap-4 rounded-[1rem] border border-border/70 bg-panel p-4 md:grid-cols-2">
          <Field label="Event role">
            <Select
              value={roleCode}
              onChange={(event) => {
                clearFeedback();
                setRoleCode(event.target.value as AssignableEventTeamRole);
              }}
              options={assignableEventTeamRoles.map((role) => ({
                value: role.roleCode,
                label: role.label,
              }))}
            />
          </Field>
          <Field label="Assigned email">
            <Input
              type="email"
              value={email}
              onChange={(event) => {
                clearFeedback();
                setEmail(event.target.value);
              }}
              placeholder="team.member@example.com"
              required
            />
          </Field>
          <Field label="Name (new account only)">
            <Input
              value={fullName}
              onChange={(event) => {
                clearFeedback();
                setFullName(event.target.value);
              }}
              placeholder="Event team member"
            />
          </Field>
          <Field label="Password (new account only)">
            <PasswordInput
              value={password}
              onChange={(event) => {
                clearFeedback();
                setPassword(event.target.value);
              }}
              placeholder="Leave blank for an existing account"
            />
          </Field>
        </div>
        <FeedbackMessage feedback={feedback} />
        <Button
          type="button"
          disabled={isPending || !canAssign}
          onClick={() =>
            void runAction(async () => {
              await postJson(`/events/${event.slug}/team-members`, {
                roleCode,
                email: email.trim(),
                fullName: fullName.trim() || undefined,
                password: password || undefined,
              });
              setFullName("");
              setEmail("");
              setPassword("");
            }, "Event team assignment saved.")
          }
        >
          {isPending ? "Saving assignment..." : "Assign to this event"}
        </Button>
      </CardContent>
    </Card>
  );
}
