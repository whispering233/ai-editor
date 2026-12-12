import type { WorkspaceKind } from "../constants/workspace.js";

export type ProjectLanguage = "zh" | "en";

export interface ProjectConfig {
  id: string;
  name: string;
  language: ProjectLanguage;
  kind: WorkspaceKind;
  authorId: string | null;
  schemaVersion: number;
  currentPosition: string | null;
  deductionNodes: string[];
  backupFrequencyMinutes: number | null;
  premise: string;
  storyConcept: string;
  logline: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectFileConfig {
  id: string;
  name: string;
  language: ProjectLanguage;
  kind?: WorkspaceKind;
  author_id?: string;
  schema_version: number;
  current_position: string | null;
  premise?: string;
  story_concept?: string;
  logline?: string;
  deduction_nodes?: string[];
  backup_frequency_minutes?: number | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectAgents {
  content: string;
  exists: boolean;
  updatedAt: string | null;
}
