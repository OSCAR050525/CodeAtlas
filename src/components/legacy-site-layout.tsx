import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Header } from "~/components/header";
import { Footer } from "~/components/footer";
import { LivePresence } from "~/components/live-presence";
import { CSPostHogProvider } from "~/app/providers";
import { SITE_URL } from "~/lib/site";

/** Keep the original product's providers and identity on its existing routes. */
export const legacyMetadata: Metadata = {
  applicationName: "GitDiagram",
  title: "GitDiagram",
  description:
    "Turn any GitHub repository into an interactive diagram for visualization in seconds.",
  metadataBase: new URL(SITE_URL),
  keywords: [
    "github",
    "git diagram",
    "git diagram generator",
    "git diagram tool",
    "git diagram maker",
    "git diagram creator",
    "diagram",
    "repository",
    "visualization",
    "code structure",
    "system design",
    "software architecture",
    "software design",
    "software engineering",
    "software development",
    "open source",
    "open source software",
    "ahmedkhaleel2004",
    "ahmed khaleel",
    "gitdiagram",
    "gitdiagram.com",
  ],
  authors: [
    { name: "Ahmed Khaleel", url: "https://github.com/ahmedkhaleel2004" },
  ],
  creator: "Ahmed Khaleel",
  icons: { icon: "/codeatlas-map.svg" },
  openGraph: {
    images: [],
    type: "website",
    locale: "en_US",
    url: SITE_URL,
    title: "GitDiagram - Repository to Diagram in Seconds",
    description:
      "Turn any GitHub repository into an interactive diagram for visualization.",
    siteName: "GitDiagram",
  },
  twitter: {
    images: [],
    card: "summary_large_image",
    title: "GitDiagram - Repository to Diagram in Seconds",
    description:
      "Turn any GitHub repository into an interactive diagram for visualization.",
    creator: "@ahmedkhaleel2004",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-video-preview": -1,
      "max-snippet": -1,
    },
  },
};

export function LegacySiteLayout({ children }: { children: ReactNode }) {
  return (
    <CSPostHogProvider>
      <Header />
      <div className="flex-grow">{children}</div>
      <Footer />
      <LivePresence />
    </CSPostHogProvider>
  );
}
