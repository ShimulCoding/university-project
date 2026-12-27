import assert from "node:assert/strict";
import { PrismaClient } from "@prisma/client";
import { prisma } from "../../src/config/prisma";
import { env } from "../../src/config/env";
import { fixtureConnectionEnvironment, fixtureDatabaseBoundary } from "./fixture-boundary";

export { fixtureDatabaseBoundary } from "./fixture-boundary";

const fixtureUrl = process.env.VERIFY_FIXTURE_DATABASE_URL;
const isolated = process.env.VERIFY_ISOLATED_RUNTIME === "true";
const connection = fixtureConnectionEnvironment(process.env);
assert(connection.connectionMode === "direct" || isolated, "Pooled fixture verification requires explicit isolated mode");

if (isolated || fixtureUrl) {
  assert(isolated && env.NODE_ENV !== "production" && fixtureUrl, "An alternate fixture client requires explicit isolated verification and a separate credential");
  fixtureDatabaseBoundary(env.DATABASE_URL, fixtureUrl, connection);
}
// Preserve existing verifier invocation; no alternate credential means no elevation.
// Restricted-runtime acceptance always requires isolated=true and a verified pair.
export const fixturePrisma = fixtureUrl
  ? new PrismaClient({ datasources: { db: { url: fixtureUrl } }, log: [] })
  : prisma;

export async function verifyFixtureDatabase() {
  if (!fixtureUrl) { assert(!isolated); return; }
  assert(isolated && env.NODE_ENV !== "production", "A privileged fixture client must explicitly opt into isolated mode");
  const database = fixtureDatabaseBoundary(env.DATABASE_URL, fixtureUrl, connection);
  const [runtime, fixture] = await Promise.all([
    prisma.$queryRaw<Array<{ database: string; role: string }>>`SELECT current_database() AS database, current_user AS role`,
    fixturePrisma.$queryRaw<Array<{ database: string; role: string }>>`SELECT current_database() AS database, current_user AS role`,
  ]);
  assert(runtime.length === 1 && fixture.length === 1 && runtime[0]!.database === database && fixture[0]!.database === database && runtime[0]!.role === `${database}_runtime` && fixture[0]!.role === `${database}_migration`, "Actual fixture/runtime identities must match the isolated target");
}

export async function disconnectFixtureDatabase() {
  if (fixturePrisma !== prisma) await fixturePrisma.$disconnect();
}

export function fixtureFailureDiagnostics(value: unknown) {
  const error = value as { name?: unknown; stack?: unknown; code?: unknown; meta?: { code?: unknown }; statusCode?: unknown; actual?: unknown; expected?: unknown };
  const knownKinds = ["Error", "TypeError", "ReferenceError", "AssertionError", "TimeoutError", "ZodError", "PrismaClientInitializationError", "PrismaClientKnownRequestError", "PrismaClientUnknownRequestError", "PrismaClientValidationError", "AppError"];
  // Only the place in the suite: messages can hold fixture passwords or addresses.
  const place = typeof error?.stack === "string" ? /[\\/]scripts[\\/]([\w-]+\.ts:\d+)/.exec(error.stack)?.[1] : undefined;
  return {
    verificationFailure: true,
    ...(place ? { at: place } : {}),
    ...(typeof error?.name === "string" && knownKinds.includes(error.name) ? { kind: error.name } : {}),
    ...(typeof error?.code === "string" && /^[A-Z][A-Z0-9_]{0,30}$/.test(error.code) ? { code: error.code } : {}),
    ...(typeof error?.meta?.code === "string" && /^[A-Z0-9]{5}$/.test(error.meta.code) ? { databaseCode: error.meta.code } : {}),
    ...(typeof error?.statusCode === "number" ? { status: error.statusCode } : {}),
    ...(typeof error?.actual === "number" ? { actual: error.actual } : {}),
    ...(typeof error?.expected === "number" ? { expected: error.expected } : {}),
  };
}
