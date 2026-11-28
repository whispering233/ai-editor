// 来源（参考资料 `data.url`）归一的**唯一实现**（口径见 docs/api/30-api-entity.md「来源判重」）。
// **不 import zod / 不 import Node 内置**：纯函数，客户端可安全经 shared 根入口打包。

/**
 * 来源归一：`trim` → 去 `#fragment` → 去尾部 `/`（**顺序固定**）。
 *
 * 顺序不能换：必须先剥片段再去尾斜杠——`https://a.com/x/#c` 的尾斜杠并不在字符串末尾（末尾是
 * 片段），先剥尾斜杠剥不到它，归一出 `https://a.com/x/`，与 `https://a.com/x` 不等价。
 * 不归一协议、不剥 `utm_*`。
 * 非字符串 / 去空白后为空 → 空串（= 无来源，调用方据此判定「不带 url」）。
 *
 * 用途（三处共用）：列表 `url` 筛选、客户端一键落库判重、AI 提案查重——比对的两侧都过本函数。
 */
export function normalizeSourceUrl(input: unknown): string {
  if (typeof input !== "string") return "";
  const trimmed = input.trim();
  if (trimmed === "") return "";
  const hashIndex = trimmed.indexOf("#");
  const withoutFragment = hashIndex === -1 ? trimmed : trimmed.slice(0, hashIndex);
  const withoutTrailingSlash = withoutFragment.replace(/\/+$/, "");
  // 只剥「路径末尾」的斜杠：`https://` 这类只剩协议分隔符的输入不许被剥成 `https:`
  return withoutTrailingSlash.endsWith(":") ? withoutFragment : withoutTrailingSlash;
}