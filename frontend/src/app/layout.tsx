import type { Metadata } from "next";
import { Fraunces, IBM_Plex_Mono, Public_Sans } from "next/font/google";
import { NoticeRegion } from "@/components/ui/notice-region";
import { SessionRecovery } from "@/components/providers/session-recovery";
import { readSessionCookies } from "@/lib/session-server";

import "./globals.css";

const publicSans = Public_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
});

const fraunces = Fraunces({
  variable: "--font-display",
  subsets: ["latin"],
  display: "swap",
});

const plexMono = IBM_Plex_Mono({
  variable: "--font-mono",
  subsets: ["latin"],
  weight: ["400", "500"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "MU CSE Transparency: society events and finances",
    template: "%s | MU CSE Transparency",
  },
  description:
    "Events of the MU CSE Society: register, pay, and see what happened to the money.",
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const { needsRenewal } = await readSessionCookies();
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body className={`${publicSans.variable} ${fraunces.variable} ${plexMono.variable}`} suppressHydrationWarning>
        <a href="#main-content" className="skip-link">Skip to content</a>
        <SessionRecovery needed={needsRenewal}>{children}</SessionRecovery>
        <NoticeRegion />
      </body>
    </html>
  );
}
