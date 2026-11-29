import type { Metadata } from "next";

export const codeAtlasMetadata: Metadata = {
  title: "CodeAtlas — Understand your codebase",
  description:
    "An interactive codebase intelligence workspace. Map GitHub architecture, explore dependencies, and understand how the pieces connect.",
  applicationName: "CodeAtlas",
  keywords: [
    "CodeAtlas",
    "codebase intelligence",
    "architecture visualization",
  ],
  icons: { icon: "/codeatlas-map.svg" },
  openGraph: {
    type: "website",
    siteName: "CodeAtlas",
    title: "CodeAtlas — Understand your codebase",
    description: "See the architecture. Explore the connections.",
    // Explicitly exclude the original product's file-based social images.
    images: [],
  },
  twitter: {
    card: "summary",
    title: "CodeAtlas — Understand your codebase",
    description: "See the architecture. Explore the connections.",
    images: [],
  },
};

export const workspaceMetadata: Metadata = {
  ...codeAtlasMetadata,
  title: "Workspace · CodeAtlas",
  robots: { index: false, follow: false },
  other: { "darkreader-lock": "true" },
};
