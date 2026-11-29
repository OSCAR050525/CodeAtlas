"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Layers3 } from "lucide-react";
import type { CodeFlowNode } from "~/features/codeatlas/graph-adapter";
import styles from "./workspace.module.css";
import { SelfLoopHandles } from "./self-loop-edge";

export function ModuleGroupNode({ data, selected }: NodeProps<CodeFlowNode>) {
  const group = data.group!;
  return (
    <div
      className={`${styles.moduleGroup} ${selected ? styles.selectedGraphNode : ""}`}
    >
      <Handle type="target" position={Position.Left} style={{ top: 32 }} />
      <div className={`module-drag-handle ${styles.moduleHeading}`}>
        <div>
          <Layers3 size={15} />
          <strong title={group.name}>{group.name}</strong>
          <span>{group.entityIds.length}</span>
        </div>
        <p title={group.description ?? undefined}>
          {group.description ??
            (group.isUnassigned ? "No group assigned" : "Architecture module")}
        </p>
      </div>
      {group.entityIds.length === 0 && (
        <span className={styles.emptyModule}>No architecture entities</span>
      )}
      <Handle type="source" position={Position.Right} style={{ top: 32 }} />
      {data.hasSelfLoops && <SelfLoopHandles />}
    </div>
  );
}
