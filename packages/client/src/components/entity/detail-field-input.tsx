import type { ReactNode } from "react";
import { Input, Select } from "antd";
import { TagsEditor } from "../ui/tags-editor";
import { OutlineNodeSelect } from "./outline-node-select";
import type { DetailFieldConfig } from "../../lib/entity-detail";
import type { FlatNodeOption } from "../../lib/outline-tree";

function fieldValue(raw: unknown): string {
  return raw === undefined || raw === null ? "" : String(raw);
}

export function DetailFieldInput({
  field,
  value,
  onChange,
  id,
  rows = 3,
  tagPool,
  nodeOptions,
  outlineEmptyAsNull = false,
  select,
  toggleClassName = "h-4 w-4 accent-accent-foreground",
  text,
}: {
  field: DetailFieldConfig;
  value: unknown;
  onChange: (v: unknown) => void;
  id?: string;
  rows?: number;
  tagPool?: readonly string[];
  nodeOptions?: readonly FlatNodeOption[];
  outlineEmptyAsNull?: boolean;
  select?: {
    allowClear?: boolean;
    placeholder?: string;
    emptyOption?: boolean;
    nullOnClear?: boolean;
  };
  toggleClassName?: string;
  text?: {
    placeholder?: string;
    list?: string;
    extra?: ReactNode;
  };
}) {
  const display = fieldValue(value);
  switch (field.control) {
    case "textarea":
      return (
        <Input.TextArea
          id={id}
          value={display}
          onChange={(e) => onChange(e.target.value)}
          rows={rows}
        />
      );
    case "number":
      return (
        <Input
          id={id}
          type="number"
          value={display}
          onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        />
      );
    case "tags":
      return (
        <TagsEditor
          values={Array.isArray(value) ? (value as string[]) : []}
          onChange={onChange}
          placeholder="输入后回车添加下一项"
          suggestions={field.key === "tags" ? tagPool : undefined}
          quickTags={field.key === "tags" ? tagPool : undefined}
        />
      );
    case "select":
      return (
        <Select
          id={id}
          className="w-full"
          allowClear={select?.allowClear}
          placeholder={select?.placeholder}
          value={select?.nullOnClear === true ? display || undefined : display}
          onChange={(v) => onChange(select?.nullOnClear === true ? (v ?? null) : v)}
          options={[
            ...(select?.emptyOption === true ? [{ value: "", label: "未设置" }] : []),
            ...(field.options ?? []).map((opt) => ({
              value: opt,
              label: field.optionsLabels?.[opt] ?? opt,
            })),
          ]}
        />
      );
    case "toggle":
      return (
        <input
          type="checkbox"
          checked={value === true}
          onChange={(e) => onChange(e.target.checked)}
          className={toggleClassName}
        />
      );
    case "outline-node":
      return (
        <OutlineNodeSelect
          value={display}
          onChange={(v) => onChange(outlineEmptyAsNull ? (v === "" ? null : v) : v)}
          nodeOptions={nodeOptions ?? []}
        />
      );
    default:
      return (
        <>
          <Input
            id={id}
            value={display}
            onChange={(e) => onChange(e.target.value)}
            placeholder={text?.placeholder}
            list={text?.list}
          />
          {text?.extra}
        </>
      );
  }
}
