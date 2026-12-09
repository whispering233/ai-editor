// 测试装配基座：书籍 fixture（三文件 + 空库）
//
// 两条建书路径，分工按「配置由谁决定」：
// - `createTestBook` 走生产管道（`initProject` 是 create 路由的创建语义：建目录 → 写 project.json →
//   写最小 outline.json → 建 data.db → 写 SCHEMA_VERSION；打开一律走 `openProjectDatabase`，
//   含迁移与未来版本判定）。
// - `writeTestProject` 用于**配置由用例指定**的场景（备份频率、特定大纲形状、云端根）：`initProject`
//   会自己生成 id / name，造不出这些形状，所以它直写三文件 + `openDatabase` + `setUserVersion`。
//   例外仅限这一条：它给的正是与 `SCHEMA_VERSION` 同版本的新库，不承载迁移 / 坏库语义
//   （那些用例必须走 `openProjectDatabase` 或 db 包自身的迁移测试）。
//
// 创建后立刻关闭连接：同一个 data.db 只留一个写者——随后由 `openProjectDatabase`
// 或 `startServer` 打开，避免测试里出现两条 WAL 连接。

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  DATA_DB_FILE_NAME,
  SCHEMA_VERSION,
  closeDatabase,
  openDatabase,
  readProjectFile,
  setUserVersion,
  writeOutlineFile,
  writeProjectFile,
} from "@whispering233/ai-editor-db";
import type { OutlineFileTree, ProjectFileConfig, WorkspaceKind } from "@whispering233/ai-editor-shared";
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

export interface TestProjectSeed {
  /** project.json 内容（id / name / backup_frequency_minutes 等场景值由调用点给） */
  config: ProjectFileConfig;
  /** outline.json 内容（缺省 = 与 `SCHEMA_VERSION` 同版本的空树） */
  outline?: OutlineFileTree;
}

/** 按给定场景值建项目目录（三文件 + 建库写 `SCHEMA_VERSION`），返回目录（连接已关闭） */
export function writeTestProject(dir: string, seed: TestProjectSeed): string {
  mkdirSync(dir, { recursive: true });
  writeProjectFile(dir, seed.config);
  writeOutlineFile(dir, seed.outline ?? { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] });
  const db = openDatabase(join(dir, DATA_DB_FILE_NAME));
  setUserVersion(db, SCHEMA_VERSION);
  closeDatabase(db);
  return dir;
}

/**
 * 把已落盘的三文件打开为一个 `ProjectContext`：不经当前项目单例、不启动自动备份调度
 * （云端 / 备份用例直接调服务层函数，挂上单例会带来它们不要的副作用）。db 由调用点关。
 */
export function openBareProject(dir: string): ProjectContext {
  const config = readProjectFile(dir);
  if (config === null) {
    throw new Error(`openBareProject: project.json 缺失或不可读（${dir}）`);
  }
  return { root: dir, config, db: openDatabase(join(dir, DATA_DB_FILE_NAME)) };
}
