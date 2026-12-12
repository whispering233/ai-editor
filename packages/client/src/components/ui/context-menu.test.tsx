import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import {
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuRoot,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "../ui/context-menu";

describe("ContextMenu 自绘实现走查", () => {
  it("完整结构渲染不抛异常（关闭态 Content 不输出）", () => {
    const html = renderToString(
      <ContextMenuRoot>
        <ContextMenuTrigger render={<div>行</div>} />
        <ContextMenuContent>
          <ContextMenuGroup>
            <ContextMenuLabel>设定「宗门」</ContextMenuLabel>
          </ContextMenuGroup>
          <ContextMenuSeparator />
          <ContextMenuItem>注入会话上下文</ContextMenuItem>
          <ContextMenuItem>建立关联</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenuRoot>,
    );
    expect(html).toContain("行");
    expect(html).not.toContain("注入会话上下文");
  });

  it("Trigger 行内容 children 注入 render 元素内部（右键菜单触发区=整行）", () => {
    const html = renderToString(
      <ContextMenuRoot>
        <ContextMenuTrigger render={<div data-kind="row" />}>
          <span>行内容</span>
        </ContextMenuTrigger>
        <ContextMenuContent />
      </ContextMenuRoot>,
    );
    expect(html).toContain("行内容");
  });

  it("裸 ContextMenuLabel 渲染文本（自绘无 Group 上下文依赖——旧 #31 契约退役）", () => {
    const html = renderToString(<ContextMenuLabel>设定「宗门」</ContextMenuLabel>);
    expect(html).toContain("设定「宗门」");
  });
});
