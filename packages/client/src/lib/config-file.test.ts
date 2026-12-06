// 配置文本快照比对的真值表（`lib/config-file.ts`）
//
// 判定只有逐字比较：服务端 `saveConfigFile` 原样落盘，任何「仅空白 / 仅注释 / 仅换行」的差异
// 都可能来自另一个写入口 ⇒ 一律视为已变化（宁可让用户点一次「重新读取」，也不静默回写）。
import { describe, expect, it } from "vitest";
import { CONFIG_STALE_MESSAGE, configFileChanged } from "./config-file";

describe("configFileChanged：配置文本快照比对", () => {
  it("逐字相同 = 未被改过", () => {
    expect(configFileChanged("{}", "{}")).toBe(false);
    expect(configFileChanged("", "")).toBe(false);
  });

  it("逐字不同 = 已被其他入口改过（含仅空白 / 仅换行 / 仅注释）", () => {
    expect(configFileChanged("{}", "{ }")).toBe(true);
    expect(configFileChanged('{"a":1}', '{"a":1}\n')).toBe(true);
    expect(configFileChanged("", "// 手写注释\n{}")).toBe(true);
  });

  it("提示文案指路「重新读取」", () => {
    expect(CONFIG_STALE_MESSAGE).toContain("重新读取");
  });
});
