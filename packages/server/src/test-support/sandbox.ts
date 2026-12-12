import { homedir } from "node:os";
import { afterEach, beforeEach, expect } from "vitest";
import { resetModelRuntime } from "../model-runtime.js";
import { makeTempDir } from "./temp.js";

let homeDir = "";
let originalHome: string | undefined;
let originalUserProfile: string | undefined;

export interface SandboxHome {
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
