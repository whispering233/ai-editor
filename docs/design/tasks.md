# 开发任务清单（Task Cards）

只放当前 / 进行中的任务卡；完成即删除（用户可见变更见 `CHANGELOG.md`，「不做 / 否决」进 `00-master-design.md`「不做的能力」与 `DESIGN.md` §Rejected，协作纪律见 `AGENTS.md`「协作流程」）。

## 当前

### T07 client lib/hooks/stores/pages 注释去重（120 块，已审计）

- **目标**：`packages/client/src/{lib,hooks,stores,pages}/**` 的 ≥5 行生产注释块按同一判据重写；扣空行净减 **≥600 行**（审计预测 740–860）
- **改动范围**：下表块所在文件 + `docs/ui/DESIGN.md` / `docs/api/*` / `docs/design/*` 的 `> 实现：…` 增补；不改 `*.test.ts(x)`、不改代码逻辑
- **依赖**：无（T06 已合入，`docs/ui/DESIGN.md` 落点由本卡独写）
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
