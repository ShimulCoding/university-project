import type { Metadata } from "next";
import { Doto, IBM_Plex_Mono, Instrument_Sans } from "next/font/google";
import { cookies } from "next/headers";
import { SessionRecovery } from "@/components/providers/session-recovery";
import { accessCookieExpired } from "@/lib/session";

import "./globals.css";

const instrumentSans = Instrument_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  axes: ["wdth"],
  display: "swap",
});

const doto = Doto({
  variable: "--font-print",
  subsets: ["latin"],
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "MU CSE Financial Transparency Platform",
    template: "%s | MU CSE Financial Transparency Platform",
  },
  description:
    "A trust-first financial transparency platform for MU CSE Society with public-safe reporting, audit-ready controls, and role-protected internal workflows.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const cookieStore = await cookies();
  const access = cookieStore.get(process.env.ACCESS_TOKEN_COOKIE_NAME || "mu_access_token")?.value;
  const refresh = cookieStore.has(process.env.REFRESH_TOKEN_COOKIE_NAME || "mu_refresh_token");
  const expired = accessCookieExpired(access);
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${instrumentSans.variable} ${doto.variable} ${plexMono.variable}`} suppressHydrationWarning>
        <a href="#main-content" className="skip-link">Skip to content</a>
        <SessionRecovery needed={refresh && expired}>{children}</SessionRecovery>
      </body>
    </html>
  );
}
