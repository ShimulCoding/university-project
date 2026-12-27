import Link from "next/link";
import { UserSearch } from "lucide-react";

import { isSystemAdmin } from "@/lib/access";
import { apiList, queryPage } from "@/lib/api/list";
import { apiFetchServer } from "@/lib/api/server";
import { getCurrentUser } from "@/lib/api/student";
import { accountKinds, accountStatus, describeAccount } from "@/lib/accounts";
import { buildRelativeHref } from "@/lib/detail-query";
import { formatDateTime, formatEnumLabel } from "@/lib/format";
import type { StudentRosterSummary, UserProfile } from "@/types";
import { AccountActions, AccountCreateForm, type GlobalRoleAssignment } from "@/components/internal/account-actions";
import { FilterCard } from "@/components/internal/filter-card";
import { StudentRosterCard } from "@/components/internal/student-roster-card";
import { LoadProblem, WorkspaceIntro } from "@/components/internal/workspace-page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { InfoItem } from "@/components/ui/info-item";
import { Input } from "@/components/ui/input";
import { ListPagination } from "@/components/ui/list-pagination";
import { Select } from "@/components/ui/select";
import { StatePanel } from "@/components/ui/state-panel";

export const metadata = { title: "Accounts" };
export const dynamic = "force-dynamic";

const basePath = "/dashboard/users";

export default async function AccountsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const viewer = await getCurrentUser();
  if (!isSystemAdmin(viewer)) return null;
  const params = await searchParams;
  const search = typeof params.search === "string" ? params.search.trim().slice(0, 100) : "";
  const kind = accountKinds.find((option) => option.value && option.value === params.kind)?.value;

  try {
    const [users, { roster }] = await Promise.all([
      apiList<UserProfile>("/users", "users", { page: queryPage(params.page), pageSize: "20", search: search || undefined, kind }),
      apiFetchServer<{ roster: StudentRosterSummary }>("/student-roster"),
    ]);
    const { totalItems, totalPages, page } = users.pagination;
    // An account opened from another page need not be in this part of the list.
    const selected = typeof params.userId === "string"
      ? users.find((user) => user.id === params.userId) ?? (await apiFetchServer<{ user: UserProfile }>(`/users/${encodeURIComponent(params.userId)}`)).user
      : users[0];
    const { assignments } = selected
      ? await apiFetchServer<{ assignments: GlobalRoleAssignment[] }>(`/roles/assignments/${selected.id}`)
      : { assignments: [] };

    return (
      <div className="flex flex-col gap-6 pb-8">
        <WorkspaceIntro
          title="Accounts"
          action={
            <div className="flex flex-wrap gap-3">
              <Button asChild><a href="#create-account">Create account</a></Button>
              <Button asChild variant="outline"><a href="#student-list">Student list</a></Button>
            </div>
          }
        >
          <p>Everybody who can sign in. Students usually make their own account. Who works on an event is chosen under <Link href="/dashboard/events" className="focus-ring rounded font-medium text-foreground underline underline-offset-4">Events and teams</Link>.</p>
        </WorkspaceIntro>

        <FilterCard resetHref={basePath}>
          <Field label="Find an account">
            <Input key={search} name="search" type="search" defaultValue={search} maxLength={100} placeholder="Part of a name, Student ID or email" />
          </Field>
          <Field label="Show">
            <Select key={kind ?? "all"} name="kind" defaultValue={kind ?? ""} options={accountKinds} />
          </Field>
        </FilterCard>

        <div className="grid items-start gap-6 xl:grid-cols-2">
          <Card className="overflow-hidden">
            <CardHeader>
              <CardTitle className="text-xl">Platform accounts</CardTitle>
              <CardDescription>{totalItems} {totalItems === 1 ? "account" : "accounts"}, page {page} of {Math.max(totalPages, 1)}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 pt-0">
              {users.map((user) => (
                <Link
                  key={user.id}
                  href={`${buildRelativeHref(basePath, params, { userId: user.id })}#details-panel`}
                  aria-current={selected?.id === user.id ? "true" : undefined}
                  className={`focus-ring flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border px-4 py-3 transition-colors hover:bg-panel-muted ${selected?.id === user.id ? "border-primary bg-panel-muted" : "border-border"}`}
                >
                  <span className="min-w-0">
                    <span className="block break-words text-sm font-semibold">{user.fullName}</span>
                    <span className="block break-all text-xs leading-5 text-muted-foreground">{user.email}</span>
                    <span className="block text-xs leading-5 text-muted-foreground">{describeAccount(user)}</span>
                  </span>
                  {user.status !== "ACTIVE" ? <Badge variant="warning">{accountStatus(user.status).label}</Badge> : null}
                </Link>
              ))}
              {users.length === 0 ? (
                <StatePanel icon={UserSearch} title="No account found" description={search || kind ? "Check the spelling, or press Reset to see all accounts." : "There are no accounts on this page."} />
              ) : null}
            </CardContent>
          </Card>

          <div id="details-panel" className="scroll-mt-6 space-y-6">
            {selected ? (
              <>
                <Card>
                  <CardHeader>
                    <Badge variant={selected.status === "ACTIVE" ? "success" : "warning"} className="w-fit">{accountStatus(selected.status).label}</Badge>
                    <CardTitle className="mt-2 break-words text-2xl">{selected.fullName}</CardTitle>
                    <CardDescription className="break-all">{selected.email}</CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-5 pt-0">
                    <div className="grid gap-3 sm:grid-cols-2">
                      {selected.studentId ? <InfoItem label="Student ID">{selected.studentId}</InfoItem> : null}
                      {selected.batch || selected.section ? <InfoItem label="Batch and section">{[selected.batch, selected.section].filter(Boolean).join(", ")}</InfoItem> : null}
                      <InfoItem label="Last signed in">{selected.lastLoginAt ? formatDateTime(selected.lastLoginAt) : "Never"}</InfoItem>
                      <InfoItem label="Account made">{formatDateTime(selected.createdAt)}</InfoItem>
                    </div>
                    {selected.eventRoles.length > 0 ? (
                      <div>
                        <h3 className="text-sm font-semibold">Works on</h3>
                        <ul className="mt-2 divide-y divide-border border-y border-border">
                          {selected.eventRoles.map((assignment) => (
                            <li key={assignment.eventId + assignment.roleCode}>
                              <Link className="focus-ring flex min-h-11 items-center justify-between gap-3 rounded py-2 text-sm hover:text-success" href={`/dashboard/events?eventId=${assignment.eventId}#details-panel`}>
                                <span className="break-words font-medium">{assignment.event.title}</span>
                                <span className="shrink-0 text-xs text-muted-foreground">{formatEnumLabel(assignment.roleCode)}</span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <Link className="focus-ring inline-flex min-h-11 items-center rounded text-sm font-medium underline underline-offset-4" href={`/dashboard/audit?actorId=${selected.id}`}>What this person did</Link>
                  </CardContent>
                </Card>
                <AccountActions key={selected.id + selected.updatedAt} user={selected} assignments={assignments} isSelf={selected.id === viewer?.id} />
              </>
            ) : null}
          </div>
        </div>
        <ListPagination pagination={users.pagination} />

        <Card id="create-account" className="scroll-mt-6">
          <CardHeader>
            <CardTitle className="text-xl">Create account</CardTitle>
            <CardDescription>For people who cannot sign up themselves: event team members and other System Admins.</CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <AccountCreateForm />
          </CardContent>
        </Card>
        <StudentRosterCard roster={roster} />
      </div>
    );
  } catch (error) {
    return <LoadProblem what="The accounts" error={error} />;
  }
}
