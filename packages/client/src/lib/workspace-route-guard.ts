// 工作区类型路由守卫（**UX 守卫**）：两个 kind 下都只可达自己的页面，跨 kind 的 hash 一律挡回落点（契约见 `docs/ui/DESIGN.md` §导航与外壳）。
// **服务端 `requireKind` 才是边界**（跨 kind 访问小说语义端点 → 400 `KIND_MISMATCH`）；这里只是不把用户送进必然报错、或与外壳错配的页面。
// 两侧都 fail-closed：练习工作区 = 允许清单（`#/` / `PRACTICE_SEGMENTS` 及其子路径 / `#/preferences`），其余重定向 `#/practice`；小说工作区 = 默认放行，只挡 `PRACTICE_SEGMENTS` 首段（重定向 `#/`）。
// **不得改成「枚举小说语义路由」的写法**——那条清单会把将来新增的小说路由漏掉；练习专属首段清单**只有 `PRACTICE_SEGMENTS` 一个常量**（两侧取同一份）。
// 判定必须在「选择渲染哪个页面之前」发生（`main.tsx` 拿返回值决定，被挡下的 hash **不挂载目标页面**），故本模块没有 hook；纯函数放 `lib/` 才测得到（client 无 jsdom）。
import type { WorkspaceKind } from "@whispering233/ai-editor-shared";
import type { Route } from "../hooks/use-route";

/** 练习专属 hash 首段（**单一定义**，顺序 = 左栏五项顺序）：练习工作区按它放行，
 * 小说工作区按下表逐段挡（`60-practice.md` §9：新增练习页要连这里一起改，不能只加页面）。 */
export const PRACTICE_SEGMENTS: readonly string[] = [
  "author",
  "works",
  "style",
  "practice",
  "free",
];

/** 练习工作区允许的 hash 首段（根路由 `#/` 由空 segments 表达，单独允许）。最后两项是**两种工作区共用的页面**（不随 kind 收窄）：设置 `#/preferences`、
 * 调试模式 `#/debug` ——fail-closed 清单，漏一个就是「练习工作区进不去那个页面」。 */
export const PRACTICE_ALLOWED_SEGMENTS: readonly string[] = [
  ...PRACTICE_SEGMENTS,
  "preferences",
  "debug",
];

/** 练习工作区的落点（被挡下的 hash 一律去这里——它唯一的页面） */
export const PRACTICE_REDIRECT_PATH = "/practice";

/** 小说工作区被挡下时的落点 = 根首页（工作区聚合入口，用户可在那里打开练习区） */
export const NOVEL_REDIRECT_PATH = "/";

/** 该路由是否需要在当前工作区类型下重定向（纯函数，供单测与 `main.tsx` 的渲染分支）：返回目标 path，或 null = 允许通行。
 * 小说侧默认放行、练习侧走允许清单（见文件头）。`kind = null`（配置未加载 / 未打开工作区）时**不判定**——这一帧由首帧落点（`useEnterLastBook`）负责。 */
export function workspaceRedirectPath(kind: WorkspaceKind | null, route: Route): string | null {
  if (kind === null) return null;
  const first = route.segments[0];
  if (kind === "practice") {
    if (first === undefined || PRACTICE_ALLOWED_SEGMENTS.includes(first)) return null;
    return PRACTICE_REDIRECT_PATH;
  }
  return first !== undefined && PRACTICE_SEGMENTS.includes(first) ? NOVEL_REDIRECT_PATH : null;
}
