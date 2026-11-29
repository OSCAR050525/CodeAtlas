"use client";

import { usePathname } from "next/navigation";

/** The standalone workspace fills the viewport; all original routes keep their chrome. */
export function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  return pathname === "/codeatlas" ? null : children;
}
