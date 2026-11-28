// 基础 zod schema（**叶子模块**：只依赖 constants，不 import 本目录其他 schema 文件）——
// `api.ts` 与 `deduction.ts` 共用这两个 schema（实体类型 / 节点剧情线标签）。
//
// 为什么单独成文件：`api.ts` 的 `chatSendReqSchema` 要引用 `deduction.ts` 的 `deductionContextSchema`，
// 而 `deduction.ts` 又要用这里的两个 schema——放在 `api.ts` 里会形成
// `api.ts → deduction.ts → api.ts` 的**循环初始化**：zod 常量在模块求值期就被读取（`z.object` 的字面量参数），
// 循环时拿到的是尚未初始化的 TDZ 绑定（运行期 ReferenceError，typecheck 不报）。
//
// 消费方式：`api.ts` 原样转出两者（`/schemas` 子路径的既有导入面不变）；下游不要再手抄一份。

import { z } from "zod";
import { ENTITY_TYPES } from "../constants/entity.js";

/** 实体类型（entities 表 CHECK 约束；与 ENTITY_TYPES 常量对齐） */
export const entityTypeSchema = z.enum(ENTITY_TYPES);

/**
 * 节点剧情线标签（章 / 场景共用）：≤5 个、单值 trim 后 1–24 字（docs/design/10-data-model.md §8）。
 * 剧情推演的候选章同用这一份（`deduction.ts`），**不新增第二套标签校验**。
 */
export const nodeTagsSchema = z.array(z.string().trim().min(1).max(24)).max(5);