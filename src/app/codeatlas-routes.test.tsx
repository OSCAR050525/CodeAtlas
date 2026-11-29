import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import WorkspacePage, {
  metadata as workspacePageMetadata,
} from "./workspace/page";
import CompatibilityPage from "./codeatlas/page";
import RootLayout, { metadata as rootMetadata } from "./layout";
import {
  LegacySiteLayout,
  legacyMetadata,
} from "~/components/legacy-site-layout";
import { repositoryFromSearch } from "~/features/codeatlas/workspace-entry";

vi.mock("geist/font/sans", () => ({ GeistSans: { variable: "font-geist" } }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`REDIRECT:${path}`);
  },
}));
vi.mock("~/components/codeatlas/codeatlas-workspace", () => ({
  CodeAtlasWorkspace: () => <main>Workspace</main>,
}));
vi.mock("~/components/header", () => ({
  Header: () => <header>Legacy header</header>,
}));
vi.mock("~/components/footer", () => ({
  Footer: () => <footer>Legacy footer</footer>,
}));
vi.mock("~/components/live-presence", () => ({
  LivePresence: () => <span>Legacy presence</span>,
}));
vi.mock("~/app/providers", () => ({
  CSPostHogProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-provider="legacy-analytics">{children}</div>
  ),
}));
vi.mock("~/hooks/use-sponsor-campaign", () => ({
  SponsorCampaignProvider: ({ children }: { children: React.ReactNode }) => (
    <div data-provider="legacy-sponsor">{children}</div>
  ),
}));

describe("CodeAtlas route and layout boundaries", () => {
  it("leaves the shared root free of legacy components and providers", () => {
    const html = renderToStaticMarkup(
      <RootLayout>
        <main>CodeAtlas content</main>
      </RootLayout>,
    );
    expect(html).toContain("CodeAtlas content");
    expect(html).not.toMatch(
      /Legacy|legacy-sponsor|legacy-analytics|GitDiagram/,
    );
    expect(JSON.stringify(rootMetadata)).not.toMatch(
      /GitDiagram|gitdiagram\.com/,
    );
    expect(rootMetadata.openGraph?.images).toEqual([]);
    expect(rootMetadata.twitter?.images).toEqual([]);
    expect(rootMetadata.icons).toEqual({ icon: "/codeatlas-map.svg" });
    expect(workspacePageMetadata.robots).toEqual({
      index: false,
      follow: false,
    });
  });

  it("keeps legacy chrome without mounting the disabled sponsor provider", () => {
    const html = renderToStaticMarkup(
      <LegacySiteLayout>
        <main>Existing page</main>
      </LegacySiteLayout>,
    );
    expect(html).toContain("Legacy header");
    expect(html).toContain("Legacy footer");
    expect(html).toContain("Legacy presence");
    expect(html).not.toContain('data-provider="legacy-sponsor"');
    expect(html).toContain('data-provider="legacy-analytics"');
    expect(html).toContain("Existing page");
    expect(legacyMetadata.title).toBe("GitDiagram");
  });

  it("passes a normalized repository and a repository-specific identity to the workspace", async () => {
    const page = await WorkspacePage({
      searchParams: Promise.resolve({
        repository: "https://github.com/pmndrs/zustand.git",
      }),
    });
    expect(page.key).toBe("pmndrs/zustand");
    expect(page.props.initialRepository).toEqual({
      username: "pmndrs",
      repo: "zustand",
    });
    const demo = await WorkspacePage({ searchParams: Promise.resolve({}) });
    expect(demo.key).toBe("demo");
    expect(demo.props.initialRepository).toBeUndefined();
  });

  it.each([
    [{}, "/workspace"],
    [
      { repository: "pmndrs/zustand" },
      "/workspace?repository=pmndrs%2Fzustand",
    ],
    [{ repository: "https://example.com/evil" }, "/workspace"],
  ])("redirects the compatibility entry safely", async (searchParams, path) => {
    await expect(
      CompatibilityPage({
        searchParams: Promise.resolve(searchParams),
      }),
    ).rejects.toThrow(`REDIRECT:${path}`);
  });

  it("does not accept ambiguous or unsafe repository query parameters", () => {
    expect(
      repositoryFromSearch({ repository: ["a/b", "c/d"] }),
    ).toBeUndefined();
    expect(
      repositoryFromSearch({ repository: "//evil.example/a/b" }),
    ).toBeUndefined();
    expect(repositoryFromSearch({ repository: "owner/.." })).toBeUndefined();
  });
});
