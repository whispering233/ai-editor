import { useMemo, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import type { OutlineTree } from "@whispering233/ai-editor-shared";
import { matchOutlineNodes } from "../../lib/outline-search";
import { numberOutline } from "../../lib/outline-tree";
import { OutlineSearchRow } from "../outline/outline-search-row";

interface CanvasSearchControlProps {
  outline: OutlineTree | null;
  onPick: (nodeId: string) => void;
}

export function CanvasSearchControl({ outline, onPick }: CanvasSearchControlProps) {
  const { fitView } = useReactFlow();
  const [search, setSearch] = useState("");
  const hits = useMemo(
    () => matchOutlineNodes(outline?.children ?? [], search, { types: ["chapter"] }),
    [outline, search],
  );
  const labels = useMemo(() => numberOutline(outline).labels, [outline]);

  return (
    <OutlineSearchRow
      className="w-48 px-0 pb-0"
      value={search}
      onChange={setSearch}
      hits={hits}
      labels={labels}
      placeholder="搜索章节…"
      onPick={(hit) => {
        onPick(hit.id);
        void fitView({ nodes: [{ id: hit.id }], maxZoom: 1, duration: 200 });
        setSearch("");
      }}
    />
  );
}
