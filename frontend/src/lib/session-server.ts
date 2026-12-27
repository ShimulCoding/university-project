import { cookies } from "next/headers";

import { accessCookieExpired } from "@/lib/session";

/** What the browser's own cookies say. Only decides which words are shown; every answer is checked by the backend. */
export async function readSessionCookies() {
  const store = await cookies();
  const access = store.get(process.env.ACCESS_TOKEN_COOKIE_NAME || "mu_access_token")?.value;
  const canRenew = store.has(process.env.REFRESH_TOKEN_COOKIE_NAME || "mu_refresh_token");
  const expired = accessCookieExpired(access);
  return { needsRenewal: canRenew && expired, signedIn: canRenew || (Boolean(access) && !expired) };
}
