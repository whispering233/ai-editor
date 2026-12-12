import { defaultProposalStore } from "@whispering233/ai-editor-agent";
import { afterEach, beforeEach } from "vitest";
import { resetModelRuntime } from "../model-runtime.js";
import { closeProject, getCurrentProject, setCurrentProject } from "../project-context.js";
import type { ProjectContext } from "../project-context.js";
import { openTestBook } from "./book.js";
import type { TestBook } from "./book.js";

export interface ProjectCycle {
  open(book: TestBook): ProjectContext;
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
