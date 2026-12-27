import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { EventStatus, RoleCode } from "@prisma/client";
import { createApp } from "../../src/app";
import { env } from "../../src/config/env";
import { prisma } from "../../src/config/prisma";
import { storageProvider } from "../../src/storage";
import { signAccessToken } from "../../src/utils/tokens";
import type { AuthenticatedUser } from "../../src/types/auth";
import { disconnectFixtureDatabase, fixturePrisma } from "../helpers/fixture-database";
import { createFixtureMfa } from "../helpers/mfa-fixtures";

export type Actor = { id: string; token: string; user: AuthenticatedUser };
export type Team = { eventId: string; admin: Actor; manager: Actor; finance: Actor; approver: Actor; student: Actor };

const run = randomUUID();
const userIds: string[] = [];
const eventIds: string[] = [];
let server: Server | null = null;
let baseUrl = "";

function assertLocalDatabase() {
  assert(env.NODE_ENV !== "production" && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(env.DATABASE_URL).hostname), "Local database required");
}

export async function createActor(label: string, eventId: string, roleCode: RoleCode | "SYSTEM_ADMIN" | "GENERAL_STUDENT"): Promise<Actor> {
  assertLocalDatabase();
  const user = await prisma.user.create({ data: { fullName: `Direct payment ${label}`, email: `dp-${label}-${randomUUID()}-${run}@example.invalid`, passwordHash: "fixture-not-a-login" } });
  userIds.push(user.id);
  await createFixtureMfa(user, run);
  const global = roleCode === "SYSTEM_ADMIN" || roleCode === "GENERAL_STUDENT";
  if (global) {
    const role = await prisma.role.findUniqueOrThrow({ where: { code: roleCode } });
    await prisma.userRole.create({ data: { userId: user.id, roleId: role.id } });
  } else {
    await prisma.eventTeamMember.create({ data: { userId: user.id, eventId, roleCode } });
  }
  const session = await prisma.refreshToken.create({ data: { userId: user.id, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000), mfaVerifiedAt: new Date() } });
  return {
    id: user.id,
    token: signAccessToken(user.id, user.sessionVersion, session.id),
    user: {
      id: user.id, fullName: user.fullName, email: user.email, status: "ACTIVE",
      roles: global ? [roleCode as RoleCode] : [],
      eventRoles: global ? [] : [{ eventId, roleCode: roleCode as RoleCode }],
    },
  };
}

export async function createControlledEvent(status: EventStatus = EventStatus.IN_PROGRESS): Promise<Team> {
  assertLocalDatabase();
  const event = await prisma.event.create({ data: { title: `Direct payment fixture ${run}`, slug: `dp-${randomUUID()}`, status } });
  eventIds.push(event.id);
  assert.equal(event.directPaymentRequired, true, "fixture event must be controlled");
  return {
    eventId: event.id,
    admin: await createActor("admin", event.id, "SYSTEM_ADMIN"),
    manager: await createActor("manager", event.id, RoleCode.EVENT_MANAGEMENT_USER),
    finance: await createActor("finance", event.id, RoleCode.FINANCIAL_CONTROLLER),
    approver: await createActor("approver", event.id, RoleCode.ORGANIZATIONAL_APPROVER),
    student: await createActor("student", event.id, "GENERAL_STUDENT"),
  };
}

export async function api(actor: Actor | null, method: string, path: string, body?: unknown | FormData, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  assert(server, "startFixtureServer() must run first");
  const isForm = body instanceof FormData;
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}),
      ...(body !== undefined && !isForm ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(body === undefined ? {} : { body: isForm ? body : JSON.stringify(body) }),
  });
  const text = await response.text();
  let parsed: any = text;
  try { parsed = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
  return { status: response.status, body: parsed };
}

export function pdf(label: string): Blob {
  return new Blob([`%PDF-1.4\n% ${label}\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n`], { type: "application/pdf" });
}

export async function startFixtureServer(): Promise<void> {
  if (server) return;
  const listening = createApp().listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => listening.once("listening", resolve));
  const address = listening.address();
  assert(address && typeof address !== "string");
  server = listening;
  baseUrl = `http://127.0.0.1:${address.port}/api`;
}

export async function stopFixtureServer(): Promise<void> {
  const current = server;
  server = null;
  if (current) await new Promise<void>((resolve) => current.close(() => resolve()));
}

// The app's own database account cannot delete evidence, so cleanup uses the
// separate fixture client (the same client when no isolated pair is configured).
export async function cleanupFixtures(): Promise<void> {
  // Evidence links are Restrict, so delete children before their parents.
  const advances = await fixturePrisma.cashAdvance.findMany({ where: { eventId: { in: eventIds } }, select: { id: true } });
  const lines = await fixturePrisma.cashAdvanceLine.findMany({ where: { cashAdvanceId: { in: advances.map((a) => a.id) } }, select: { id: true } });
  const invoices = await fixturePrisma.vendorInvoice.findMany({ where: { eventId: { in: eventIds } }, select: { id: true } });
  const requests = await fixturePrisma.expenseRequest.findMany({ where: { eventId: { in: eventIds } }, select: { id: true } });
  const records = await fixturePrisma.expenseRecord.findMany({ where: { eventId: { in: eventIds } }, select: { id: true } });
  // Some documents cascade with their parents, so remove every stored file first.
  const stored = await fixturePrisma.supportingDocument.findMany({
    where: { OR: [
      { expenseRequestId: { in: requests.map((r) => r.id) } },
      { expenseQuotation: { expenseRequestId: { in: requests.map((r) => r.id) } } },
      { expenseRecordId: { in: records.map((r) => r.id) } },
      { vendorInvoiceId: { in: invoices.map((i) => i.id) } },
      { cashAdvanceLineId: { in: lines.map((l) => l.id) } },
    ] },
    select: { relativePath: true },
  });
  await Promise.all(stored.map((doc) => storageProvider.removeFile(doc.relativePath).catch(() => undefined)));
  await fixturePrisma.supportingDocument.deleteMany({ where: { OR: [
    { cashAdvanceLineId: { in: lines.map((l) => l.id) } },
    { vendorInvoiceId: { in: invoices.map((i) => i.id) } },
    { expenseRecordId: { in: records.map((r) => r.id) } },
  ] } });
  await fixturePrisma.complaint.deleteMany({ where: { OR: [{ eventId: { in: eventIds } }, { submittedById: { in: userIds } }] } });
  await fixturePrisma.financialIdempotency.deleteMany({ where: { eventId: { in: eventIds } } });
  await fixturePrisma.expenseRecord.deleteMany({ where: { eventId: { in: eventIds } } });
  await fixturePrisma.cashAdvanceLine.deleteMany({ where: { id: { in: lines.map((l) => l.id) } } });
  await fixturePrisma.cashAdvance.deleteMany({ where: { id: { in: advances.map((a) => a.id) } } });
  await fixturePrisma.vendorInvoice.deleteMany({ where: { id: { in: invoices.map((i) => i.id) } } });
  // Vendors are shared across events: remove the links first, then every vendor this run created.
  await fixturePrisma.eventVendor.deleteMany({ where: { eventId: { in: eventIds } } });
  await fixturePrisma.vendor.deleteMany({ where: { createdById: { in: userIds }, eventVendors: { none: {} }, invoices: { none: {} } } });
  await fixturePrisma.event.deleteMany({ where: { id: { in: eventIds } } });
  await fixturePrisma.user.deleteMany({ where: { id: { in: userIds } } });
  eventIds.length = 0;
  userIds.length = 0;
  await disconnectFixtureDatabase();
}
