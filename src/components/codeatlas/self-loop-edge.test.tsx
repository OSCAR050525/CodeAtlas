import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Position } from "@xyflow/react";
import { SelfLoopEdge } from "./self-loop-edge";
import type { CodeFlowEdge } from "~/features/codeatlas/graph-adapter";
import type { EdgeProps } from "@xyflow/react";

afterEach(cleanup);

const props: EdgeProps<CodeFlowEdge> = {
  id: "loop",
  source: "group:a",
  target: "group:a",
  sourceX: 288,
  sourceY: 28,
  targetX: 288,
  targetY: 56,
  sourcePosition: Position.Right,
  targetPosition: Position.Right,
  data: {
    from: "original_a",
    to: "original_b",
    label: null,
    description: null,
    style: "solid",
    view: { loopIndex: 0 },
  },
  markerEnd: "url(#arrow)",
  style: { stroke: "#285347" },
  interactionWidth: 22,
};

it("renders a finite external loop and keeps its click target separate from normal relationships", () => {
  const loopClick = vi.fn(),
    otherClick = vi.fn();
  const { container, rerender } = render(
    <svg>
      <g onClick={loopClick}>
        <SelfLoopEdge {...props} />
      </g>
      <g onClick={otherClick}>
        <path data-testid="other-edge" d="M0 0 L10 10" />
      </g>
    </svg>,
  );
  const path = container.querySelector(".react-flow__edge-path")!;
  expect(path.getAttribute("d")).toBe("M 288,28 C 352,12 352,72 288,56");
  expect(path.getAttribute("marker-end")).toBe("url(#arrow)");
  fireEvent.click(container.querySelector(".react-flow__edge-interaction")!);
  expect(loopClick).toHaveBeenCalledOnce();
  expect(otherClick).not.toHaveBeenCalled();
  fireEvent.click(container.querySelector('[data-testid="other-edge"]')!);
  expect(otherClick).toHaveBeenCalledOnce();
  rerender(
    <svg>
      <SelfLoopEdge
        {...props}
        data={{ ...props.data!, view: { loopIndex: 1 } }}
      />
    </svg>,
  );
  expect(
    container.querySelector(".react-flow__edge-path")?.getAttribute("d"),
  ).toBe("M 288,28 C 380,12 380,72 288,56");
});
