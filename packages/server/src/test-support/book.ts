// 测试装配基座：书籍 fixture（三文件 + 空库）
//
// 只走生产管道：`initProject` 是 create 路由的创建语义（建目录 → 写 project.json →
// 写最小 outline.json → 建 data.db → 写 SCHEMA_VERSION）；打开一律走 `openProjectDatabase`
// （唯一打开管道，含迁移与未来版本判定）。**不要**在这里手搓 `openDatabase` + `setUserVersion`
// ——那会与生产口径分叉，迁移 / 坏库用例也就测不到真实入口（db 包自身的迁移测试除外）。
//
// 创建后立刻关闭连接：同一个 data.db 只留一个写者——随后由 `openProjectDatabase`
// 或 `startServer` 打开，避免测试里出现两条 WAL 连接。

import { readProjectFile, writeOutlineFile } from "@whispering233/ai-editor-db";
import type { OutlineFileTree, WorkspaceKind } from "@whispering233/ai-editor-shared";
import { closeProject, initProject, openProjectDatabase } from "../project-context.js";
import type { ProjectContext } from "../project-context.js";
import { makeTempDir } from "./temp.js";

export interface TestBook {
  /** 书籍目录（含 project.json / outline.json / data.db） */
  root: string;
}

export interface TestBookOptions {
  /** 工作区类型（缺省 novel，与 create 路由一致） */
  kind?: WorkspaceKind;
  /** 练习工作区关联的预置作家 id */
  authorId?: string;
  /** 覆盖默认的空树（写盘后即为该书的 outline.json） */
  outline?: OutlineFileTree;
}

/** 建一本书（生产创建管道 → 关连接），返回书籍目录 */
export function createTestBook(options: TestBookOptions = {}): TestBook {
  const root = makeTempDir("ai-editor-book-");
  const project = initProject(root, { kind: options.kind, author_id: options.authorId });
  closeProject(project);
  if (options.outline !== undefined) {
    writeOutlineFile(root, options.outline);
  }
  return { root };
}

/** 按唯一打开管道打开书籍（非 HTTP 用例用；HTTP 用例走 `bootTestServer`） */
export function openTestBook(book: TestBook): ProjectContext {
  const config = readProjectFile(book.root);
  if (config === null) {
    throw new Error(`openTestBook: project.json 缺失或不可读（${book.root}）`);
  }
  const { db } = openProjectDatabase(book.root);
  return { root: book.root, config, db };
}
