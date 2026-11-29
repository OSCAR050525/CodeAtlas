import type { CSSProperties } from "react";
import { classifyMapEntity } from "./graph-map";

/** View-only classification; never changes the generator's original type. */
export type CodeNodeKind = "module" | "file" | "function" | "component";

export const nodePresentation = {
  module: { label: "Module", color: "#65558B", background: "#F2EFF8" },
  file: { label: "File", color: "#2E6487", background: "#EDF4F9" },
  function: { label: "Function", color: "#2C6A51", background: "#EDF5EF" },
  component: { label: "Component", color: "#805C2E", background: "#FBF3E7" },
} as const satisfies Record<
  CodeNodeKind,
  { label: string; color: string; background: string }
>;

export const kindColors: Record<CodeNodeKind, string> = {
  module: nodePresentation.module.color,
  file: nodePresentation.file.color,
  function: nodePresentation.function.color,
  component: nodePresentation.component.color,
};

export const graphColors = {
  canvas: "#F7F8F4",
  surface: "#FFFFFF",
  text: "#242923",
  grid: "#D9DED6",
  edge: "#899587",
  focus: "#285347",
  minimapMask: "rgba(247, 248, 244, 0.72)",
} as const;

export function getNodeKind(type: string): CodeNodeKind {
  const { kind } = classifyMapEntity(type);
  if (kind === "function" || kind === "file") return kind;
  if (kind === "subsystem") return "module";
  return "component";
}

/** The same colors reach nodes, Explorer icons, Inspector badges and legends. */
export function nodeKindStyle(kind: CodeNodeKind): CSSProperties {
  return {
    "--atlas-kind-color": nodePresentation[kind].color,
    "--atlas-kind-bg": nodePresentation[kind].background,
  } as CSSProperties;
}
