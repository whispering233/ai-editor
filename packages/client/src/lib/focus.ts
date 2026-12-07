// 聚焦上下文共享类型（跨页「问 AI」入口 + 页面焦点上报；入口迁中栏右下悬浮按钮）
// 任一页「问 AI」→ 注入右栏当前会话；POST /chat 请求体 context 字段。
// FocusContext 从 stores/chat.ts 提移至 lib（chat store 依赖 ui store 的 showToast——
// ui store 需读 currentFocus，提移避免 store 循环依赖）。chat.ts 重导出保持既有导入不破坏。
export interface FocusContext {
  focus_entity_type?: string;
  focus_entity_id?: string;
  focus_node_id?: string;
  /** 推演边界集合（大纲组页面悬浮「问 AI」，见 `docs/design/10-data-model.md` §15）：
   * **只发布尔**——服务端现读 `project.json` 的 `deduction_nodes` 展开，客户端不传 id 数组
   * （避免第二份可漂移的事实源；客户端过期/伪造 id 不进来，见 `docs/api/80-api-chat.md`） */
  focus_deduction?: boolean;
  /** 推演筹备（推演页零大纲空态「先和 AI 讨论开篇」）：只发布尔标记，服务端注入固定说明段；
   * **页内常驻焦点**——离开推演页 / 出现可见卷或可见章 / 关闭 focus 小条即撤销 */
  deduction_prep?: boolean;
  /** 练习样本 id（练习页「让 AI 点评」随该次发送携带；见 `docs/api/120-api-practice.md`「点评链路」）：
   * 服务端**现读**样本与目标展开注入（只给事实，范文与稿件走只读工具拉取）。
   * **不是**常驻 focus 小条的形态——它只描述「这一次发送的对象」，由调用方按次传入 */
  practice_sample_id?: string;
  /** 自由练习篇 id（自由练习页「让 AI 点评」/「让 AI 出题」随该次发送携带；
   * 见 `docs/api/120-api-practice.md`「点评 / 出题链路」）：与样本同款——服务端**现读**篇与作家名
   * 展开注入（只给事实，稿件与风格说明走只读工具拉取），客户端不传任何内容 */
  practice_free_piece_id?: string;
  /**
   * 段落批注审稿（写作页批注抽屉「审这一章」随该次发送携带；见 `docs/design/95-annotations.md` §3.2）：
   * 服务端现读该章注入事实段，并**只在这一轮**注册 `submit_annotations`。
   * 与上面几个一样：只描述「这一次发送的对象」，不是常驻 focus 小条。
   */
  annotation_review?: { chapter_id: string };
}
