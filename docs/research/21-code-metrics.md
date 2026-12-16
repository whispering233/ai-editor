# 代码度量：结构重复、死码与注释零容忍的口径（2026-12 起）

本文件只记**可复用的度量口径与校准结论**，以及由度量得出的减行政策（§7）；不记逐卡改动的过程数字（任务卡编号在卡清空后即成悬空引用）。

## 1. 两把尺子，口径不同，不合成单一百分比

| 工具 | 量什么 | 怎么跑 |
| :--- | :--- | :--- |
| `jscpd` | 结构重复（行级 / token 级） | 按需跑：`--min-tokens 70 --min-lines 10` |
| `knip` | 未用文件 / 导出 / 依赖 | `pnpm knip`（根目录 `knip.jsonc` 常驻，**不进 CI**） |

两者结论不可直接相加或换算；分别记录。`knip` 查不到 CSS 自定义属性，且 Tailwind v4 CSS-first 有已知假阳性。

**「覆盖行」与「净可删行」是两个口径，不可互换**：前者量「有多少行落在重复块里」，后者量「合并成一份后真能删掉多少行」。自建行级脚本若按**文件对**累计，一个在 k 个文件里逐字相同的块会被计成 C(k,2) 份而不是 k−1 份（23 份副本的 fixture 块因此放大 11 倍）。**定「减 N 行 / N%」目标只能用后者。**

## 2. 校准：结构重复行数 ≠ 可搬量

结构重复的「覆盖行数」把 fixture 常量、`vi.mock`、`it` 体内的场景数据一并算进去了，而 DAMP 口径要求这些**留在用例里**；两次自下而上的实测得出**可搬比例 ≈ 1/3**。

**结论**：定「减 N 行 / N%」目标前，先按「机制可搬 / 期望值不可搬」逐文件清点，再承诺数字；否则门槛会被实测反复打回。

**四次实测的折损率（2026-12）**：本轮建卡时用的是 subagent 报的**毛量**，四张卡全部打回——barrel 51%、测试冗余 45%、db 去重 20%、副本收敛（messageOf）32%，**合并 32%**，与本节「1/3」几乎重合。

**抽 hook 类要除 4**（新校准，类型不同折损更狠）：

| 子项 | 毛量 | 真实净减 | 原因 |
| :--- | ---: | ---: | :--- |
| 删实体并组回收站 toast（6 处） | 40 | **3** | 每处 4 行样板 → 1 行调用，但新函数本身 15 行 |
| 行内重命名（5 处） | 30 | **~5** | 同上，hook 本体吃掉了收益 |
| Free/Practice 整页状态机（135+145 行） | 110 | **~50** | 差异全要参数化（段 4 那个 +255 反例的同一机制） |
| 树内核 6 handler（×2 页） | 50 | **~15** | 同上 |

所以：**纯删除类折损 ≈ 1/3，抽 hook / 抽组件类折损 ≈ 1/4**。两类都不该拿毛量下单。

## 3. 净可删量的实测口径与天花板（2026-12-10）

一次性行级脚本的口径（脚本未入库；该次测量中 `jscpd` **未运行**）：归一（去空行 / 注释 / 纯括号行）→ W 行滑窗哈希 → 同内容窗口的多个位置（同一文件内重叠窗口只算一处）→ 每文件把被覆盖行合并成极大区间 → 区间按窗口哈希集合 Jaccard ≥ 0.6 聚族 → **净可删 = 族内 Σ块长 − 最长块**。

| 范围 | W=12 | W=8 |
| :--- | :--- | :--- |
| 全仓 `packages/*/src`（190,711 行 / 1,005 文件） | ≈1,200 | ≈2,500 |
| 其中测试（90,363 行，占 47.4%） | ≈900 | — |
| 其中生产（100,348 行） | ≈290 | — |

阈值敏感（W=20 时全仓显著更小）；**这些数字只对同一口径成立**，不是项目基线。

**宽松归一**（标识符与字面量也归一，量「同形状不同名」的重复——即抽出共用组件 / 抽象层的候选）：生产 W=12 ≈1,540、W=8 ≈2,690；测试 W=12 ≈1,790、W=8 ≈3,540。宽松口径含假阳性（barrel `export *`、import 块、JSX 形状巧合、数据文件），**只能当候选池，不能当承诺**。

同一批测量里的三个补充事实：

- **大纲树 fixture 形状高度分散**：测试里 83 个 fixture 函数 / 63 文件 / 1,906 行，共 **62 种形状**；逐字相同、合并后可真删的只有 **432 行**。「用一个共享工厂收掉全部 fixture」的设想不成立。
- **`it` 体参数化**（形状相同、字面量归一）：≈960 行；把标识符也归一的宽松上限 ≈2,400 行（与结构重复口径部分重叠，且转换后仍要留一份参数化体 + 数据表）。
- **局部 `const T0`（41 个测试文件）净减 ≈ 0**：删掉要换成 import，一删一增。

**天花板**：不动测试内容、不删功能、**不压缩注释**的前提下，结构重复可删量 ≈**1,200–1,300 行（全仓）/ ≈200 行（只看生产）**；要凑到 5%（≈9,459 行）只有三条路：改写用例体、删功能，或压缩注释（见 §7，显式接受信息损失）。

**用例体里唯一成规模的池子是「纯协议 it 块」**：只断言 4xx 状态或错误码、不含 `safeParse`、不读任何 DB / 文件状态的块 = **266 块 / 4,170 行，平均 15.7 行/块**（server 261 / 4,111；db 3 / 38；client 2 / 21）。**池规模本身也已失效：按同一判据复算只剩 64 块 / 1,235 行**（266 块是 2026-12-10 的口径，其后已在表化批消耗掉大部分），见 §9。按端点族改成数据表（表行 3–4 行 + 一个断言助手 + 按包 `it.each` 包装，助手与包装约 150 行）⇒ **可信净减 ≈3,050 行**。**这个估算已被 §8 的实测取代：同一池实测只收 448 行，不要再用它承诺数字**（差异原因见 §8「表化池的真实上限」）。这批块是错误契约，改写硬判据：`status` / `code` / `msg` / `fields` **一字段一行、不许省**；用例名由原 `describe + it 标题` 派生；由独立复核抽查 20% 逐块对照（见 §8）。`shared` 在这个池里为 **0**——它那批「错误形状」的块全是 `safeParse` 负例（§5 明确不表化）。

**复现性缺口**：脚本未入库。要让口径可复用，需把它落到 `scripts/` 或改用 `jscpd` 的 clone 集合重算，尚未决定。

## 4. 抽象自身的成本（反例）

把两个页面的详情壳抽成共享单元后，净行数为**正增长**（两页降 268，共享单元新增 523）。这类抽象唯一能算的收益是「口径单源」而不是行数；为减行数而抽象会亏本。

## 5. 已测量的否决候选（勿重开）

- **vitest `globals` 去掉逐文件 import**：约 500–800 行，代价是显式 import 的类型保障与既成风格。
- **`safeParse` 负例矩阵（83 块 / 802 行）不表化**：它们是 schema 契约本体，断言「哪条约束被违反」要看标题；表化会把违反项揉进数据行。错误路径的表化只做 4xx / 错误码那一批（见 §3）。
- **client 测试的 `renderSsr` / `stubGlobals` harness**：实测全量净减为负（`renderToString(...).replace(/<!--…-->/g, "")` 换成 harness 是两行换两行），价值只在把两种正则收成一处。
- **Hono `hc()`（RPC 客户端）替换 `client/lib/api.ts`**：官方文档列的三项前置条件本仓全不满足——入参类型只从 `zValidator` 中间件推出，而本仓解析入口是 handler 内部的 `json-body.ts`；`mounts.ts` 的 `RouteMount.routes: Hono` 是裸类型，擦除逐路由 schema；错误信封走 `onError`，正是官方点名不推断的形态。且 SSE 无 RPC 支持。净行数 ≈ 0 或为正。
- **一个宽 `useDetailRecord` 覆盖全部详情页**：五个详情页的差异（角色必填校验 / 大纲 patch 构造 / 参考资料元信息 dirty 口径）要全部参数化，参数化成本吃掉收益，机制与 §4 的反例同源。可搬的是**逐字节同构**的窄 hook（练习两页相似度 0.96–0.99、四处 `loadDetail` 骨架 0.81–0.88），不是通用壳。
- **契约常量镜像测试（`constants.test.ts` 把源码数组逐字重抄再 `toEqual`，约 130 行）**：它钉住的是**模型可见的工具名清单**（改一个字母工具即失效），属刻意双写而非冗余。
- **client 侧 fixture 收敛（`makeConfig` 等 5 份）**：与「client 侧不做 test-support」的既有决策冲突，收益 54 行不值得推翻它。
- **集成口径复述单元口径（`export-novel` / `outline-tree` 路由测试复述 shared 纯函数断言，约 80 行）**：跨层保护正是本节之外那条「源码测试全绿 ≠ 运行中的进程对」的依据，删掉省 80 行但失去一层守卫。**（2026-12-16 局部修订：仅在满足 §11 的「已有下层完整等价覆盖 + 每模块保留代表性断言 + 覆盖矩阵与独立 oracle 签核」条件时，允许按跨层去重卡删除；其余场景仍保留本裁定。）**

## 6. 不可用「剩余候选上限」凑目标

§5 记的是**已否决**的候选，不能再当可减量计入；§3 的重测口径（≈1,200–1,300 行全仓 / ≈200 行生产）只覆盖「逐字相同」的块。**结构重复这条路已经量到底**——要再降体量只剩三条：表化纯协议 it 块（§3）、改写用例体、压缩注释（§7，显式接受信息损失）。**仍然不要把「删文档」当减行手段**：文档是契约，不是冗余。

## 7. 注释政策：零容忍（2026-12-12 定）

**判据**：**代码文件**（`.ts` / `.tsx` / `.cts` / `.mjs` / `.js` / `.css`）内**不得有任何注释**；扫描面 = `packages/*/src/**`、`packages/*/scripts/**`、`packages/*/vite.config.ts`、`scripts/**`、`eslint.config.js`，排除构建产物（`dist/` / `client-dist/` / `release/` / `.deploy/`）。守卫 = `packages/client/src/comment-ledger.test.ts`（扫同一张清单，含测试）。**范围外**：`.yml` / `.nsh` / `.svg` 与 `package.json`——它们不是代码文件，且注释里载着实测陷阱（`installer.nsh` 的「只删带签名文件的目录」、`electron-builder.yml` 的 `artifactName` 空格）。

**白名单**（**整块判定**：连续注释行中间不得有空行或代码；块内出现标记 ⇒ 整块豁免）：

1. `<human>`：剥掉 `//` / `*` / `/**` 前缀后 trim 以 `<human>` 开头（存量 0，纯前瞻）。
2. `pi-lens-ignore:` / `SAFETY:`（含紧邻的来源句——实测来源句在上一行、续行跨多行）。
3. `@ts-check` / `@ts-expect-error` / `@ts-ignore` / `@ts-nocheck`（存量 2 行）。
4. 前瞻项（现存 0）：`eslint-disable*` / `prettier-ignore` / `@vitest-environment` / `@__PURE__`。

**shebang（`#!`）不是注释**，必须逐字保留：`packages/server/src/index.ts` 经 `tsc` 落到 `dist` 是 `bin` 入口，另有 6 个 `.mjs` 脚本带 shebang。

**为什么从「压缩」改为「归零」**（上一轮实测）：

| 事实 | 数值 |
| :--- | :--- |
| 两轮压缩后的生产注释行 | 19,122 → 16,260（−2,866） |
| 压缩结束时仍超目标的块 | 188 块 / 784 行（现实收益 ≤350 行） |
| 压缩自身制造的缺陷 | 41 个文件头被挤成**单行** 150–397 字符（最宽 397 字符 / 520 显示列） |

压缩的边际收益递减，且判据只限行数、不限行宽 ⇒ 满足「≤5 行」的代价是把段落粘成一行。零容忍的落地实测（2026-12-12）：**1,012 个文件、+3,073 / −22,463、净减 19,390 行**；`packages/*/src` 从 181,191 降到 162,111（**−10.5%**）。事前估算的 12,551 块 / 17,518 行只数了行首注释，实测更大是因为行尾注释与随块删除的空行一并计入。它把「这段注释该不该存在」从判读题变成二值题。

**执行机制（一次性剥离器，不进仓库）**：注释区间从 **parser** 取（遍历全部 token 的 `getLeadingCommentRanges` / `getTrailingCommentRanges`），**不能用裸 `ts.createScanner`**——实测它在含反引号 / 正则的注释之后会错位（`client/src/lib/api.ts` 只认出 5 个块注释，实际 294 个），照它切片会删到代码；也不用正则（字符串 / 模板里的 `//` 会误判）。**命中白名单的块原样保留**（剥离器自身断言白名单行数守恒，不做事后核对）。**注释独占的行必须整行删除**（连同缩进与换行）：只删 token 会留下等量空行，`git diff` 的 `+` 侧全是空白——实测一轮就把 1,364 行注释变成了 1,364 个空行。删完再收敛 ≥2 的连续空行，`+` 侧非空行只允许是「去掉行尾注释后的同一行代码」。`.tsx` 的 `{/* … */}` 仅在花括号内只有注释时整组删除；CSS 用 `/* */` 最小剥离；shebang 逐字保留。

**三条判据（再动注释前必读）**：

1. **块注释结尾 `*/` 是唯一产出过真缺陷的形态**：曾有一处合并丢了 `*/`，把后续代码吞进注释（`tsc` 报 TS6133 才暴露）。验收必须比对「剥离后 AST token 序列」与原文去注释后逐字一致，不能只看 diff 行首。
2. **源码扫描型守卫对注释不免疫**：断言「某字符串必须存在」的守卫可能只靠注释里的字面量成立，删注释会变红——逐条修守卫，不回退删除量。
3. **JSX 花括号必须整组删**：只删 `/* */` 会留下 `{ }`；先判「花括号内只有注释」再删整组。
4. **注释识别必须用 parser**：裸 scanner 与正则都会错位（见「执行机制」）。自检口径 = 全部 token 跨度 ∪ 全部注释跨度必须覆盖文件内每个非空白字符，漏一个就报错。


## 8. 减行的目标与配比（2026-12-10 定）

**分母锚定一次快照**：分母 = `packages/*/src` 的 `*.ts` / `*.tsx` / `*.css`（`docs/` 是契约，不计入），当前 **189,185 行**（生产 97,304 / 测试 91,246 / CSS 635）⇒ 5% = 9,459。**这是 2026-12-10 的分母快照；滚动账见 §7**，两者不可互比。

**逐池实测的阶梯**（每次「按机制可搬」重测都往下走，记在这里当校准用）：

| 池 | 毛量 | 可搬机制 | 可信净减 |
| :--- | ---: | :--- | ---: |
| 结构重复（逐字相同） | 覆盖 2,041 行 | 合并成一份 | 约 200（生产）/ 1,200（含测试） |
| 纯协议 it 块 | 224 块 / 2,715 行 | 端点表 + 断言助手 + `it.each`（表行 3.5 行） | **1,650–1,850** |
| 注释（全量：生产 / 测试 / CSS / 脚本） | 12,551 块 / 17,518 行 | 零容忍（§7） | **17,518** |

**表化的真实规律（实测，比估算重要）**：块均 <12 行的块表化后净收益 ≈0 甚至为负（1 行表 + 3 行 `it.each` 壳 + import 与 8 行的块差不多重）；块越长收益越大，但长块必然带更多状态断言，会把它们踢出「只断言错误信封」的池子。因此这一池的天花板不是行数，而是「长度 × 合格率」的乘积。

**11 个「聚合断言块」（>40 行，共 596 行）不是协议块**（一个 `it` 里串多个场景，例如 `smoke.test.ts` 的 396 行块），排除在表化池外——这是估算从 2,950 跌到 1,750 的唯一原因。

**5% 已跨过**（2026-12-12 实测）：零注释一条政策让 `packages/*/src` 从 181,191 降到 162,111（**−10.5%**），超过 5% 的 9,459 行。此前「只剩压掉约束本体或删功能两条路」的判断只对**注释压缩**路线成立——归零不是压缩，它不保留任何约束文本，因此不再是那种折中（代价换成了「维护性事实只能靠 `git log -S` 找回」，属显式接受）。表化池（估 1,650–1,850、实测 448）与无损批（558）的结论不变，不再追加目标。

**三批的实际结果**（净减按 `git diff --numstat` 的本批文件清单汇总、扣空行）：

| 批 | 内容 | 计划 | 实测 |
| :--- | :--- | ---: | ---: |
| 1 | 无损：迁移管线去重（255）/ 四条导出测试收成一份（194）/ 导出遍历合一份（109） | 550–800 | **558** |
| 2 | 纯协议 it 块表化（四张卡：69 + 177 + 54 + 148） | 1,650–1,850 | **448** |
| 3 | 注释散文压缩（六张卡：609 / 508 / 342 / 647 / 695 / 27） | 2,860 | **2,828** |
| — | oracle 返工与指针回补（补回 `fields` 缺失语义、软删正文行断言、4 个约束密集的文件头） | — | 抵掉约 100 |
| **合计** | | ≈5,000 | **3,803（扣空行，2.01%）**；同一区间 `numstat` 原始净减 3,959；物理行数 189,185 → 185,314；生产注释 19,122 → 16,260 |

**批 3 的注释压缩口径已被 §7 取代**：那一批把注释压到「≤2 行 / ≤5 行」，随后整批归零；其余两批（无损 558 / 表化 448）的结论仍有效。

**表化池的真实上限比估算低一个量级**：266 块里真正「只断言错误信封」且块均 ≥12 行的只有 65 块左右。块均 8 行时，表化后（1 行数据 + 3 行 `it.each` 壳 + import）净收益 ≈0；块越长收益越大，但长块必然带更多状态断言，会被踢出这个池子。**这一池的天花板是「长度 × 合格率」，不是行数。**

**三条在实测里反复踩到的坑**（下次定目标前先看）：

1. 正则看不到语义：把「且不落盘 / `openProject` / `.not.toThrow()`」这类状态断言当成「不读状态」，虚高 60%；把 396 行的聚合断言块当成协议块，虚高 400 行。
2. 判「结构标记」必须先在 `strip(l)` 之后做：`// 1. …` 这类编号列表在地板里被算成散文，虚高 240 行。
3. 机械守卫的 R4/R5 只报 WARN：子代理按 5 条 FAIL 全过后仍可能把约束密集的文件头压成一句话（实测 3 处），**WARN 清单必须逐条看**，否则「保存失败必须可见」「不推云端」这类行为契约会被静默删掉。

**两个不列卡的项**：结构重复（≈200 行）落在无损批的改动文件里，单列会重复计数；六份源码扫描 walker 合并不做——收益约 60 行，但要先推翻 `AGENTS.md` 记着的「client 侧不做 test-support」既有决策。

**块边界敏感度（下单前必须知道）**：同一批注释块按不同「块边界约定」（空行是否截断块、文件头截到哪里）重算，块数在 203–273、散文地板在 3,008–3,178 之间摆动；协议块按 3.5 还是 4 行/表行折算，差 110 行。三批的数字只是**下单依据**，不是验收依据——验收一律认 `git diff --numstat`。

**回退格取消**：它原本只为凑满 9,459 而存在，目标不再锚在那个数上。

**已被实测划出菜单的项**：`client/lib/api.ts` 表驱动（117 个函数只占 536 行，57 个薄 GET 合计 234 行 ⇒ 最多省 140–200 行，却把全站 API 客户端推上回归面）、客户端本地类型去重（90 个本地声明只有 6 个与 shared 同名，≈50 行）、`safeParse` 负例矩阵表化（§5）。

- **`client/lib/api.ts` 用 `z.input` / `z.infer` 从 shared schema 派生类型（2026-12 实测否决）**：两次尝试（全量 39 个 → 只动 26 个 `*Res`）类型错误从 53 降到 30 仍收敛不了。三个硬原因：① 12 个 `*Body` / `*Query` 里 **11 个有转换层**（client 域模型 camelCase ↔ wire snake_case，如 `MoveSettingBody.parentId` → `parent_id`），本就不该派生，只有 `CharacterMentionsQuery`、`UpdateEntityBody` 两个是直接透传；② 8 个同名 `*Res` 与 shared 的 `z.infer` 类型**字段不同源**（`ImportProjectRes` 缺 `rebuilt` / `fromVersion`、`TrashEntity` 形状不符）；③ 在 shared 补 23 个别名后仍报 `no exported member`（导出链与命名规则不对）。**结论：client 类型层与 shared schema 是两套独立演化的体系，不是同形关系，此路不成立**——这是按名字/形状排列匹配必然得出假阳性的典型，下次不要重开。

**防反弹只剩一条守卫**（显式决策）：`comment-ledger.test.ts` 断言「除白名单外不得有注释」，它同时守住零注释与「不许重新长回来」。不新增行数预算 / 比率守卫 / ESLint `max-lines`（后者会逼着拆文件，拆文件要加 import，与减行反向）。

## 9. 再测：3% 不可达的裁定（2026-12）

**基线复核**：`packages/*/src` 的 `*.ts` / `*.tsx` / `*.css` = **162,111 行**（生产 77,833 / 测试 83,859 / CSS 419），与 §8 记录的零注释落点数值相同 ⇒ 归零之后没有回涨，也没有新的冗余肿起来。分母按此算，3% = **4,863 行**。（§8 自己的 `+3,073 / −22,463` 与 162,111 差 310 行，属它那批 diff 的全仓口径与本节 `packages/*/src` 口径差，不影响本次分母。）

**逐池重测（同一批口径，四个独立来源交叉验证）**。表里的「净可减」是**池子上限**，不是本轮兑现量；两列不可相加（见下方裁定）：

| 池 | 重测结论 | 池上限 | 本轮选取 |
| :--- | :--- | ---: | ---: |
| 代码注释 | 实测 **13 行**（几乎全是 `SAFETY:` / `pi-lens-ignore:` 白名单） | 0 | 0（已归零） |
| 死代码 | `knip` 默认报 0，但被两处配置掩盖（见下） | 0–257 | **77**（agent barrel；ResSchema 保留） |
| 测试重复 | 5,366 个 `it` 里跨文件同名标题 **43 组 / 92 例（1.7%）**；语句级重叠最高 **56 行/对**，全仓仅 5 对；去掉字面量后同构的 `it` 只有 2 组且都是误报 | ≈585 | **305**（纯删 + 抽助手 + 真同构合表 + 源码 20） |
| 结构重复（实现） | ≥15 行相同的文件对 **30 对**，毛量 ≈730；逐对判语义后 3 对是巧合 / 有意同形（`create-*-dialog`、`TimelineEvent↔TimelineGroup`、迁移 DDL↔`tables.ts`） | ≈585 | **585** |
| 纯协议 it 块 | 按 §3 判据复算 **64 块 / 1,235 行**（与 §8 的「65 块左右」吻合） | ≈861 | **0**（本轮不做，见 §5 与裁定） |
| `client/lib/api.ts` 类型派生 | 84 个 interface 块占 392 行，其中与 shared 已有 schema 重复的部分 | 0（已被 §5 实测否决） | **0** |
| agent 包 barrel 导出面 | 手写具名清单里 21 个 export + 56 个 export type 零消费 | 77 | 77（已知） |

**`knip` 的两个盲区**（重测时踩到，下次直接用）：`ignoreExportsUsedInFile: true` 会掩掉「挂了 export 但只有本文件在用」的导出面过宽；默认 `includeEntryExports: false` 会把 `packages/*/src/index.ts` 当对外契约而不报。加 `--include-entry-exports` 才看到真实导出面：**45 个未用导出 + 56 个未用类型**。**没有任何 importer 的文件 = 0**（初扫的 14 个 orphan 全是 `@/` 别名解析缺陷造成的假阳性）。

**导出面里最容易被误删的一类**：`shared/types/api.ts` 的 `*ResSchema` 共 68 个，其中 **35 个（合计 257 行）零引用**，但它们**不是死代码**——`docs/api` 里逐条都有对应契约（`{ updated: true }` / `{ deleted: true }` / `{ created: true }` 等）。零引用的真因是端点没走 `okParsed`：全仓 **74 处 `c.json(ok(...))` 绕过自检 vs 43 处 `okParsed`**（63% 的响应在运行时没有契约校验）。74 是**多行感知**口径（单行 `grep` 只得 61，漏掉 `c.json(\n ok({` 13 处），其中 56 处已有现成 schema、18 处根本没有 schema。删这 257 行等于删掉契约的唯一代码镜像，且缺口修复时要原样写回 ⇒ **保留；覆盖面已按「运行时 schema / 编译期 shared 类型」两条出口收口**（判据与豁免账目见 `../api/api-public.md`）。

**裁定与执行结果（必须一起读）**：计划只取「无损、逐行验证过」的四笔 = 1,167–1,267 行，但**实际只拿到 177 行**：

| 笔 | 计划 | 实际 | 折损 |
| :--- | ---: | ---: | ---: |
| agent barrel 收缩 | 77 | **39** | 51% |
| 测试冗余清理 | 305 | **68** | 22% |
| 结构重复（db 移动排序 + 六份 messageOf） | 585 | **70** | 12% |
| 抽逻辑 hook（Free/Practice + 树内核 + 删实体 toast 等 10 项） | 400 | **0（不做）** | 逐项实测折损至 1/4，需改 22 文件换 ~100 行，投入产出为负 |
| `api.ts` 类型派生 | 200–300 | **0** | 实测否决（§5） |
| **合计** | **1,167–1,267** | **177** | **15%** |

**这四次折损不是偶然，而是 §2 那条「可搬比例 ≈ 1/3」的第四次验证**（各卡为 51% / 45% / 20% / 32%，合并 32%，与 §2 的 1/3 几乎重合）。根因是下单时用的是 subagent 报的**毛量**（结构重叠行数 / 估计可删行数），没有除 3。**下次定任何「减 N 行」目标，先把毛量除以 3，否则验收必然打回。**

3% 需要 4,863 行，**缺口 3,600+ 行在三条已否决的路之外不存在**。原因不是没找对方向：§3 的结构重复（≈1,200–1,300 上限）已在无损批收回 558、协议块已在表化批收回 448，剩下的每一笔都要重开 §5 的某个否决项。**因此不再把「减 N%」当作待办**，后续只按具体痛点立项（哪个文件改着难受就治哪个），不按百分比立项。

**两个合并前必须复核的行为差异**（重测时发现，不属行数）：

1. **`asRecord` 两份本地副本不排除数组，shared `isRecord` 排除数组** ⇒ 合并是行为变化，不是纯重构，逐调用点确认。
2. **`messageOf` 有 8 份但不是同形**：6 份是 `(err, fallback)`（`components/debug/*` 与 `components/settings/*`），2 份是单参 `(err)`（`lib/reference-source.ts`、`server/routes/settings.ts`）且语义不同（`String(err)` vs 固定文案）⇒ 只能收前 6 份，后 2 份保留。

**2026-12-16 无损收口后复核**：基线 160,730 行 → 156,745 行（净减 **3,985 行 / ≈2.48%**，见 §11「落地结果」）；距 3%（4,822 行）仍差 **837 行**，本节「3% 不可达」的裁定维持（不重开 §5/§9 否决项）。

## 10. 2026-12 复核与无损池口径

**基线（2026-12-16，main）**：`packages/*/src` 的 `*.ts` / `*.tsx` / `*.css` = **162,021 行 / 1,004 文件**（生产 77,779【含 `test-support` 734】 / 测试 83,823 / CSS 419），3% = **4,861 行**；`scripts/` 798 行与 `docs/` 契约不计入。§7 的注释零容忍已落地，注释侧可减 ≈ 0。

**裁定复核**：§9 的「3% 不可达」结论维持。重新测量确认的跨文件重复池（与 `docs/ui/DESIGN.md` / `docs/design/build.md` 冲突或无净收益的项不列入）：

| 池 | 重测证据 | 可搬量 / excess | 预计净减 | 说明 |
| :--- | :--- | ---: | ---: | :--- |
| 测试逐字重复 helper | tools：`seedOutlineTree` 27 行×8、24 行×4、26 行×2（tools 副本；另 2 份同形副本在 db（db 共 3 份），不可跨包共享），`softDeleteNode` 7 行×3、8 行×9；server：`readSseFrames` 27×2、`standardOutline` 24×2、`makeConfig` 11×2、`trySymlink` 10×2、`writeChapterText` 9×2、`threeFileSha256` 8×2、`waitFor` 7×2 等 | tools excess 365；server excess ≈106 | tools ≈300–340；server ≈80–100 | 只合并逐字相同族；不跨包 import 源码；按 `build.md` 拆 `test-support/*.ts`（每文件 ≤80 行、每导出 ≤2 参数、禁布尔/枚举分支） |
| 测试 setup / temp 样板 | `routes/project.test.ts` 多处相邻 `makeTmpDir() + setProjectRoot(root)`（拟新增 `makeRoot`）；`backup.test.ts` restore 请求块；`chat.test.ts` / `chat-completion.test.ts` / `chat-runtime.test.ts` 的 `createFauxEnv` / `createFauxModel` 定义；`outline-tree.test.ts` 手工 root 包装；`api.test.ts` success 包装；`character-detail.test.tsx` 的 `render` / `renderWith`；server 约 10 个单测手写 `mkdtemp + afterEach rmSync` 可改用 `tempDirs()` / `makeTempDir()`（排除 `beforeAll` HOME 等例外） | 逐项机械估算 | ≈110–190（setup ≈60–100 / temp ≈50–90） | 不把 `createFauxEnv()` 调用点提升为 `beforeEach`（会改 setup 时序）；client 不新建 test-support；仅保留逐文件实测净减为正的 helper |
| 后端/共享生产小内核 | `db/storage/atomic.ts` 合并 `writeJsonAtomic` / `writeTextAtomic` 内部实现；`server/backup.ts` 与 `cloud/sync.ts` 的备份扫描 helper（仅在 server 内部收敛，不新增 db 导出）；`shared/types/api.ts` n≥3 重复字段序列；`tools/schemas/proposal.ts` 同形 schema；`tools/query/practice.ts` 同体查询；`tools/index.ts` 同模块 import 合并；`server/routes/entity.ts` 同形段（可回滚） | 逐项公式估算 | ≈90–130 | 不改公开包 API；保留 `backup.ts` 既有 `.restore-tmp`、无 `fsyncDir`、`prune` 不 stat / `list` 容错等行为差异 |
| 客户端生产小池（核心 5 项） | `HookPanel` 字段表从 `detailFieldsForType("hook")` 派生；无项目空态 4 处；Markdown 导入前置流程 3 处；弹窗页脚/提交态合格项（例外保留）；字段控件三份收敛（逐项保持 rows / allowClear / tags suggestions / toggle 类差异） | 逐项公式估算 | ≈125–175 | 骨架屏收敛与 `DESIGN.md`「只承接卡形占位、入参只有 rows/className、人物页不用、行内骨架不进组件」直接冲突，不改视觉时净减 ≈0–5 且需改守卫/单测，排除；边际项（prefs store 抽取、BlockNote 插件工厂、confirmDiscard 文案）、§4 反例、§9 已否决项均排除 |
| 死代码 / 注释 / CSS / 桌面端 | `knip --include-entry-exports`：1 未用导出 + 38 未用导出类型（≈42 行，属 shared 公开包 API 决策）；2 组重复 alias 净减 ≈0；client 无未用导出/文件；CSS 419 行受守卫；desktop 无跨文件重复 | 42（不选） | 0 | 公开包 API 不收紧；注释已归零；CSS/桌面端无可减项 |

**外部与依赖审计结论**：`jscpd` 仅作按需重复审计（量 token 级 clone / 覆盖行而非净可删行，与 §3 自建脚本口径不可比；生产逐字重复实测 ≈24 行，宽松口径剔除 import 后 ≈331 行），不新增长期门禁/CI；`knip` 已接入，`ignoreExportsUsedInFile` 掩盖的导出面收窄属于 churn，不按减行做；已引入的 antd / @ant-design/x / @xyflow/react / BlockNote / Zod / Hono / Drizzle / TypeBox / Vitest 未发现净减为正的替换（`Dialog` 已是 antd `Modal` 薄壳；自建 `Popover` / `ContextMenu` / `SearchableSelect` / `TagsEditor` 受 portal 层级、交互语义与守卫约束，替换净行数 ≈0 或为负）；剩余 `it.each` 表化与 Zod 字段组合均只有约 0–30 行的净空间。不新增依赖、不做框架迁移。

**执行口径与落地结果（2026-12-16）**：不把 3% 当硬指标，只做无损/低风险候选池；不重开 §5/§9 否决项、不删测试覆盖、不删功能、不改公开包 API、不压缩注释。范围 = 测试逐字 helper / setup / temp 样板 + 后端/共享生产小内核 + 客户端核心 5 项（字段控件、弹窗页脚、Markdown 导入、无项目空态、HookPanel 字段派生）；骨架屏收敛因与 `docs/ui/DESIGN.md` 契约冲突且无视觉变更时净收益 ≈0 而排除。按卡验收，无总行数硬下限：行为不变 + `pnpm -r build`（改 shared/db/tools 后先跑，下游读 dist）/ `pnpm typecheck` / 对应包测试 / `pnpm lint`；`pnpm typecheck` 不覆盖 `src/test-support/**` 与 `*.test.ts`，这些改动靠包测试 + lint 验证；UI 卡整页重载后浏览器核像素；源码守卫同步；Windows 本地既有红按基线记录；新增 test-support 模块同步登记到 `docs/design/build.md`。以 `git diff --numstat` 汇总实际净减，单卡净减 ≤0 或明显增加维护负担则回滚，不追加百分比守卫。预计合计约 705–935 行（区间估算，以实际 diff 为准）。**落地结果**：按上述范围全部完成，`packages/*/src` 代码与测试合计 **+1,263 / -2,726 = 净减 1,463 行**（87 个文件，约 0.9%），无逐卡回滚；新增 test-support 模块已登记到 `docs/design/build.md`。实际净减超过预估区间，源于 server / tools 测试 helper 与 setup 样板收编量高于折损预估；§9「3% 不可达」的结论不变。**注**：跨层重复行为测试的删除口径由 §11 局部修订（其余表述仍以 §10 为准）。

## 11. 再复核与无损/低风险收口口径（2026-12-16）

**基线复核（按行计数，末行无换行计 1 行；严格 `wc -l` 因约 160 个文件末行无换行得 160,560，本表沿用含末行计数口径）**：`packages/*/src` 的 `*.ts` / `*.tsx` / `*.css` = **160,730 行 / 1,014 文件**（生产 77,913【含 `test-support` 1,045】 / 测试 82,398 / CSS 419），3% = **4,822 行**；`scripts/` 与 `docs/` 不计入。`.cts`（`preload.cts` 57 行）沿用 §8/§10 口径不计入分母；若计入则总数 160,787、3% = 4,824，不改变任何结论。§7 的注释零容忍已落地，注释侧仅余白名单约 13 行，可减 ≈ 0。

**外部工具复测（2026-12-16，一次性只读，不写入依赖/脚本/CI）**：

- 命令：`pnpm dlx fallow dead-code . --format json --lean --quiet`；`pnpm dlx fallow dupes packages --format json --no-fragments --quiet`；`pnpm dlx jscpd packages --pattern "**/*.{ts,tsx,css}" --ignore "**/node_modules/**,**/dist/**,**/client-dist/**" --min-tokens 50 --min-lines 8 --reporters json`；`pnpm dlx vitest-dedup packages --reporters jsonl --no-metrics`。
- `knip --include-entry-exports`：1 个未用运行时导出 + 38 个未用导出类型（≈42 行），属公开包 API 收紧，不选（与 §10 一致）。
- `fallow` 3.58.0 dead-code：101 条；79 个未用导出多为「只在本文件/测试里用、仅 `export` 面过宽」（去掉 `export` 不减行）、14 个未用导出类型、2 个未用类成员、1 组重复导出、3 条循环依赖。真正零引用只有 `packages/client/src/stores/project.ts` 的 `findOutlineNodeTitle`（连同私有 `findNodeInTree` 约 19 行）与 `CompletionStopGuard` 的 2 个未用 getter（约 5–8 行）；私有/内部符号，删除不违反「不改公开包 API」。
- `fallow dupes`：103 个 clone 组 / 重复覆盖 2,000 行（2.54%，544 文件口径），`line_count × (n−1)` 毛上限约 1,161 行；多数是刻意同形或抽象成本吃掉收益的项，不单列承诺。
- `jscpd` 5.4.3（50 token / 8 行）：186 克隆 / 2,544 覆盖行（测试 2,213 / 生产 268 / 跨类 63）；加 `--ignore-identifiers --ignore-literals` 后为 1,512 克隆 / 20,880 行，含大量归一噪声（如长词表/文件间误配），不可作为减行承诺；不新增长期门禁或 CI。
- `vitest-dedup` 0.12.0：385 条 JSONL 记录，其中 237 条 finding = 1 个 `duplicate-test`（`server/src/cloud/auto-push.test.ts`）、2 个 `cross-file-duplicate`（`client/src/lib/current-position.test.ts` ↔ `deduction.test.ts`）、4 个 `near-duplicate-test`、230 个 `parameterization-candidate`；367 个测试因上下文未解析被排除。前 7 条候选量很小；参数化候选按 §8 短块实测多为净 ≈0，不计入承诺。
- 已引入组件：`antd` 6.2+ 的 `Modal.focusable` 可能替代 `client/src/components/ui/dialog.tsx` 的手写焦点追踪（≈25–30 行，需实测焦点归还）；`SearchableSelect`（126 行）仅剩 `components/entity/setting-rail.tsx` 一个调用点，换 antd `Select` 理论净减 ≈50–115 行但改交互/测试/DESIGN；`ContextMenu` / `Popover` / `TagsEditor` / antd `Form` 的替换净收益 ≈0 或为负（portal 层级、z-index、可访问性与功能差异），均列 B 类暂缓。
- 旧工具：`ts-prune` / `unimported` 已归档，`depcheck` 自述不维护；StrykerJS 只支持 scoped mutation 作为删测试证据，不能自动化批量删冗余测试；coverage 驱动的测试集缩减会降低故障检出，不采用。

**本轮决策边界（讨论确认）**：

1. 不把 3% 当硬指标，只做无损/低风险收口，接受达不到 3%。
2. 跨层重复行为测试：**局部修订 §5「集成口径复述单元口径」与 §10「不删测试覆盖」**——经确认允许删除已有下层完整等价覆盖的纯透传/复述用例；每个模块必须保留至少一层代表性断言（HTTP 映射 / 参数透传 / kind 守卫 / 错误信封 / 序列化），逐模块提供覆盖矩阵（路由/工具 × 下层测试 × 保留断言），单列跨层去重卡并逐块独立 oracle 签核，不混入低风险 helper 整理卡；`docs/design/build.md` 的度量条款同步区分验收口径。
3. 客户端生产只做低风险、高 ROI 子集；**明确暂缓的具体范围**：`stores/chat.ts`、`ChatPanel.tsx`、`panel-tree.tsx`；页面级 master-detail/详情壳与页面几何（`pages/Outline.tsx`、`Writing.tsx`、`Reading.tsx`、`SettingWorkbench.tsx`、`Deduction.tsx`、`character-workbench.tsx` 的外壳 / `DetailPane` / `ResizeHandle` / 返回条）；`confirmDiscard` hook 化（8 处 + 守卫测试）；Free/Practice 窄状态机；设置页配置文件状态机 hook。`Deduction.tsx` / `HookPanel.tsx` / `Timeline.tsx` 仅做同形按钮/已确认合格的弹窗页脚，不碰页面外壳；`cloud-conflict-dialog` 只抽内部备份字段行 helper，**不替换页脚**（`DESIGN.md` 等权/无主色契约）；`analysis-config-panel` 抽行时保留 `InputNumber` 的内联 `style={{ width: "100%" }}`。
4. 排除：注释/文档/CSS 不计入减行分母与目标（行为/UI 变更仍须同步对应合同文档）；公开包 API 清理；`api.ts` 表达式折叠；antd 原语替换；Tier 2 高风险测试删减；删功能或改行为；`tools`/`shared` 中影响模型可见工具声明或公开响应契约的 schema 小内核、以及 desktop 主进程小项（Windows 打包态冒烟不可用），均暂缓。
5. 客户端测试只在现有测试文件内整理，**不新建 client `test-support`**、不合并 `makeConfig` 等跨文件 fixture；practice↔free 镜像族只做表化/同文件 helper 并保留两页各自断言（单列卡 + oracle）；测试标题不得带批次代号，不新增注释；源码守卫同步改而不是弱化。
6. 验证口径：改 shared/db/tools 先 `pnpm -r build`，再 `pnpm typecheck`、对应包测试、`pnpm lint`；收口卡跑全量 `pnpm -r --workspace-concurrency=1 test`。Windows 既有平台红逐项记录（`webdav.integration` 12 条 403、`index.test` 端口占用 1 条、`0600` 权限按平台跳过；并行全仓会升到 18 条不可当基线；临时目录 EPERM 是真实缺陷不是基线）。新增 test-support 模块同步登记到 `docs/design/build.md`（每文件 ≤80 行、每导出 ≤2 参数、禁布尔/枚举分流、导出名不以 `use` 开头、不得跨包 import 源码）。UI 卡改后先 `pnpm -r build` 并整页重载浏览器核像素（改交互/结构契约先更新对应 `DESIGN.md`，合同文档不写任务卡编号）。不新增依赖/CI/百分比守卫。

**A 类候选池（静态毛量 → 折损后净减；最终以逐卡 `git diff --numstat` 为准）：**

| 池 | 当前树残余证据（已扣除 T01–T15 已落地项，建卡前按 HEAD 复验） | 静态毛量 | 折损口径 | 预计净减 |
| :--- | :--- | ---: | :--- | ---: |
| 真死代码 | `client/src/stores/project.ts` 两函数约 19 行；`server/src/inline-completion.ts` 2 个未用 getter；不含公开包未用类型 | 24–27 | ×1.0 纯删除 | 24–27 |
| 客户端测试整理 | rail 解析合表（308→表+壳）、`outline-tree.test.ts` 剩余节点 fixture（T05 已落地 `rootTree`，仅计残余）、`api.test.ts` 错误 mock helper（T05 已落地 `mockOk`，仅计残余手写错误块）、practice↔free 镜像族、store reset、character/chat-panel helper、settings wiring 表化、边界重复用例；均限同文件/同族，不建 client test-support | ≈790（已扣 helper/表壳） | ×0.45–0.70 | 356–553 |
| 其他包测试低风险整理 | tools `makeCtx` 29 份/约 87 行、outline-compact 28 行；server `openProject` 7 份 / `makeTmpDir` 6 份 / api helper；db 迁移整文件重写与幂等块收编；delta/export-novel/backup fixture 构造器（约 129 行） | ≈400–430 | ×0.75–1.0 | 300–430 |
| 跨层重复行为测试删除（独立审批卡） | tools query delta/relation/entity/executor；server routes project/relation/entity/delta/manuscript/practice+annotation+trash/export-novel/cloud；每模块保留 HTTP 映射/参数透传/错误码代表断言 | ≈1,100–1,140 | ×0.80–1.0（逐块覆盖矩阵 + oracle） | 880–1,140 |
| 后端/共享生产小内核 | 已扣除 T01–T15：重复 import 合并（41 文件/88 条）、`shared/utils/mapping.ts`、`web-search`/`fetch`、JSON reader、`executor/types` 守卫、分页切片、db 级联/practice 包装、server annotation/entity/chat/trash 小段、`cloud`/`auto-push`、`analysis/hook` 等；剔除工具/响应 schema 与 desktop | ≈250–275 | ×0.50–1.0 | 125–275 |
| 客户端生产低风险高 ROI | `HookPanel` 同形 JSX、`Deduction` 按钮数组/同形按钮、`cloud-conflict-dialog` 字段 helper、`analysis-config-panel` 配置行、`DialogActionFooter` 5 处合格页脚、设置页卡片动作层、同形小池；不含 Q3 暂缓项 | ≈200–265 | ×0.50–1.0 | 100–265 |
| **合计** | | **≈2,760–2,930** | | **≈1,780–2,690（≈1.1%–1.7%）** |

**任务卡拆分与排序口径**：死代码 / 客户端测试整理（单文件族拆卡，practice↔free 单列）/ 其他包测试低风险整理（按 tools、db、server 拆卡，互不触文件可并行）/ 跨层去重（独立审批卡，按 tools、server 拆卡，依赖对应低风险整理卡或独立范围）/ 后端/共享生产（按 db→tools→server→shared 上游顺序或分卡，重复 import 合并置后）/ 客户端生产（按 `HookPanel`、`Deduction`、`Timeline`、`cloud-conflict-dialog`、`analysis-config-panel` 拆小卡，触碰同一文件与守卫的串行）/ 收口卡（全量串行测试 + 文档登记）。一卡一 commit，验收按 §10 口径（跨层去重按 §11 覆盖矩阵补充）；并行派工必须临时 worktree + fresh context + 每 cwd 一写者。

**落地结果（2026-12-16）**：本轮无损/低风险收口全部完成，无逐卡回滚。`git diff --numstat f5e26255..HEAD -- 'packages/*/src/**'` = **236 文件，+2,474 / -6,459 = 净减 3,985 行**；按 §11 基线 160,730 行计实际落地行 156,745 行（**≈2.48%**），距 3%（4,822 行）仍差 **837 行**。实际超出本节预估区间（1,780–2,690）主要来自跨包重复 import 合并（151 文件 / 197 组，990→197 行，净减 793 行）与跨层测试去重（tools + server 净减 909 行），均未重开 §5/§9 已否决项、未删功能/公开 API/测试覆盖、未新增依赖或 CI。**§9「3% 不可达」的裁定维持**：剩余 837 行缺口在已测量并否决的路径之外不存在无损来源。

## 12. 2026-12 再调研与 3% 收口口径（2026-12-16）

**基线复核**：`packages/*/src` 的 `*.ts` / `*.tsx` / `*.css` 按 §11 的含末行计数口径 = **156,745 行 / 1,013 文件**（生产 75,715 + test-support 1,017 / 测试 79,594 / CSS 419；严格 `wc -l` 因 169 个文件末行无换行得 156,576），与 §11 落点一致；旧基线 160,730 → 已减 3,985 行（≈2.48%），**3% 缺口 = 837 行**。若按当前总量重新计算 3% 则需再减约 4,702 行（目标 152,043 行），在不动功能/不大规模删测的前提下不可达。分母仍为 `packages/*/src` 的上述三类文件（含空行；`scripts/`、`docs/` 不计入）；注释已归零、仅余白名单，可减 ≈ 0。

**复核结论**：

- `knip --include-entry-exports` 仍只有 1 个未用运行时导出 + 38 个未用导出类型（≈42 行，属公开包 API 收紧），未发现新的零引用生产模块；缺陷/守卫测试里的 `// 我的网关` 等位于模板字符串内，不是注释。
- 外部工具（`fallow` / `jscpd` / `vitest-dedup`）仅作只读审计、不新增长期门禁或 CI；其输出量的是覆盖行/候选，不是净可删行。
- `SearchableSelect`（本轮实测 125 行；§11 曾记 126 行）仍只有 `setting-rail.tsx` 一个调用点，替换 antd `Select` 的收益（约 50–115 行）伴随交互与测试契约变化；`Modal.focusable` 已在 `dialog.tsx` 使用，手写焦点归还仍为实现契约，不计为可替换收益。
- 外部案例（Hermes / OpenAI 维护实验）的大幅减量依赖删死码、删实验、缩注释或减少测试，且 Hermes 记录了测试未捕获的约 65 处语义回归；不构成本仓“无行为变更”路径的依据。

**本轮候选池（静态估算，非承诺；每卡按 HEAD 复验并以 `git diff --numstat` 实测为准）**：

| 池 | 已核实证据 | 预计净减 | 边界 |
| :--- | :--- | ---: | :--- |
| ContextMenu → antd `Dropdown` | `components/ui/context-menu.tsx` 176 行、其测试 48 行；两个生产消费方 = `entity/row-context-menu.tsx`（75 行，服务 7 个行界面）+ `pages/Outline.tsx` 的 `extraItems`；antd 6.6.2 支持 `trigger: ["contextMenu"]` | 80–130 | 采用 antd 默认菜单样式；需同步 `docs/ui/DESIGN.md`、守卫与浏览器像素 |
| Dashboard 打开/创建 handler 收敛 | `pages/Dashboard.tsx` 四段同形 `setSubmitting / try / catch describeOpenError / finally` | 15–30 | 单文件、行为不变 |
| practice sample↔piece 镜像 | `db/queries/practice.ts` 与 `server/routes/practice.ts` 成对函数同形 | 15–25 | 泛型化若吃掉收益或净减 ≤ 0 则回滚 |
| 大测试文件同文件 helper | server `routes/chat.test.ts`、`routes/project.test.ts`；client `stores/chat.test.ts`、`components/chat/chat-panel.test.tsx` 的重复环境/响应构造；断言字面量不隐藏进 helper | 120–200 | 仅同文件；须保持每个 `expect` 序列等价 |
| `client/lib/api.test.ts` 表化 | 约 1,387 行 / 101 个 `it`；只表化同形的“调用→断言请求 url/method/body+标量解析”行，响应字段映射测试保持显式 | 100–180 | 表格行保留完整请求/响应对象，不省字段 |
| 残留协议 it 块表化 | 本轮按 HEAD 粗筛 82 块 / 1,331 行（project-delete / manuscript / cloud-remote-books / backup / practice / deduction-drafts / deduction；口径较 §9 的 64 块 / 1,235 行宽，最终以 §8 合格块门槛复核为准）；`status/code/msg/fields` 一字段一行 | 80–150 | 只处理块均 ≥12 行的合格块；表壳与导入成本计入 |
| 非 client `test-support` 同形 helper | 已确认 tools `seedChapterText` 两份逐字同形（每份约 9 行）；agent `makeUsage` / `assistantEntry`、server `stubDav` / `makeProject` 等同名族参数或语义不同，不合并；客户端 `character-detail` / `delta-create` / `proposal` 候选逐块核对后语义不同，不列为删除项 | 0–40 | 只合并逐字同形且净减为正的项；新增模块同步登记 `docs/design/build.md` |

**风险与合计估算**：上述 P1 池合计约 **410–755 行**（删除/改写后扣除表壳、import、helper 本体），低于 837 行缺口；缺口约 **82–427 行**。按决策 1，P1 实测不足时停止并单独报批一个 P3 项，不在本轮自行重开。

**本轮决策（讨论确认）**：

1. 目标口径 = A：沿用旧基线 160,730 行，补齐 **837 行**；只做 P1 无损/低风险候选池；实测不足时不自行重开 P3，停下并单独报批一个 P3 项。
2. 本轮唯一契约变更项 = **ContextMenu → antd `Dropdown`**，且采用 antd 默认菜单视觉（对齐现有 `menu-item` 几何，不覆写旧自绘外观）；同步改 `docs/ui/DESIGN.md` 的“右键菜单属自绘例外”与 Esc 残留说明；实现后整页重载浏览器核像素并验证 Esc 行为。
3. 本轮排除：`SearchableSelect` → antd `Select`、vitest globals（本轮按 HEAD 复核：421 个测试文件各 1 行 import，毛量约 421 行，取代 §5 的约 500–800 估算；代价是改显式 import 风格/类型保障）、跨层重复测试删除、公开包导出收紧、`scripts/`、注释/空行压缩。上述均已否决或需单独审批。
4. 验证口径：每卡先 `pnpm -r build`（改 shared/db/tools 后必须），再 `pnpm typecheck`、对应包测试、`pnpm lint`；UI 卡整页重载浏览器核像素；按文件清单 `git diff --numstat` 计净减，单卡净减 ≤0 或行为/视觉回归则回滚；收口卡跑全量串行 `pnpm -r --workspace-concurrency=1 test`。
5. 外部调研参考：Hermes 重构（https://nousresearch.com/refactoring-hermes-with-1393-agents ）、OpenAI 维护实验（https://developers.openai.com/blog/maintaining-software-with-the-gpt-6-family ，直接抓取受限）、antd Dropdown 文档（https://ant.design/components/dropdown ）。

**落地结果（2026-12-16）**：本轮 P1 全部完成，无逐卡回滚；`git diff --numstat b2189786..HEAD -- 'packages/*/src/**'` = **23 文件，+592 / -1,461 = 净减 869 行**（按卡：上下文菜单 179 / Dashboard 14 / practice 21 / server 大测试 helper 340 / client 大测试 helper 94 / api.test 表化 103 / 协议块表化 110 / tools helper 8）。当前 `packages/*/src` 含末行计数 = **155,876 行**（严格 `wc -l` 155,707），对照旧基线 160,730 已净减 **4,854 行（≈3.02%）**，超过 3% 目标（4,822 行）32 行；**§9/§11 的「缺口不可达」裁定被本轮实测超过**。实际超出预估区间（410–755）主要来自 T04 大测试文件重复 SSE/import 构造收编（净减 340，高于 60–100 估算）与 T01 删自绘 ContextMenu 子树（净减 179，高于 80–130 估算）。

**执行备注**：T01 浏览器实测（main、整页重载、Chrome headless）确认大纲树章行右键菜单为 antd 默认 `Dropdown`（分组标题 + 注入会话上下文 / 建立关联 / 标记推演边界 / 设为阅读进度），地点列表为同一菜单（分组标题 + 两项基础项），Esc 与外部点击均关闭菜单，建立关联打开/关闭对话框正常，无 legacy `[data-slot=context-menu-content]`。T07 实际表化 13 块（部分原块为混合块：HTTP 错误信封进表，`status/code/msg/fields` 逐字段保留，原状态/DB/文件/成功断言逐字保留在表外；oracle 全量核对 13/13 通过，另有既有 helper 补齐的 2 处增强断言：备份无项目 409 补 `code`、project-delete 两行补 `status`）。验证：`pnpm -r build` / `pnpm typecheck` / `pnpm lint` 通过；全量串行测试除 Windows 既有 `webdav.integration` 12 条 403 基线红外全部通过（desktop 单包 93/93；server 1083 通过 / 2 跳过）。
