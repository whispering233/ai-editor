// 测试装配基座：家目录沙箱
//
// Windows 的 `os.homedir()` **只读 `USERPROFILE`**，只改 `HOME` 会让用例静默读写真实
// `~/.pi/agent` / `~/.ai-editor/pi-agent`（曾经因此污染过本机配置）。守卫 `expect(homedir())
// .toBe(dir)` 的用处：沙箱失效时在 beforeEach 就红，而不是让用例去动真实家目录。
// HOME 变了必须重建 pi 运行时单例（它持有 agent dir 的绝对路径）。

import { homedir } from "node:os";
import { afterEach, beforeEach, expect } from "vitest";
import { resetModelRuntime } from "../model-runtime.js";
import { makeTempDir } from "./temp.js";

let homeDir = "";
let originalHome: string | undefined;
let originalUserProfile: string | undefined;

export interface SandboxHome {
  /** 本次用例的家目录（沙箱根） */
  home(): string;
}

export function sandboxHome(): SandboxHome {
  beforeEach(() => {
    originalHome = process.env.HOME;
    originalUserProfile = process.env.USERPROFILE;
    homeDir = makeTempDir("ai-editor-home-");
    process.env.HOME = homeDir;
    process.env.USERPROFILE = homeDir;
    expect(homedir()).toBe(homeDir);
    resetModelRuntime();
  });

  afterEach(() => {
    if (originalHome !== undefined) process.env.HOME = originalHome;
    else delete process.env.HOME;
    if (originalUserProfile !== undefined) process.env.USERPROFILE = originalUserProfile;
    else delete process.env.USERPROFILE;
    resetModelRuntime();
  });

  return { home: () => homeDir };
}
