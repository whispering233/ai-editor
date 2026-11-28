// 备份条目的唯一形状（本地 `.backups/` 列表与云端书目录共用；纯类型，无运行时代码）
//
// 字段来源恒定：`fileName` 之外的六项都由**文件名解析**得到（`utils/backup.ts` 的
// `parseBackupFileName`），只有 `size` 由调用点决定（本地 statSync / 云端目录条目 / 内存字节
// 长度）。因此投影单源 = `utils/backup.ts` 的 `toBackupEntry`，本文件的接口只描述形状。

import type { BackupKind, BackupStats } from "../constants/backup.js";

/** 一份备份的投影（GET /project/backups 列表项、POST /project/backup 响应、云端列表/推送响应） */
export interface BackupEntry {
  /** 文件名（毫秒精度，含类型/设备段；小说另有统计段；restore / 拉取都用它作引用） */
  fileName: string;
  /** 字节数（来源由调用点决定，见文件头） */
  size: number;
  /** ISO 8601（由文件名时间戳解析，本地时区；无状态语义） */
  createdAt: string;
  /** 备份类型（由文件名类型段解析：auto = 自动/覆盖前快照；manual = 手动） */
  kind: BackupKind;
  /** 用户标签（由文件名解析——自动备份/覆盖前快照无此字段；带标签的份云端永不清理） */
  name?: string;
  /** 来源设备（必填：两种形态恒有此段） */
  device: string;
  /** 备份内容的未软删规模快照（仅小说工作区；练习区无此字段） */
  stats?: BackupStats;
}
