// 大纲节点选择器（伏笔埋点 / 推进节点、时间点锚点、事件关联场景 / 章节、实体数据里的章节点字段共用；
// 此前四个页面各写一份）。选项由调用点给（`chapterNodeOptions` / `flattenTree` 等）——本组件不订阅
// outline store、也不收窄节点类型（「只列章」是调用点的口径）。
// 空选（「未设置」）回传空串；把「未设置」存成 null 的口径由调用点自己翻译（服务端 schema 为 nullable）。
import { Select } from "antd";
import type { FlatNodeOption } from "../../lib/outline-tree";

export function OutlineNodeSelect({
  value,
  onChange,
  nodeOptions,
  placeholder = "未设置",
  id,
}: {
  value: string;
  onChange: (v: string) => void;
  nodeOptions: readonly FlatNodeOption[];
  placeholder?: string;
  /** 透传给 antd `Select`，供 `<Field>` 的 `htmlFor` 落点 */
  id?: string;
}) {
  return (
    <Select
      id={id}
      className="w-full"
      value={value}
      onChange={(v) => onChange(v)}
      options={[
        { value: "", label: placeholder },
        ...nodeOptions.map((o) => ({
          value: o.id,
          label: `${`　`.repeat(o.depth)}${o.label}`,
        })),
      ]}
    />
  );
}
