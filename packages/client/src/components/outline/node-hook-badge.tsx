import { CheckCircleFilled, FastForwardFilled, PushpinFilled } from "@ant-design/icons";
import { entityDetailPath } from "../../lib/entity-paths";
import type { NodeHookMark } from "../../lib/outline-hooks";

export const HOOK_MARK_LABEL: Record<NodeHookMark["relationType"], string> = {
  plants: "埋设",
  advances: "推进",
  resolves: "回收",
};

const HOOK_MARK_ICON: Record<NodeHookMark["relationType"], typeof PushpinFilled> = {
  plants: PushpinFilled,
  advances: FastForwardFilled,
  resolves: CheckCircleFilled,
};

export function NodeHookMarkBadge({ mark }: { mark: NodeHookMark }) {
  const Icon = HOOK_MARK_ICON[mark.relationType];
  const label = `${HOOK_MARK_LABEL[mark.relationType]}伏笔：${mark.hookName}`;
  return (
    <a
      href={`#${entityDetailPath("hook", mark.hookId)}`}
      draggable={false}
      className="shrink-0 rounded px-0.5 text-link hover:underline"
      title={`${label}（点击查看）`}
      aria-label={label}
    >
      <Icon className="text-xs" />
    </a>
  );
}
