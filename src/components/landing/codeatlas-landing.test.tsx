import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodeAtlasLanding } from "./codeatlas-landing";

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

beforeEach(() => push.mockReset());
afterEach(cleanup);

describe("CodeAtlas landing", () => {
  it("offers a standalone product entry and an explicitly interactive demo", () => {
    render(<CodeAtlasLanding />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Less searching.More understanding.",
    );
    expect(
      screen.getByRole("link", { name: /Explore the demo/ }),
    ).toHaveAttribute("href", "/workspace");
    expect(
      screen.getByRole("link", { name: "CodeAtlas home" }),
    ).toHaveAttribute("href", "/");
    expect(
      screen.getByLabelText("Illustrative architecture map"),
    ).toHaveTextContent("ILLUSTRATION");
    expect(
      screen.queryByText(/GitDiagram|Advertise|Sponsor/i),
    ).not.toBeInTheDocument();
  });

  it.each([
    "https://github.com/pmndrs/zustand",
    "pmndrs/zustand",
    "https://github.com/pmndrs/zustand.git/tree/main",
  ])("carries %s into the workspace without generating", (input) => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    try {
      render(<CodeAtlasLanding />);
      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: input },
      });
      fireEvent.click(screen.getByRole("button", { name: "Open workspace" }));
      expect(push).toHaveBeenCalledExactlyOnceWith(
        "/workspace?repository=pmndrs%2Fzustand",
      );
      expect(fetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each(["", "not a repository", "https://example.com/a/b", "acme/.."])(
    "rejects invalid input %s without navigating",
    (input) => {
      render(<CodeAtlasLanding />);
      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: input },
      });
      fireEvent.click(screen.getByRole("button", { name: "Open workspace" }));
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Enter a GitHub repository URL or owner/repo.",
      );
      expect(screen.getByRole("textbox")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      expect(push).not.toHaveBeenCalled();
    },
  );
});
