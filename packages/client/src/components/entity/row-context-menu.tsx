import { cloneElement, useState, type ReactElement, type ReactNode } from "react";
import { CommentOutlined, LinkOutlined } from "@ant-design/icons";
import { Dropdown, type MenuProps } from "antd";
import type { FocusContext } from "../../lib/focus";
import { useChatStore } from "../../stores/chat";
import { CreateRelationDialog, type RelationSource } from "./create-relation-dialog";

export function RowContextMenu({
  focus,
  source,
  onCreated,
  extraItems,
  trigger,
  children,
}: {
  focus: FocusContext;
  source: RelationSource;
  onCreated?: () => void;
  extraItems?: MenuProps["items"];
  trigger: ReactElement;
  children: ReactNode;
}) {
  const setFocusContext = useChatStore((s) => s.setFocusContext);
  const requestFocusInput = useChatStore((s) => s.requestFocusInput);
  const [relationOpen, setRelationOpen] = useState(false);

  function handleInjectFocus() {
    setFocusContext(focus);
    requestFocusInput();
  }

  const items: MenuProps["items"] = [
    {
      type: "group",
      key: "source",
      label: <span className="block max-w-40 truncate">{source.name}</span>,
      children: [
        {
          key: "inject-focus",
          icon: <CommentOutlined />,
          label: "注入会话上下文",
          onClick: handleInjectFocus,
        },
        {
          key: "create-relation",
          icon: <LinkOutlined />,
          label: "建立关联",
          onClick: () => setRelationOpen(true),
        },
      ],
    },
    ...(extraItems !== undefined ? [{ type: "divider" as const }, ...extraItems] : []),
  ];

  const triggerNode = children === undefined ? trigger : cloneElement(trigger, undefined, children);

  return (
    <>
      <Dropdown trigger={["contextMenu"]} menu={{ items }}>
        {triggerNode}
      </Dropdown>
      {relationOpen && (
        <CreateRelationDialog
          source={source}
          onCreated={() => onCreated?.()}
          onClose={() => setRelationOpen(false)}
        />
      )}
    </>
  );
}
