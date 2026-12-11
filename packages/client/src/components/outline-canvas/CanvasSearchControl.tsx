// 大纲画布的搜索（定位型；见 docs/ui/DESIGN.md「outline-search」）：按章名找到卡片 → fitView 到它并选中。与「筛选」分工——筛选只淡化不重排（画布是空间记忆），
// 搜索**不碰筛选 / 不重排 / 不隐藏**，只把视口送过去；命中列表内联在左上工具条里（复用 `OutlineSearchRow`）。
// 必须在 `<ReactFlow>` 子树内渲染：`useReactFlow()` 的 provider 由 ReactFlow 自己提供。
import { useMemo, useState } from "react";
import { useReactFlow } from "@xyflow/react";
import type { OutlineTree } from "@whispering233/ai-editor-shared";
import { matchOutlineNodes } from "../../lib/outline-search";
import { numberOutline } from "../../lib/outline-tree";
import { OutlineSearchRow } from "../outline/outline-search-row";

interface CanvasSearchControlProps {
  outline: OutlineTree | null;
  /** 选中命中的卡片（页面 state：与单击卡片同一选中态） */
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
        // fit 与手动平移等价：会经 onMoveEnd 写回该书视口记忆（搜索就是要「过去看」）
        void fitView({ nodes: [{ id: hit.id }], maxZoom: 1, duration: 200 });
        setSearch("");
      }}
    />
  );
}
