# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T06 client 组件注释去重（95 块，已审计）

- **目标**：`packages/client/src/components/**` 的 ≥5 行生产注释块按「红线 > ② > ③ > ① > ④」重写；该目录扣空行净减 **≥450 行**（审计预测 591–619）
- **改动范围**：下表块所在的 `packages/client/src/components/**` + `docs/ui/DESIGN.md`（主要落点）/ `docs/api/*` / `docs/design/*` 的 `> 实现：…` 增补；**不改 `*.test.ts(x)`、不改代码逻辑、不删 `expect`**
- **依赖**：无
- **验收**：
  1. `pnpm -r build && pnpm typecheck && pnpm lint` 全 0；`pnpm --filter @whispering233/ai-editor-client test` 全绿（含 `comment-ledger` 19 条）
  2. `git diff --numstat` 扣空行：`components/**` 净减 ≥450；逐块落位（块内 ≤2 / 文件头 ≤5 且带 1 行指针）
  3. ② 搬运与删除同 commit；新增指针先验后删、不带行号
  4. 红线零丢失：被删行含「不得 / 必须 / 唯一 / 单源 / 禁止」逐条对照
  5. 只动注释：剥掉注释后代码与 `HEAD~1` 逐字相同；**特别当心块注释结尾 `*/` 不能丢**（上一批实测曾因此吞掉整段代码）
- **回滚**：`git revert <sha>`
- **参考**：`docs/research/21-code-metrics.md` §9.1 / §9.2 / §9.3
- **注意**：审计标出的**过期事实**（如 `NavRail.tsx` 头写「小说 = 八项」而 docs 已十五项）不要原样搬进 docs，按现状改写或删；残留卡号（如 `K8 页头`）按 §9.3 删。

| 文件:行号 | 块行数 | 类（审计参考） |
| :--- | ---: | :--- |
| components/about-dialog.tsx:1-9 | 9 | — |
| components/analysis/analysis-config-panel.tsx:1-5 | 5 | — |
| components/analysis/word-cloud.tsx:1-11 | 11 | `docs/design/80-text-ana |
| components/analysis/word-frequency-table.tsx:1-5 | 5 | `docs/api/150-api-analys |
| components/AntdProvider.tsx:1-5 | 5 | — |
| components/AntdProvider.tsx:101-105 | 5 | — |
| components/AntdProvider.tsx:71-75 | 5 | — |
| components/AntdProvider.tsx:83-87 | 5 | — |
| components/AppShell.tsx:1-5 | 5 | — |
| components/blocknote/annotation-marks.ts:1-11 | 11 | ①6 ②1 ③2† ④0 |
| components/blocknote/document-editor.tsx:1-21 | 21 | ①7 ②0 ③3 ④2 |
| components/blocknote/entity-marks.ts:1-5 | 5 | ①5 ②0 ③0 ④0 |
| components/blocknote/find-bar.tsx:1-5 | 5 | ①4 ②0 ③1 ④0 |
| components/blocknote/inline-suggestion.ts:1-5 | 5 | ①4 ②0 ③1 ④0 |
| components/blocknote/writing-settings.tsx:1-9 | 9 | ①5 ②0 ③2 ④0 |
| components/brand/app-mark.tsx:1-9 | 9 | `docs/ui/DESIGN.md:666`（ |
| components/character/character-detail.tsx:1-5 | 5 | — |
| components/character/character-detail.tsx:258-265 | 8 | — |
| components/character/character-detail.tsx:355-365 | 11 | `docs/ui/DESIGN.md:798-8 |
| components/character/character-rail.tsx:1-5 | 5 | — |
| components/character/character-relations.tsx:1-5 | 5 | — |
| components/character/panel-tree.tsx:1-8 | 8 | — |
| components/chat/ChatPanel.tsx:1-5 | 5 | ①4 ②0 ③0 ④1 |
| components/chat/ChatPanel.tsx:135-143 | 9 | ①5 ②1 ③1 ④1 |
| components/chat/ChatPanel.tsx:312-317 | 6 | ①3 ②0 ③1 ④1 |
| components/chat/ChatPanel.tsx:695-703 | 9 | ①7 ②0 ③1 ④0 |
| components/chat/ChatPanel.tsx:956-964 | 9 | ①4 ②0 ③2 ④1 |
| components/chat/session-status-bar.tsx:1-5 | 5 | ①5 ②0 ③0 ④0 |
| components/chat/source-cards.tsx:79-83 | 5 | ①2 ②0 ③2 ④1 |
| components/debug/context-report-view.tsx:1-10 | 10 | — |
| components/debug/prompt-override-card.tsx:1-17 | 17 | — |
| components/debug/prompt-override-card.tsx:355-360 | 6 | — |
| components/deduction/deduction-breadcrumb.tsx:1-10 | 10 | ①6 ②0 ③1 ④0 |
| components/deduction/deduction-columns.tsx:1-11 | 11 | ①6 ②0 ③0 ④0 |
| components/deduction/deduction-draft-detail.tsx:1-23 | 23 | ①6 ②0 ③2† ④1 |
| components/deduction/deduction-draft-detail.tsx:596-600 | 5 | ①4 ②0 ③0 ④0 |
| components/deduction/deduction-params-dialog.tsx:1-6 | 6 | ①4 ②1 ③2 ④0 |
| components/delta/compute-preview.tsx:1-5 | 5 | `docs/api/50-api-delta.m |
| components/delta/delta-create-form.tsx:1-5 | 5 | `docs/api/50-api-delta.m |
| components/entity/create-relation-dialog.tsx:1-14 | 14 | `docs/ui/DESIGN.md:644`（ |
| components/entity/relations-view.tsx:1-5 | 5 | `docs/ui/DESIGN.md:581`（ |
| components/entity/row-context-menu.tsx:1-14 | 14 | `docs/ui/DESIGN.md:673/6 |
| components/entity/setting-rail.tsx:72-78 | 7 | — |
| components/feedback/FeedbackHost.tsx:1-11 | 11 | — |
| components/main-panel/MainToolbar.tsx:1-6 | 6 | — |
| components/manuscript/chapter-editor.tsx:389-395 | 7 | `docs/api/110-api-manusc |
| components/manuscript/chapter-editor.tsx:496-500 | 5 | `docs/ui/DESIGN.md` `inl |
| components/manuscript/chapter-editor.tsx:823-829 | 7 | `docs/ui/DESIGN.md:478`（ |
| components/manuscript/chapter-history-drawer.tsx:1-13 | 13 | — |
| components/manuscript/entity-hover-card.tsx:1-5 | 5 | `docs/design/96-entity-h |
| components/nav/NavRail.tsx:1-22 | 22 | `docs/ui/DESIGN.md:648-6 |
| components/outline-canvas/CanvasSearchControl.tsx:1-5 | 5 | `docs/ui/DESIGN.md:634`（ |
| components/outline-canvas/ChapterCard.tsx:1-5 | 5 | — |
| components/outline/dialogs.tsx:1-6 | 6 | `docs/ui/DESIGN.md:571/1 |
| components/outline/outline-search-row.tsx:1-5 | 5 | — |
| components/overview/guarded-exit.ts:1-5 | 5 | — |
| components/overview/recent-sessions-card.tsx:1-5 | 5 | — |
| components/overview/story-card.tsx:1-8 | 8 | — |
| components/practice/create-piece-dialog.tsx:1-15 | 15 | — |
| components/practice/create-sample-dialog.tsx:1-18 | 18 | `docs/ui/DESIGN.md:1035` |
| components/reading/reading-toc.tsx:1-5 | 5 | — |
| components/settings/auto-backup-panel.tsx:177-186 | 10 | ①1 ②1 ③4 ④0 |
| components/settings/cloud-backup-panel.tsx:1-11 | 11 | ①5 ②1 ③1 ④0 |
| components/settings/cloud-conflict-dialog.tsx:1-11 | 11 | ①6 ②0 ③1 ④0 |
| components/settings/cloud-pull-confirm.tsx:1-5 | 5 | ①5 ②0 ③0 ④0 |
| components/settings/cloud-stale-backup-dialog.tsx:1-5 | 5 | ①5 ②0 ③0 ④0 |
| components/settings/config-file-editor.tsx:1-8 | 8 | ①5 ②0 ③1 ④0 |
| components/settings/library-location-panel.tsx:1-5 | 5 | ①4 ②0 ③0 ④1 |
| components/settings/llm-section.tsx:1-8 | 8 | ①6 ②1 ③1 ④0 |
| components/settings/models-providers-panel.tsx:1-5 | 5 | ①5 ②0 ③0 ④0 |
| components/settings/pi-config-section.tsx:1-5 | 5 | ①2 ②0 ③2 ④1 |
| components/settings/project-rules-section.tsx:1-5 | 5 | ①3 ②0 ③2 ④0 |
| components/settings/runtime-params-panel.tsx:1-5 | 5 | ①5 ②0 ③0 ④0 |
| components/settings/shortcuts-section.tsx:1-5 | 5 | ①5 ②0 ③0 ④0 |
| components/shelf/book-delete-dialog.tsx:1-5 | 5 | — |
| components/shelf/cloud-remote-books-dialog.tsx:1-6 | 6 | — |
| components/shelf/export-book-dialog.tsx:1-6 | 6 | — |
| components/stats/goal-grid.tsx:1-8 | 8 | — |
| components/stats/stats-hud.tsx:1-6 | 6 | `docs/ui/DESIGN.md:1077` |
| components/timeline/Timeline.tsx:1-17 | 17 | `docs/api/30-api-entity. |
| components/timeline/TimelineGroup.tsx:1-17 | 17 | `docs/ui/DESIGN.md:673`（ |
| components/ui/context-menu.tsx:1-5 | 5 | ①1 ②0 ③2 ④1 |
| components/ui/dialog.tsx:1-16 | 16 | ①6 ②0 ③1 ④1 |
| components/ui/error-banner.tsx:1-17 | 17 | ①5 ②0 ③0 ④1 |
| components/ui/field.tsx:1-17 | 17 | ①6 ②0 ③1 ④0 |
| components/ui/page-header.tsx:1-12 | 12 | ①5 ②1 ③0 ④1 |
| components/ui/page-title.tsx:1-5 | 5 | ①4 ②0 ③1 ④0 |
| components/ui/panel-header.tsx:1-5 | 5 | ①5 ②0 ③0 ④0 |
| components/ui/panel-toggle-icon.tsx:1-9 | 9 | ①6 ②0 ③0 ④0 |
| components/ui/ref-chip.tsx:1-16 | 16 | ①6 ②0 ③1 ④1 |
| components/ui/save-error.tsx:1-8 | 8 | ①4 ②0 ③0 ④0 |
| components/ui/save-status.tsx:1-5 | 5 | ①5 ②0 ③0 ④0 |
| components/ui/tag-chip.tsx:1-17 | 17 | ①6 ②0 ③2 ④1 |
| components/ui/text-block.tsx:1-13 | 13 | ①4 ②0 ③2 ④1 |
| components/ui/text-diff.tsx:1-10 | 10 | ①4 ②0 ③0 ④1 |
审计口径：components 全量 101 块 / 839 行，本表列已审计的 95 块 / 809 行；余额（`shelf/unreadable-banner`、`stats/goal-card`、`timeline/TimelineEvent`、`writing/chapter-rail` 等 5 行短块）按同一判据现场判读，一并处理。

### T07 client lib/hooks/stores/pages 注释去重（120 块，已审计）

- **目标**：`packages/client/src/{lib,hooks,stores,pages}/**` 的 ≥5 行生产注释块按同一判据重写；扣空行净减 **≥600 行**（审计预测 740–860）
- **改动范围**：下表块所在文件 + `docs/ui/DESIGN.md` / `docs/api/*` / `docs/design/*` 的 `> 实现：…` 增补；不改 `*.test.ts(x)`、不改代码逻辑
- **依赖**：T06（同一批 `docs/ui/DESIGN.md` 落点，串行避免冲突）
- **验收**：同 T06 的 1–5（包名 `client`，净减门槛按 `{lib,hooks,stores,pages}/**` 计 600）
- **回滚**：`git revert <sha>`
- **参考**：`docs/research/21-code-metrics.md` §9.1–§9.3
- **注意**：`lib/**` 全量 124 块 / 943 行，本表列已审计的 60 块 / 580 行；余额 64 块 / 363 行（多为 5–7 行短块）按同一判据现场判读。

| 文件:行号 | 块行数 | 类（审计参考） |
| :--- | ---: | :--- |
| hooks/use-about-request.ts:1-8 | 8 | ①† |
| hooks/use-analysis-config.ts:1-9 | 9 | ①† |
| hooks/use-annotations.ts:1-9 | 9 | ①† |
| hooks/use-deduction-rail.ts:1-12 | 12 | ①† |
| hooks/use-elapsed-seconds.ts:1-5 | 5 | ① |
| hooks/use-leave-guard.ts:1-7 | 7 | ① |
| hooks/use-outline-rail.ts:1-9 | 9 | ①† |
| hooks/use-panels.ts:1-11 | 11 | ①† |
| hooks/use-panels.ts:49-59 | 11 | ① |
| hooks/use-panels.ts:76-82 | 7 | ③ |
| hooks/use-persisted-rail.ts:1-18 | 18 | ② |
| hooks/use-route.ts:1-5 | 5 | ④ |
| hooks/use-route.ts:51-55 | 5 | ④ |
| hooks/use-setting-rail.ts:1-8 | 8 | ①† |
| hooks/use-sse.ts:179-183 | 5 | ③ |
| hooks/use-theme-mode.ts:1-5 | 5 | ③ |
| hooks/use-unsaved-guard.ts:1-12 | 12 | ①† |
| hooks/use-unsaved-guard.ts:17-24 | 8 | ①† |
| hooks/use-writing-prefs.ts:1-11 | 11 | ①† |
| hooks/use-writing-rail.ts:1-7 | 7 | ①† |
| hooks/use-writing-rail.ts:37-43 | 7 | ①† |
| hooks/use-writing-rail.ts:70-74 | 5 | ③ |
| lib/analysis-config.ts:1-10 | 10 | ① |
| lib/annotation-anchor.ts:1-12 | 12 | ① |
| lib/annotation-review.ts:55-63 | 9 | ③† |
| lib/api.ts:1034-1040 | 7 | ① |
| lib/api.ts:1074-1084 | 11 | ① |
| lib/api.ts:1228-1234 | 7 | ① |
| lib/api.ts:1446-1452 | 7 | ① |
| lib/back-guard.ts:1-11 | 11 | ① |
| lib/backup.ts:5-11 | 7 | ④ |
| lib/character-create.ts:181-187 | 7 | ④ |
| lib/character-create.ts:60-66 | 7 | ③ |
| lib/character-detail.ts:135-141 | 7 | ③ |
| lib/character-relations.ts:179-186 | 8 | ① |
| lib/character-workbench.ts:26-33 | 8 | ③ |
| lib/click.ts:1-9 | 9 | ① |
| lib/cloud-books.ts:43-49 | 7 | ① |
| lib/cloud-config.ts:18-26 | 9 | ① |
| lib/deduction-draft.ts:1-12 | 12 | ① |
| lib/deduction-params.ts:1-15 | 15 | ① |
| lib/deduction-path.ts:1-14 | 14 | ① |
| lib/deduction-promote.ts:1-10 | 10 | ① |
| lib/delta-create.ts:1-7 | 7 | **②** |
| lib/delta-create.ts:111-117 | 7 | ① |
| lib/delta-create.ts:152-159 | 8 | ① |
| lib/delta-create.ts:24-30 | 7 | **②** |
| lib/document-title.ts:1-9 | 9 | ① |
| lib/error-messages.ts:63-70 | 8 | ① |
| lib/find-replace.ts:1-9 | 9 | ① |
| lib/hook-panel.ts:138-145 | 8 | ③ |
| lib/hook-panel.ts:255-266 | 12 | **②** |
| lib/hook-panel.ts:66-73 | 8 | ① |
| lib/inflight.ts:1-13 | 13 | ① |
| lib/inline-suggestion.ts:105-114 | 10 | ① |
| lib/models-config.ts:1-12 | 12 | ① |
| lib/outline-detail.ts:141-150 | 10 | ③ |
| lib/outline-hooks.ts:32-40 | 9 | ③ |
| lib/outline-search.ts:1-10 | 10 | ① |
| lib/outline-tree.ts:254-263 | 10 | ① |
| lib/outline-tree.ts:384-393 | 10 | ① |
| lib/panel-tree.ts:1-11 | 11 | ① |
| lib/panel-tree.ts:122-130 | 9 | ③ |
| lib/panel-tree.ts:194-204 | 11 | ① |
| lib/panel-tree.ts:221-228 | 8 | ③ |
| lib/reference.ts:66-75 | 10 | ① |
| lib/release-notes.ts:12-20 | 9 | ③ |
| lib/runtime-params.ts:1-12 | 12 | ① |
| lib/save-shortcut.ts:1-14 | 14 | ① |
| lib/session-status.ts:99-107 | 9 | ① |
| lib/setting-tree.ts:1-10 | 10 | ① |
| lib/shortcuts.ts:1-8 | 8 | ① |
| lib/styles.ts:1-10 | 10 | ③† |
| lib/text-diff.ts:1-11 | 11 | ① |
| lib/timeline.ts:260-270 | 11 | ③ |
| lib/timeline.ts:45-54 | 10 | ③ |
| lib/timeline.ts:79-88 | 10 | ③ |
| lib/tool-call-summary.ts:1-9 | 9 | ① |
| lib/tool-call-summary.ts:209-216 | 8 | **②** |
| lib/tool-call-summary.ts:248-256 | 9 | ④ |
| lib/workspace-route-guard.ts:1-21 | 21 | ① |
| lib/workspace.ts:42-50 | 9 | ① |
| pages/AuthorIntro.tsx:1-12 | 12 | ① |
| pages/CharacterWorkbench.tsx:1-5 | 5 | ① |
| pages/Dashboard.tsx:1-13 | 13 | ① |
| pages/Debug.tsx:1-5 | 5 | ① |
| pages/Deduction.tsx:1-6 | 6 | ①† |
| pages/Diagnostics.tsx:1-8 | 8 | ① |
| pages/EntityDetail.tsx:1-5 | 5 | ① |
| pages/EntityList.tsx:1-5 | 5 | ① |
| pages/Free.tsx:1-17 | 17 | ① |
| pages/HookPanel.tsx:1-14 | 14 | ② |
| pages/Outline.tsx:1-5 | 5 | ①† |
| pages/OutlineCanvas.tsx:1-6 | 6 | ①† |
| pages/OutlineCanvas.tsx:101-105 | 5 | ③ |
| pages/OutlineDetail.tsx:1-5 | 5 | ① |
| pages/Practice.tsx:1-15 | 15 | ① |
| pages/PracticeDetail.tsx:1-22 | 22 | ①† |
| pages/Reading.tsx:1-5 | 5 | ①† |
| pages/ReferenceDetail.tsx:1-13 | 13 | ① |
| pages/ReferenceList.tsx:1-10 | 10 | ① |
| pages/Settings.tsx:1-5 | 5 | ① |
| pages/SettingWorkbench.tsx:1-5 | 5 | ①† |
| pages/StyleNotes.tsx:1-18 | 18 | ① |
| pages/TextAnalysis.tsx:1-10 | 10 | ①† |
| pages/TimelineDetail.tsx:1-24 | 24 | ① |
| pages/Trash.tsx:1-13 | 13 | ① |
| pages/Works.tsx:1-11 | 11 | ① |
| pages/Writing.tsx:1-5 | 5 | ①† |
| pages/WritingStats.tsx:1-10 | 10 | ①† |
| stores/chat.ts:1-5 | 5 | ①† |
| stores/chat.ts:146-153 | 8 | ③ |
| stores/chat.ts:322-330 | 9 | ③ |
| stores/chat.ts:354-360 | 7 | ③ |
| stores/chat.ts:40-48 | 9 | ①† |
| stores/chat.ts:471-478 | 8 | ④ |
| stores/chat.ts:492-500 | 9 | ③ |
| stores/chat.ts:550-556 | 7 | ① |
| stores/cloud.ts:1-12 | 12 | ① |
| stores/ui.ts:79-89 | 11 | ② |
