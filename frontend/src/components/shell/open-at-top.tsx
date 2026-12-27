"use client";

import { useEffect } from "react";

/**
 * A sign-in screen takes the place of the page that was asked for, and then the
 * router does not scroll up by itself: a link in the footer opened at the bottom.
 */
export function OpenAtTop() {
  // Braces matter: newer browsers return a promise here, and React would call it as a clean-up.
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);
  return null;
}
