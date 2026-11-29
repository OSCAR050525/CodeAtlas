import "~/styles/globals.css";

import { GeistSans } from "geist/font/sans";
import { codeAtlasMetadata } from "~/features/codeatlas/metadata";
import { chunkReloadScript } from "~/lib/chunk-reload";

export const metadata = codeAtlasMetadata;

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning className={GeistSans.variable}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: chunkReloadScript }} />
      </head>
      <body className="flex min-h-screen flex-col">{children}</body>
    </html>
  );
}
