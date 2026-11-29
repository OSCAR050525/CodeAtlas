"use client";

import { useRef, useState } from "react";
import { Search, X, CornerDownLeft } from "lucide-react";
import type { DiagramGraphNode } from "~/features/diagram/graph";
import { searchNodes } from "~/features/codeatlas/graph-adapter";
import styles from "./workspace.module.css";

export function GraphSearch({
  nodes,
  onSelect,
}: {
  nodes: DiagramGraphNode[];
  onSelect: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const matches = searchNodes(nodes, query);
  const results = matches.slice(0, 8);
  const expanded = open && query.trim().length > 0;
  function select(node: DiagramGraphNode) {
    onSelect(node.id);
    setOpen(false);
    inputRef.current?.blur();
  }

  return (
    <div
      className={styles.search}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <Search size={16} aria-hidden="true" />
      <input
        ref={inputRef}
        aria-label="Search nodes"
        role="combobox"
        aria-expanded={expanded}
        aria-controls="codeatlas-search-results"
        aria-autocomplete="list"
        aria-activedescendant={
          expanded && results[active]
            ? `result-${results[active].id}`
            : undefined
        }
        placeholder="Search files, modules, functions..."
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") setOpen(false);
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
            setActive((index) =>
              Math.max(
                0,
                Math.min(
                  results.length - 1,
                  index + (event.key === "ArrowDown" ? 1 : -1),
                ),
              ),
            );
          }
          if (event.key === "Enter" && results[active]) {
            event.preventDefault();
            select(results[active]);
          }
        }}
      />
      {query ? (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => {
            setQuery("");
            inputRef.current?.focus();
          }}
        >
          <X size={14} />
        </button>
      ) : (
        <span className={styles.searchHint}>Find in map</span>
      )}
      {expanded && (
        <div
          className={styles.searchResults}
          id="codeatlas-search-results"
          role="listbox"
          aria-label="Matching nodes"
        >
          <div className={styles.searchCaption}>
            {matches.length} matching nodes · Enter to locate
          </div>
          {results.length === 0 && (
            <p>No matching nodes. Try a file path or function name.</p>
          )}
          {results.map((node, index) => (
            <button
              type="button"
              role="option"
              id={`result-${node.id}`}
              aria-selected={active === index}
              key={node.id}
              onMouseEnter={() => setActive(index)}
              onClick={() => select(node)}
            >
              <span>
                <strong>{node.label}</strong>
                <small>{node.path}</small>
              </span>
              <CornerDownLeft size={13} aria-hidden="true" />
            </button>
          ))}
          {matches.length > results.length && (
            <div className={styles.searchCaption}>
              Refine your search to see more results.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
