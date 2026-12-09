# 开发遗留项（Backlog）

**性质**：只放**未排期但仍可能做**的条目，一条一行；做完即删（用户可见变更进 `CHANGELOG.md`）。已否决的能力与口径**不在本文件**：UI 与前端依赖见 `../ui/DESIGN.md` §Rejected，非 UI 见 `00-master-design.md`「不做的能力」；延期项的完整口径见各自设计文档。
**判据**：能说清「触发后会发生什么坏事」（数据丢失 / 契约违反 / 用户可感知）。纯整洁、无风险、未复现的项不登记——看到就顺手改。
**条目**：`- **现象一句话** — 触发：… · 落点：…`。标题唯一、可被其他文档引用；不写登记日期、批次代号、优先级标记。修法不在此处：口径在设计文档，实现建议在决定动手时再设计。
**分区**：按「你会去哪里改它」分节；小节不是对外契约，跨文档引用只认条目标题。归属判据 = 落点所在的包 / 面，跨面时取用户可见面。

## 目录

`1 契约与数据` · `2 聊天与 Agent` · `3 写作面` · `4 结构与导航` · `5 设定与素材` · `6 AI 衍生面` · `7 平台` · `8 工程与验证`

## 1 契约与数据

- **切书瞬间的卸载 flush 可能落到新书上（静默丢字）** — 触发：输入后立刻回书架并打开另一本书 · 落点：`pages/Writing.tsx` 的卸载 flush / `routes/project.ts` 的 open
- **executor 未复检不可变字段白名单** — 触发：新增任何非提案层的 Delta 写入入口 · 落点：`tools` 的 `executeAddDelta`（`role` / `description`）
- **自定义关系类型没有改名 / 合并入口** — 触发：打错字或近义类型必须统一 · 落点：`relation_records.relation_type`（下拉从存量派生，无中心记录）
- **书名校验两份实现** — 触发：改书名规则或文案 · 落点：`client/src/lib/book-name.ts` 与 `server/src/workspace.ts`
- **WebDAV URL 校验的错路分支回显用户输入** — 触发：提交 `ftp://u:pw@host` 这类串 · 落点：`routes/cloud.ts` 的 `normalizeWebdavUrl`
- **`PROJECT_ALREADY_EXISTS` 不在 shared 错误码联合里** — 触发：批量整理错误码 · 落点：`shared/src/types/api.ts` 的 `ERROR_CODES`
- **`POST /project/backup` 的 400 形状与其余端点不一致** — 触发：统一错误文案或改该端点入参 · 落点：`routes/project.ts` 的 `parseBackupBody`
- **错误码没有机器可读的 HTTP 状态映射** — 触发：批量整理错误码 · 落点：`shared/src/types/api.ts`（状态码写在注释里）
- **大纲 summary 的服务端 zod 没有上限** — 触发：外部调用方提交超长 summary · 落点：`shared/src/constants/outline.ts` 与请求 schema
- **书级提示词没有跨书复用入口** — 触发：多本书想用同一份自定义 · 落点：`PUT /project/prompts` 的编辑草稿

## 2 聊天与 Agent

- **已完结轮的工具行在再发一轮后回落成进行中** — 触发：用户盯着上一轮工具行看下一轮生成 · 落点：`stores/chat.ts` 的 `streamTools`
- **`agent_end` 之后的同流重试帧被整段丢弃** — 触发：模型报错重试后回答不上屏 · 落点：`stores/chat.ts` 的 `onEvent` 流身份守卫
- **历史端点依赖进程级 `ModelRuntime`，模型侧损坏则聊天记录打不开** — 触发：凭据或模型目录损坏 · 落点：`routes/chat.ts` 的会话消息端点
- **状态栏缺实时速度 / 首字延迟 / 平均值** — 触发：用户要求生成中就能看到快不快 · 落点：`agent` 的 meter（`message_start` 到首个增量）
- **会话列表没有每会话成本列** — 触发：提出成本审计需求 · 落点：`GET /chat/sessions`（要扫全部会话文件）
- **停止生成按钮没有可访问名** — 触发：读屏用户 · 落点：`@ant-design/x` 的 `Sender` loading 态
- **`web_search` 的 `count` 只是期望条数** — 触发：上游不遵守 count 导致结果全进上下文 · 落点：`tools` 的 `runWebSearch`
- **检索工具的条数上限叠加时会撑破结果上限** — 触发：上限条数 + 极长摘要同时出现 · 落点：`tools` 的结果信封（硬切会破 JSON）
- **提示词覆盖无法察觉内置文本已更新** — 触发：内置常量改进而覆盖文本原地不动 · 落点：`prompts-config.ts` 与 `GET /project/prompts`
- **来源卡片缺打开已有与批量存库** — 触发：一次检索要存三条以上，或存重了才发现 · 落点：`ChatPanel` 的来源卡

## 3 写作面

- **整本导出的 md 丢失内联样式** — 触发：用户抱怨导出正文丢了加粗 / 斜体 · 落点：`shared` 的 `blocksToPlainMd`（只看 `text` / `link`）
- **TXT 网文排版按段首标记启发式判定** — 触发：正文里以 `- ` / `> ` 开头的普通段落被误缩进 · 落点：`shared` 的 TXT 组装
- **TXT 导出没有 GB18030 / BOM 选项** — 触发：旧平台或阅读器要求 · 落点：导出端点（需引入转码依赖）
- **整本导出的「树 → 卷/章」遍历有三份实现** — 触发：再加一种整本导出，或改「空卷 / 直挂 root 章」口径 · 落点：`routes/project.ts` 与 `shared/utils/epub-export.ts`
- **正文没有只读模式** — 触发：需要纯净阅读 / 打印 · 落点：`document-editor.tsx` 的 `editable`
- **写作面缺行宽档位与选中字数** — 触发：行太宽难扫行，或想知道这段多少字 · 落点：`.bn-editor` 与 `onSelectionChange`
- **纸张纹理不与文本行对齐** — 触发：用户按稿纸预期写字并抱怨错位 · 落点：`--writing-*` 偏好（需锁行高与段距）
- **写作工具条没有 a11y 名字** — 触发：屏幕阅读器需要识别该区域 · 落点：BlockNote `FormattingToolbar.Root`（不收额外属性）
- **崩溃 / 断电 / 强杀仍会丢最后一段输入** — 触发：出现「断电丢一段字」的真实反馈 · 落点：编辑器的自动保存窗口
- **桌面版导出不能直写目录** — 触发：用户要求把目录树落进自己的稿子文件夹 · 落点：`preload` 的目录选择 + 新导出端点
- **md 导入的有损提示会误报** — 触发：外部编辑器写的合法 md 被判有损 · 落点：`blocksToMarkdownLossy` 的比对口径
- **导入路径缺二次确认 / 类型校验 / 体积上限** — 触发：误导入或大文件卡顿 · 落点：导入端点的浅校验
- **参考资料正文没有分页读取** — 触发：超长笔记撞工具结果上限，AI 只能放弃全文 · 落点：`get_entity` 的 reference 分支
- **参考资料正文无覆盖保护** — 触发：两窗口同时编辑同一篇笔记 · 落点：`PUT /entity/reference/:id`（无版本戳）
- **新建参考资料的名称入口不可发现** — 触发：真实用户第一次进来就把名字填进「分类」 · 落点：`ReferenceDetail` 的 titleNode 分支

## 4 结构与导航

- **大纲页全部展开在千章书仍是一次 306ms 长任务** — 触发：真实用户在大书上频繁点它 · 落点：`Outline.tsx` 页头与行渲染
- **大纲 / 设定树行键盘不可达** — 触发：无障碍收口或键盘用户反馈 · 落点：`Outline.tsx` / `setting-rail.tsx` 的行元素
- **右键菜单 / 重命名 / 自绘下拉 / 命令面板仍只有鼠标路径** — 触发：无障碍专项 · 落点：`ui/context-menu.tsx`、`ui/searchable-select.tsx`、树行、`command-palette.tsx`
- **画布卡片没有右键菜单** — 触发：作者想「带这章去问 AI」 · 落点：`OutlineCanvas.tsx`（库原生 `onNodeContextMenu`）
- **章号未扩散到详情页 / 顶栏 / 选章下拉** — 触发：用户要求在这些位置看到章号 · 落点：`lib/outline-tree.ts` 的 `numberOutline`
- **大纲树筛选缺空态引导与持久化** — 触发：按当前条件筛出空结果 · 落点：`Outline.tsx` 的筛选弹层
- **大纲树筛选的勾选生效链未真机核验** — 触发：下次改这块 UI · 落点：浏览器一次性核验
- **章行与画布卡没有标签显示开关** — 触发：标签行明显影响树的扫描密度 · 落点：rail header 与 `ai-editor:outline-tags`
- **写作页卷章栏不显示剧情线标签** — 触发：需要在写作页按剧情线扫章 · 落点：`chapter-rail.tsx`
- **章行 / 画布卡第三行的长标签会把短标签压成省略号** — 触发：24 字长标签与 3 字短标签并存 · 落点：`outline-tags.ts` 的预览
- **写作页 rail 缺虚拟滚动与草稿筛选** — 触发：千章书 rail 卡顿或出现草稿筛选需求 · 落点：`chapter-rail.tsx`
- **移动提案不跟踪被移动节点的当前位置** — 触发：提案待确认期间用户手动拖动大纲 · 落点：`buildProposeMoveNode` / `moveOutlineNode`
- **检索在千章规模仍有五个缺口** — 触发：正文规模上数量级或需要相关度排序 · 落点：`search_manuscript`（LIKE）、`search_outline`（无排序）、单卷章数、参考资料正文、工具面规模
- **阅读页不记住读到哪、也不能隐藏左右栏** — 触发：读者要「像读书一样读」 · 落点：`pages/Reading.tsx`
- **项目镜像刷新的在途去重窗口会让镜像短暂滞后** — 触发：刚切完书 / 刚导入仍显示旧书 · 落点：`stores/project.ts` 的三个 loader

## 5 设定与素材

- **关联对话框每次打开拉一次全量关系** — 触发：数千条关系时打开变慢 · 落点：`CreateRelationDialog` 与 `GET /relation?depth=1`
- **伏笔关系类型在新建关联弹窗里可能造出必 400 的入口** — 触发：为 hook 源端选中场景 / 卷 · 落点：`create-relation-dialog` 的端点选择器
- **泛型详情页的枚举只读值不走 `optionsLabels`** — 触发：hook 详情被反馈「状态列看不懂」 · 落点：`EntityDetail` 的只读渲染
- **伏笔「已写未回收」按章序排且缺字数阈值** — 触发：跨卷伏笔被埋在章序靠后，或一字草稿就算「已写」 · 落点：`GET /hook/written-unresolved`
- **`EntityDetail` 没有客户端必填校验** — 触发：保存后看不出是名字没填 · 落点：`EntityDetail.tsx` 的 `saveError`
- **合并行的删除只删一个方向** — 触发：对称关系删除后用户以为两边都没了 · 落点：关系删除成功的 toast

## 6 AI 衍生面

- **分析只有全书主题词，没有章级特征词** — 触发：用户问「这一章反复出现的词是什么」 · 落点：`server/src/analysis`（新 tab）
- **新词发现不做，自造复合词会碎** — 触发：用户反馈专有名词没进词云 · 落点：分词内核的 n-gram 候选
- **别名只有单值，称谓无法归一** — 触发：「轩儿 / 林师兄」需要归一 · 落点：`character.data.alias` 改多值
- **人物出场统计没有独立视图** — 触发：用户要「角色戏份榜」 · 落点：分析端点的 `keywords.entities`
- **纯计数指标（字数分布 / 对话占比 / 句长 / 口头禅）未做** — 触发：三个视图上线后仍觉得没什么可看 · 落点：分析页新 tab
- **窄屏词云可用宽度不足** — 触发：320 视口且左栏展开时只看得到 24/70 个词 · 落点：词云字号档与画布高
- **分析配置只存本机** — 触发：换机后关键词门槛要重设 · 落点：口径参数搬进书的目录（连带备份 / 云端判定 / 恢复三处清单）
- **内置停用词 / 保留词表不可视化编辑** — 触发：用户要求救回某个内置停用词 · 落点：分析配置页
- **作品体检没有关系图 / 人物 × 章矩阵 / 按章快照** — 触发：需要一屏看关系网或戏份分布 · 落点：`85-diagnostics.md` 已登记的三个方向
- **中文校对 / 敏感词自检未做** — 触发：发布前想纯本地自检 · 落点：新规则面（不调 LLM、不改正文）
- **工具结果没有引用卡，AI 的断言无法核查** — 触发：需要点开 AI 引用的章 / 实体 · 落点：`search_*` / `get_entity` 的结果渲染
- **没有 AI 可见性开关（实体级 / 章级 hide-from-AI）** — 触发：作者要掌控上下文（未登场人物、草稿） · 落点：`20-context.md` 的注入面
- **根首页练习卡不显示各作家样本数** — 触发：预置作家多到需要横向对比 · 落点：`GET /project/list` 或小聚合端点

## 7 平台

- **`refresh()` 在途时点「同步云端」会静默早退** — 触发：刚打开项目那几秒点按钮 · 落点：`stores/cloud.ts` 的 `syncNow`
- **备份 zip 生成期间有改动检测窗口** — 触发：正好在打包的几十毫秒里保存 · 落点：`writeBackup` 的时间戳口径
- **零备份 + `local-ahead` 时「上传旧备份」会 404** — 触发：本机没有任何备份时点同步 · 落点：`cloud-stale-backup-dialog`
- **restore / 云 pull 之后 `backupStale` 会短暂为真** — 触发：覆盖后自动推送暂停到下一次备份 · 落点：`hasUnbackedChanges` 的基准
- **云根不存在时推送会误报成连接失败** — 触发：从未跑过 `/cloud/test` 且根目录未建 · 落点：`pushBackup` 的 MKCOL
- **DELETE 受限的云盘上清理静默失效、`/cloud/test` 误报认证失败** — 触发：遇到「可写不可删」的云盘 · 落点：`/cloud/test` 的 DELETE 分支与保留清理
- **自动推送撞冲突时缺行动指引** — 触发：换机 / `cloud.json` 丢失导致长期 `CLOUD_CONFLICT` · 落点：云端面板的状态行
- **并发推送未串行化** — 触发：关闭时的 fire-and-forget 推送与 tick 同时进行 · 落点：`cloud/sync.ts` 的推送入口
- **`log.ts` 只接管 `console.log/warn/error`** — 触发：某依赖的 info / debug 输出成为排障必需 · 落点：`desktop/src/log.ts`
- **桌面版关于入口只做了浏览器形态核对** — 触发：下一次 Windows 真机验收 · 落点：见 `build.md`「只能人工验的清单」

## 8 工程与验证

- **视觉守卫只扫 `className`、不扫内联 `style`** — 触发：新增 antd 组件到守卫清单 · 落点：`design-discipline.test.ts` 的 `antd-root-override`
- **`Typography` 不在 antd 根元素守卫名单里** — 触发：扩名单时（会连带 13 处存量） · 落点：同上
- **antd `Typography` 字体栈与 `--font-sans` 不一致** — 触发：Linux 用户反馈字体怪异 · 落点：antd 主题 token
- **红淡底上的错误文案仍是 `text-destructive`** — 触发：无障碍收口 · 落点：`error-banner` / `FeedbackHost` / `compute-preview`（换色前按 alpha 重算对比度）
- **antd 守卫扩名单前必须先核该组件注入了什么** — 触发：新增组件到 `ANTD_GUARDED_COMPONENTS` · 落点：`design-discipline.test.ts`
- **两处自绘下拉 / 浮层没有适用面判据** — 触发：新增下拉或浮层 · 落点：`ui/searchable-select.tsx` 与 `ui/popover.tsx`
- **云端书目录命名有两份实现** — 触发：新增云端销毁 / 重命名入口 · 落点：`cloud/sync.ts` 与 `routes/cloud.ts`
- **判定重复族（推演锚点解析 / 最新可解析备份扫描）** — 触发：任一族出现第三次修改需求 · 落点：`chat-context.ts`、`routes/deduction*.ts`、`backup.ts`
- **跨包工具目录守卫只比名字不比权限分组** — 触发：搬动工具到别的分组 · 落点：`tools` 的目录守卫测试
- **时间轴重排没有键盘路径** — 触发：键盘用户反馈 · 落点：`Timeline.tsx`
- **像素核对未覆盖的分支（长任务已用时 / 详情页时间戳 / 失败态）** — 触发：核大库导出、拖窄中栏、或做失败态专项 · 落点：CDP 拦截单请求 + 逐处看一眼
