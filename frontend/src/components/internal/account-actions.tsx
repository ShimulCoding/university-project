"use client";

import { useState } from "react";

import { accountStatus, accountStatusOptions } from "@/lib/accounts";
import { apiFetchClient, patchJson, postJson } from "@/lib/api/client";
import { formatEnumLabel } from "@/lib/format";
import type { AccountStatus, AppRole, UserProfile } from "@/types";
import { FeedbackMessage, useActionState } from "@/components/internal/action-utils";
import { ConfirmButton } from "@/components/internal/confirm-button";
import { NewAccountLinks, type NewAccount, type PasswordLink } from "@/components/internal/new-account-links";
import { SignInHelp } from "@/components/internal/sign-in-help";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";

export type GlobalRoleAssignment = { id: string; roleCode: AppRole; roleName: string };

export function AccountActions({ user, assignments, isSelf }: { user: UserProfile; assignments: GlobalRoleAssignment[]; isSelf: boolean }) {
  return (
    <>
      {user.status === "ACTIVE" ? <SignInHelp user={user} isSelf={isSelf} /> : null}
      <ProfileCard user={user} />
      <GlobalRolesCard user={user} assignments={assignments} />
      <StatusCard user={user} />
    </>
  );
}

function ProfileCard({ user }: { user: UserProfile }) {
  const { feedback, isPending, runAction } = useActionState();
  return (
    <Card>
      <CardHeader><CardTitle className="text-xl">Name and Student ID</CardTitle></CardHeader>
      <CardContent className="pt-0">
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            void runAction(async () => {
              await patchJson(`/users/${user.id}/profile`, { fullName: data.get("fullName"), studentId: data.get("studentId")?.toString().trim() || undefined });
            }, "Account profile updated.");
          }}
        >
          <Field label="Full name">
            <Input name="fullName" defaultValue={user.fullName} minLength={2} maxLength={100} required />
          </Field>
          <Field label="Student ID" description="Students sign in with it. Leave it empty for people who are not students.">
            <Input name="studentId" defaultValue={user.studentId ?? ""} minLength={3} maxLength={30} />
          </Field>
          <FeedbackMessage feedback={feedback} />
          <Button type="submit" disabled={isPending}>{isPending ? "Saving…" : "Save account profile"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

function GlobalRolesCard({ user, assignments }: { user: UserProfile; assignments: GlobalRoleAssignment[] }) {
  const { feedback, isPending, runAction } = useActionState();
  const has = (role: AppRole) => assignments.some((assignment) => assignment.roleCode === role);
  const give = (roleCode: AppRole) => runAction(async () => { await postJson("/roles/assignments", { userId: user.id, roleCode }); }, `${formatEnumLabel(roleCode)} role added.`);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Student and System Admin</CardTitle>
        <CardDescription>Roles in one event are given on that event&apos;s team, not here.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        {assignments.map((assignment) => (
          <div key={assignment.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border px-4 py-3">
            <span className="text-sm font-medium">{formatEnumLabel(assignment.roleCode)}</span>
            <ConfirmButton
              size="sm"
              variant="outline"
              isPending={isPending}
              question={assignment.roleCode === "SYSTEM_ADMIN" ? `${user.fullName} will no longer manage events and accounts.` : `${user.fullName} will no longer be able to register for events.`}
              confirmLabel="Yes, take it away"
              onConfirm={() => void runAction(async () => { await apiFetchClient(`/roles/assignments/${assignment.id}`, { method: "DELETE" }); }, `${formatEnumLabel(assignment.roleCode)} role removed.`)}
            >
              Take away<span className="sr-only"> the {formatEnumLabel(assignment.roleCode)} role</span>
            </ConfirmButton>
          </div>
        ))}
        {!has("GENERAL_STUDENT") ? (
          <div className="space-y-2">
            <Button type="button" variant="outline" disabled={isPending || !user.studentId} onClick={() => void give("GENERAL_STUDENT")}>Make this a student account</Button>
            {!user.studentId ? <p className="text-xs leading-5 text-muted-foreground">Save a Student ID first.</p> : null}
          </div>
        ) : null}
        {!has("SYSTEM_ADMIN") ? (
          user.eventRoles.length > 0 ? (
            <p className="text-xs leading-5 text-muted-foreground">Somebody who works on an event cannot be System Admin. Use a separate account.</p>
          ) : (
            <ConfirmButton
              variant="outline"
              isPending={isPending}
              question={`${user.fullName} will be able to create events, choose teams and change every account.`}
              confirmLabel="Yes, make them System Admin"
              onConfirm={() => void give("SYSTEM_ADMIN")}
            >
              Make this person a System Admin
            </ConfirmButton>
          )
        ) : null}
        <FeedbackMessage feedback={feedback} />
      </CardContent>
    </Card>
  );
}

function StatusCard({ user }: { user: UserProfile }) {
  const [status, setStatus] = useState<string>(user.status);
  const { feedback, isPending, runAction } = useActionState();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Can this person sign in?</CardTitle>
        <CardDescription>If an event would be left without a required role, first choose somebody else for its team.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        <Field label="Account status" description={accountStatus(status).meaning}>
          <Select value={status} onChange={(event) => setStatus(event.target.value)} options={accountStatusOptions} />
        </Field>
        <FeedbackMessage feedback={feedback} />
        <ConfirmButton
          disabled={status === user.status}
          variant={status === "ACTIVE" ? "default" : "danger"}
          isPending={isPending}
          question={status === "ACTIVE" ? `${user.fullName} can sign in again.` : `${user.fullName} is signed out everywhere and cannot sign in.`}
          confirmLabel="Yes, change it"
          onConfirm={() => void runAction(async () => { await patchJson(`/users/${user.id}/status`, { status: status as AccountStatus }); }, "Account status updated.")}
        >
          Update account status
        </ConfirmButton>
      </CardContent>
    </Card>
  );
}

export function AccountCreateForm() {
  const [roleCode, setRoleCode] = useState("NONE");
  const [created, setCreated] = useState<(NewAccount & { needSetupCode: boolean }) | null>(null);
  const { feedback, isPending, runAction } = useActionState();
  return (
    <form
      className="space-y-5"
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        void runAction(async () => {
          setCreated(null);
          const { user, passwordLink } = await postJson<{ user: UserProfile; passwordLink: PasswordLink }>("/users", {
            fullName: data.get("fullName"),
            email: data.get("email"),
            studentId: data.get("studentId")?.toString().trim() || undefined,
            roleCodes: roleCode === "NONE" ? [] : [roleCode],
          });
          setCreated({ fullName: user.fullName, email: user.email, ...passwordLink, needSetupCode: roleCode !== "GENERAL_STUDENT" });
          form.reset();
          setRoleCode("NONE");
        }, "Account created.");
      }}
    >
      <Field label="What is the account for?" description={roleCode === "NONE" ? "Afterwards choose the person's role on the event's team, under Events and teams." : undefined}>
        <Select
          value={roleCode}
          onChange={(event) => setRoleCode(event.target.value)}
          options={[
            { value: "NONE", label: "Working on an event team" },
            { value: "GENERAL_STUDENT", label: "A student" },
            { value: "SYSTEM_ADMIN", label: "Another System Admin" },
          ]}
        />
      </Field>
      <div className="grid gap-5 md:grid-cols-2">
        <Field label="Full name">
          <Input name="fullName" minLength={2} maxLength={100} required />
        </Field>
        <Field label="Email">
          <Input name="email" type="email" maxLength={255} required />
        </Field>
        {roleCode === "GENERAL_STUDENT" ? (
          <Field label="Student ID">
            <Input name="studentId" minLength={3} maxLength={30} required />
          </Field>
        ) : null}
      </div>
      <p className="text-sm leading-6 text-muted-foreground">You get a link afterwards. With it the person chooses a password.</p>
      <FeedbackMessage feedback={feedback} />
      {created ? <NewAccountLinks accounts={[created]} needSetupCode={created.needSetupCode} /> : null}
      <Button type="submit" disabled={isPending}>{isPending ? "Creating account…" : "Create account"}</Button>
    </form>
  );
}
