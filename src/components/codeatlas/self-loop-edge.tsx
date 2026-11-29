"use client";

import { BaseEdge, Handle, Position, type EdgeProps } from "@xyflow/react";
import type { CodeFlowEdge } from "~/features/codeatlas/graph-adapter";

/** Dedicated right-side ports keep projected loops outside the node body. */
export function SelfLoopHandles() {
  return (
    <>
      <Handle
        id="self-source"
        type="source"
        position={Position.Right}
        style={{ top: 28 }}
      />
      <Handle
        id="self-target"
        type="target"
        position={Position.Right}
        style={{ top: 56 }}
      />
    </>
  );
}

export function SelfLoopEdge(props: EdgeProps<CodeFlowEdge>) {
  const { sourceX, sourceY, targetX, targetY, data } = props;
  const outsideX =
    Math.max(sourceX, targetX) + 64 + (data?.view?.loopIndex ?? 0) * 28;
  const path = `M ${sourceX},${sourceY} C ${outsideX},${sourceY - 16} ${outsideX},${targetY + 16} ${targetX},${targetY}`;
  return (
    <BaseEdge
      id={props.id}
      path={path}
      markerEnd={props.markerEnd}
      style={props.style}
      interactionWidth={props.interactionWidth}
      label={props.label}
      labelX={(Math.max(sourceX, targetX) + outsideX * 3) / 4}
      labelY={(sourceY + targetY) / 2}
      labelStyle={props.labelStyle}
      labelShowBg={props.labelShowBg}
      labelBgStyle={props.labelBgStyle}
      labelBgPadding={props.labelBgPadding}
      labelBgBorderRadius={props.labelBgBorderRadius}
    />
  );
}
