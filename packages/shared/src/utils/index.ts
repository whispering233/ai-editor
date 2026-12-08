// 纯工具函数聚合出口（新增子模块在此补 `export *`；不在注释里维护文件清单——`ls` 才是事实）
export * from "./id.js";
export * from "./format.js";
export * from "./mapping.js";
export * from "./object.js"; // 对象判定（isRecord / asRecord；反向内联形态的清单见 backlog）
export * from "./compare.js"; // 码元序比较（平台无关；词典 / 排序 / 稳定分页共用）
export * from "./entity-dictionary.js"; // 实体词典构建与最长优先匹配（分析 / 提及 / 补全 / 内联高亮共用）
export * from "./backup.js";
export * from "./ability-panel.js"; // 能力面板（人物）结构纯函数
export * from "./relation-type.js"; // 关系类型自定义值语法校验（单一来源，卡片 8.2）+ 端点适用性谓词
export * from "./relation-metadata.js"; // 关系 metadata 归一（单一实现）
export * from "./block-document.js"; // 块文档浅校验 + 纯文本→段落块 + 轻量 md 投影（卡片 12.3）
export * from "./source-url.js"; // 资料来源归一（唯一实现；判重 / 筛选 / 提案三处共用）
export * from "./deduction.js"; // 推演边界标记纯函数（唯一编号口径 + 标记派生）
export * from "./outline-numbering.js"; // 大纲展示编号派生（卷号 + 章号；消费 orderVisibleChapters）
export * from "./outline-visibility.js"; // 软删节点整棵子树过滤（唯一实现；server 查询 / tools 查询共用）
export * from "./file-name.js"; // 文件名 sanitize + Content-Disposition（唯一实现；正文导入导出 + 小说文档导出 + 下载头）
export * from "./novel-export.js";
export * from "./novel-range.js"; // 章区间范围（四条正文出口共用的唯一解析点） // 小说文档导出（zip 条目 / 章正文组装 / 下载文件名）
export * from "./xml.js"; // XML 文本安全 / W3C 时间戳（EPUB / DOCX 共用）
export * from "./epub-export.js"; // EPUB 3 条目组装（纯文本条目；zip 由 server 完成）
export * from "./docx-export.js"; // DOCX 条目组装（纯文本条目；zip 由 server 完成）
export * from "./jsonc.js"; // jsonc 宽松 JSON（去注释 / 尾逗号 + 解析 + 丢失处数；pi models.json 同口径）
export * from "./release-notes.js"; // 版本更新说明抽取（「关于」构建期切片，唯一实现）
export * from "./inline-suggestion.js"; // 行内补全的输出规则（不跨段 + 字面上限；服务端止损与客户端显示共用）
