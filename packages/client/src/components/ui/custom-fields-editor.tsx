// 实体 `custom_fields` 键值组编辑器（`EntityDetail` 与人物详情共用一份；此前两处逐字节重复）。
// 边界：**仅有值时显示**——MVP 无法新增键（调用点按响应 data 已有该键渲染），行内部 state、
// 变更经 `onChange` 交回父表单（空键 / 纯空白键不落 record）。
import { useEffect, useState } from "react";
import { Button, Input } from "antd";

export function CustomFieldsEditor({
  value,
  onChange,
}: {
  value: Record<string, unknown> | undefined;
  onChange: (v: Record<string, unknown>) => void;
}) {
  const [rows, setRows] = useState<Array<{ key: string; value: string }>>(() =>
    Object.entries(value ?? {}).map(([k, v]) => ({ key: k, value: String(v ?? "") })),
  );

  // 外部值变化（重拉详情）时同步
  useEffect(() => {
    setRows(Object.entries(value ?? {}).map(([k, v]) => ({ key: k, value: String(v ?? "") })));
  }, [value]);

  function commit(next: Array<{ key: string; value: string }>) {
    setRows(next);
    const record: Record<string, unknown> = {};
    for (const r of next) {
      if (r.key.trim()) record[r.key.trim()] = r.value;
    }
    onChange(record);
  }

  return (
    <div className="flex flex-col gap-1.5">
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <div className="w-28">
            <Input
              value={r.key}
              onChange={(e) =>
                commit(rows.map((x, j) => (j === i ? { ...x, key: e.target.value } : x)))
              }
              placeholder="键"
            />
          </div>
          <Input
            value={r.value}
            onChange={(e) =>
              commit(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))
            }
            placeholder="值"
            className="flex-1"
          />
          <Button onClick={() => commit(rows.filter((_, j) => j !== i))}>删除</Button>
        </div>
      ))}
      <Button className="self-start" onClick={() => commit([...rows, { key: "", value: "" }])}>
        + 添加字段
      </Button>
    </div>
  );
}
