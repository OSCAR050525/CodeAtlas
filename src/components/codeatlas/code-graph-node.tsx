"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Braces, FileCode2, Layers3, Box } from "lucide-react";
import type { CodeFlowNode } from "~/features/codeatlas/graph-adapter";
import { nodeKindStyle } from "~/features/codeatlas/graph-presentation";
import styles from "./workspace.module.css";
import { SelfLoopHandles } from "./self-loop-edge";

const icons = {
  module: Layers3,
  file: FileCode2,
  function: Braces,
  component: Box,
};

export function CodeGraphNode({ data, selected }: NodeProps<CodeFlowNode>) {
  const Icon = icons[data.kind];
  return (
    <div
      className={`${styles.graphNode} ${selected ? styles.selectedGraphNode : ""}`}
      style={nodeKindStyle(data.kind)}
      data-kind={data.kind}
    >
      <Handle type="target" position={Position.Left} />
      <div className={styles.nodeType}>
        <Icon size={13} />
        <span>{data.kind}</span>
        <span className={styles.nodeDot} />
      </div>
      <strong title={data.label}>{data.label}</strong>
      <div className={styles.nodePath} title={data.path ?? undefined}>
        {data.path ?? data.groupLabel}
      </div>
      <Handle type="source" position={Position.Right} />
      {data.hasSelfLoops && <SelfLoopHandles />}
    </div>
  );
}
