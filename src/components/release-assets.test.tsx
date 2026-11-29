import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SponsorCatalogRow, SponsorSlot } from "./sponsor-slot";
import { VIDEOS_ENABLED } from "~/lib/video-flag";
import { isVideoExplainerEnabled } from "~/server/explainer/config";

vi.mock("server-only", () => ({}));
vi.mock("~/hooks/use-sponsor-campaign", () => ({
  useSponsorCampaign: () => ({
    campaign: { id: "sent-2026-09", sponsor: "Sent" },
    confirmed: true,
  }),
}));

describe("v0.1.0 optional assets", () => {
  it("renders no sponsor logo or advertising entry even with an active campaign", () => {
    const slot = render(<SponsorSlot surface="home" />);
    expect(slot.container).toBeEmptyDOMElement();
    slot.unmount();
    const row = render(<SponsorCatalogRow />);
    expect(row.container).toBeEmptyDOMElement();
  });

  it("keeps video navigation disabled", () => {
    expect(VIDEOS_ENABLED).toBe(false);
  });

  it("does not allow an environment flag to enable excluded video media", () => {
    vi.stubEnv("VIDEO_EXPLAINER_ENABLED", "1");
    try {
      expect(isVideoExplainerEnabled()).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
