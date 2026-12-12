export type OutlineNodeType = "root" | "volume" | "chapter" | "scene";

export interface OutlineNodeMetadata {
  hookCount?: number;
  charCount?: number;
  deltaCount?: number;
  textLength?: number;
  documentUpdatedAt?: string;
}

export interface OutlineNodeBase {
  id: string;
  title: string;
  summary?: string;
  data?: Record<string, unknown>;
  updatedAt: string;
  deleted?: boolean;
  deletedAt?: string;
  metadata?: OutlineNodeMetadata;
}

export interface OutlineVolume extends OutlineNodeBase {
  type: "volume";
  children?: OutlineChapter[];
}

export interface OutlineChapter extends OutlineNodeBase {
  type: "chapter";
  children?: OutlineScene[];
}

export interface OutlineScene extends OutlineNodeBase {
  type: "scene";
}

export type OutlineNode = OutlineVolume | OutlineChapter | OutlineScene;

export interface OutlineTree {
  id: "root";
  type: "root";
  schemaVersion: number;
  children: (OutlineVolume | OutlineChapter)[];
}

export interface OutlineFileNodeBase {
  id: string;
  title: string;
  summary?: string;
  data?: Record<string, unknown>;
  updated_at: string;
  deleted?: boolean;
  deleted_at?: string;
}

export interface OutlineFileVolume extends OutlineFileNodeBase {
  type: "volume";
  children?: OutlineFileChapter[];
}

export interface OutlineFileChapter extends OutlineFileNodeBase {
  type: "chapter";
  children?: OutlineFileScene[];
}

export interface OutlineFileScene extends OutlineFileNodeBase {
  type: "scene";
}

export type OutlineFileNode = OutlineFileVolume | OutlineFileChapter | OutlineFileScene;

export interface OutlineFileTree {
  id: "root";
  type: "root";
  schema_version: number;
  children: (OutlineFileVolume | OutlineFileChapter)[];
}
