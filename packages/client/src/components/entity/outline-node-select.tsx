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
