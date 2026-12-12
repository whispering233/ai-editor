import { useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { CommentOutlined, LinkOutlined } from "@ant-design/icons";
import type { FocusContext } from "../../lib/focus";
import { useChatStore } from "../../stores/chat";
import { CreateRelationDialog, type RelationSource } from "./create-relation-dialog";
import {
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuPortal,
  ContextMenuRoot,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../ui/context-menu";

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
  extraItems?: ReactNode;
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

  return (
    <ContextMenuRoot>
      <ContextMenuTrigger render={trigger}>{children}</ContextMenuTrigger>
      <ContextMenuPortal>
        <ContextMenuContent className="w-44">
          <ContextMenuGroup>
            <ContextMenuLabel className="max-w-40 truncate">{source.name}</ContextMenuLabel>
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuItem onClick={handleInjectFocus}>
            <CommentOutlined className="text-sm" />
            注入会话上下文
          </ContextMenuItem>
          <ContextMenuItem onClick={() => setRelationOpen(true)}>
            <LinkOutlined className="text-sm" />
            建立关联
          </ContextMenuItem>
          {extraItems !== undefined && (
            <>
              <ContextMenuSeparator />
              {extraItems}
            </>
          )}
        </ContextMenuContent>
      </ContextMenuPortal>
      {relationOpen && (
        <CreateRelationDialog
          source={source}
          onCreated={() => onCreated?.()}
          onClose={() => setRelationOpen(false)}
        />
      )}
    </ContextMenuRoot>
  );
}
