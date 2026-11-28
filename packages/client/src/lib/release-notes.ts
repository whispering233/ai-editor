// 「关于」页的更新要点（构建期注入，`docs/design/50-desktop.md` §4.2「内容通道」）。
//
// 数据链：仓库根 `CHANGELOG.md` →（构建期）shared `extractReleaseNotes` → `define __RELEASE_NOTES__`。
// 运行时**零解析、零请求**：这里只把注入值读出来，并给「默认展开哪个版本」这条纯判定。
import { type ReleaseNoteEntry, isCurrentVersion } from "@whispering233/ai-editor-shared";

/**
 * 构建期注入的最近若干版要点（顺序 = CHANGELOG 文档顺序，新在前）。
 *
 * `typeof` 守卫不是防御性编程：`__RELEASE_NOTES__` 是构建期符号，在「没走 vite 的 node 脚本」或
 * 旧产物里并不存在，而 `typeof 未声明标识符` 是唯一不会抛错的探测方式（裸引用会 ReferenceError）。
 */
export const RELEASE_NOTES: ReleaseNoteEntry[] =
  typeof __RELEASE_NOTES__ === "undefined" ? [] : __RELEASE_NOTES__;

/**
 * 默认展开哪个版本：当前已装版本；**匹配不到就展开第一条**。
 *
 * 为什么要有回落：desktop 的版本可能比 CHANGELOG 新（改版本号但还没写条目），或者拿不到 appVersion
 * （浏览器形态没有这个入口，但组件本身要能独立渲染）。全折叠的列表看起来像「这一页什么都没写」。
 *
 * @param notes `RELEASE_NOTES` 或测试 fixture
 * @param appVersion 裸 semver（`AboutInfo.appVersion`）；未知传 `null`
 */
export function initiallyExpandedVersion(notes: ReleaseNoteEntry[], appVersion: string | null): string | null {
  const current = appVersion === null ? undefined : notes.find((entry) => isCurrentVersion(entry, appVersion));
  return current?.version ?? notes[0]?.version ?? null;
}