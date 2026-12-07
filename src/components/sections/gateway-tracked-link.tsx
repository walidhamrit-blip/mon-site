"use client";

import type { ReactNode } from "react";
import { LocalizedLink } from "@/components/localized-link";
import { trackEvent } from "@/lib/analytics";

/** Keeps gateway click analytics in a tiny client leaf; the cards stay server-rendered. */
export function GatewayTrackedLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <LocalizedLink href={href} className={className} onClick={() => trackEvent({ name: "gateway_click", path: href })}>
      {children}
    </LocalizedLink>
  );
}
