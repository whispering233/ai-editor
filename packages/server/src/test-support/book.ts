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
  root: string;
}

export interface TestBookOptions {
  kind?: WorkspaceKind;
  authorId?: string;
  outline?: OutlineFileTree;
}

export function createTestBook(options: TestBookOptions = {}): TestBook {
  const root = makeTempDir("ai-editor-book-");
  const project = initProject(root, { kind: options.kind, author_id: options.authorId });
  closeProject(project);
  if (options.outline !== undefined) {
    writeOutlineFile(root, options.outline);
  }
  return { root };
}

export function openTestBook(book: TestBook): ProjectContext {
  const config = readProjectFile(book.root);
  if (config === null) {
    throw new Error(`openTestBook: project.json 缺失或不可读（${book.root}）`);
  }
  const { db } = openProjectDatabase(book.root);
  return { root: book.root, config, db };
}

export interface TestProjectSeed {
  config: ProjectFileConfig;
  outline?: OutlineFileTree;
}

export function writeTestProject(dir: string, seed: TestProjectSeed): string {
  mkdirSync(dir, { recursive: true });
  writeProjectFile(dir, seed.config);
  writeOutlineFile(dir, seed.outline ?? { id: "root", type: "root", schema_version: SCHEMA_VERSION, children: [] });
  const db = openDatabase(join(dir, DATA_DB_FILE_NAME));
  setUserVersion(db, SCHEMA_VERSION);
  closeDatabase(db);
  return dir;
}

export function openBareProject(dir: string): ProjectContext {
  const config = readProjectFile(dir);
  if (config === null) {
    throw new Error(`openBareProject: project.json 缺失或不可读（${dir}）`);
  }
  return { root: dir, config, db: openDatabase(join(dir, DATA_DB_FILE_NAME)) };
}
