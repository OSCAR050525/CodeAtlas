import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SiteChrome } from "./site-chrome";

const { navigation } = vi.hoisted(() => ({ navigation: { pathname: "/" } }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.pathname }));
afterEach(cleanup);

it.each(["/", "/owner/repository", "/browse"])(
  "retains the original site chrome at %s",
  (pathname) => {
    navigation.pathname = pathname;
    render(
      <SiteChrome>
        <span>Original navigation</span>
      </SiteChrome>,
    );
    expect(screen.getByText("Original navigation")).toBeInTheDocument();
  },
);

it("hides site chrome only at the standalone workspace", () => {
  navigation.pathname = "/codeatlas";
  render(
    <SiteChrome>
      <span>Original navigation</span>
    </SiteChrome>,
  );
  expect(screen.queryByText("Original navigation")).not.toBeInTheDocument();
});
