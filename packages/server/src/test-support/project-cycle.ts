// 测试装配基座：项目周期（当前项目单例 + 模块级单例重置）
//
// 三件事必须成对做，否则「隔一个文件才红」：
// 1. `setCurrentProject(null)`：当前项目是模块级单例，不清会串到下一个用例；
// 2. `resetModelRuntime()`：pi 运行时单例持有 agent dir 与凭据快照，HOME 变了必须重建；
// 3. `defaultProposalStore.clear()`：提案仓也是模块级单例，直连 store 的用例不 boot 服务，
//    所以它不能只挂在 `bootTestServer` 的 teardown 上。

import { defaultProposalStore } from "@whispering233/ai-editor-agent";
import { afterEach, beforeEach } from "vitest";
import { resetModelRuntime } from "../model-runtime.js";
import { closeProject, getCurrentProject, setCurrentProject } from "../project-context.js";
import type { ProjectContext } from "../project-context.js";
import { openTestBook } from "./book.js";
import type { TestBook } from "./book.js";

export interface ProjectCycle {
  /** 打开书籍并设为当前项目（非 HTTP 用例） */
  open(book: TestBook): ProjectContext;
  /** 已打开的上下文设为当前项目 */
  attach(project: ProjectContext): ProjectContext;
}

function resetSingletons(): void {
  defaultProposalStore.clear();
  resetModelRuntime();
}

function attach(project: ProjectContext): ProjectContext {
  setCurrentProject(project);
  return project;
}

export function projectCycle(): ProjectCycle {
  beforeEach(() => {
    setCurrentProject(null);
    resetSingletons();
  });

  afterEach(() => {
    const current = getCurrentProject();
    if (current !== null) {
      closeProject(current);
    }
    setCurrentProject(null);
    resetSingletons();
  });

  return { open: (book) => attach(openTestBook(book)), attach };
}
