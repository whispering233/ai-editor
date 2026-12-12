import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";

import {
  DIALOG_WIDTHS,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./dialog";

describe("Dialog（换芯 antd Modal）", () => {
  it("SSR 恒为空串：open=true / false 都不输出（记录事实，别在此补可见性断言）", () => {
    const render = (open: boolean) =>
      renderToString(
        <Dialog open={open} onOpenChange={() => {}}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>导入书籍</DialogTitle>
            </DialogHeader>
            <DialogFooter>内容</DialogFooter>
          </DialogContent>
        </Dialog>,
      );
    expect(render(false)).toBe("");
    expect(render(true)).toBe("");
  });

  it("宽度档位映射是单一来源（调用点只给档位名）", () => {
    expect(DIALOG_WIDTHS).toEqual({ sm: 384, md: 448, lg: 512, xl: 576, "2xl": 672 });
    expect(DIALOG_WIDTHS.md).toBe(448);
  });
});
