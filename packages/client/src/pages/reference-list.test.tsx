import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ReferenceList from "./ReferenceList";

const html = renderToString(<ReferenceList />);

describe("参考资料列表页页头（卡 12.8）", () => {
  it("不再有文件扫描入口（「扫描」按钮 / 「未同步的本地文档」提示条）", () => {
    expect(html).not.toContain("扫描");
    expect(html).not.toContain("未同步");
  });

  it("新建入口 = 「导入 md 新建」+「新建」（旧的 md / link 双分流已删）", () => {
    expect(html).toContain("导入 md 新建");
    expect(html).toContain("新建");
    expect(html).not.toContain("新建 md 文档");
    expect(html).not.toContain("新建外源链接");
  });

  it("导入入口的隐藏文件框只收 markdown（md 新建；块 JSON 的导入在详情页）", () => {
    expect(html).toContain('accept=".md,.markdown,text/markdown"');
  });
});
