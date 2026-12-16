import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { RowContextMenu } from "./row-context-menu";

const baseProps = {
  focus: { focus_node_id: "n1" },
  source: { type: "outline_node" as const, id: "n1", name: "设定「宗门」", nodeType: "chapter" as const },
  trigger: <div data-kind="row" />,
};

describe("RowContextMenu 走查", () => {
  it("完整结构渲染不抛异常（关闭态菜单项不输出）", () => {
    const html = renderToString(
      <RowContextMenu {...baseProps}>
        <span>行</span>
      </RowContextMenu>,
    );
    expect(html).toContain("行");
    expect(html).not.toContain("注入会话上下文");
    expect(html).not.toContain("建立关联");
    expect(html).not.toContain("设定「宗门」");
  });

  it("Trigger 行内容 children 注入 trigger 元素内部（右键菜单触发区=整行）", () => {
    const html = renderToString(
      <RowContextMenu {...baseProps} trigger={<div data-kind="row" />}>
        <span>行内容</span>
      </RowContextMenu>,
    );
    expect(html).toContain("行内容");
    expect(html).toContain('data-kind="row"');
  });

  it("未传 children 时保留 trigger 自身子节点", () => {
    const html = renderToString(
      <RowContextMenu
        {...baseProps}
        trigger={
          <div data-kind="row">
            <span>固有行内容</span>
          </div>
        }
      >
        {undefined}
      </RowContextMenu>,
    );
    expect(html).toContain("固有行内容");
  });
});
