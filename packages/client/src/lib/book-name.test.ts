import { describe, expect, it } from "vitest";
import { validateBookName } from "./book-name";

describe("validateBookName（书名校验——防路径逃逸 + 非空）", () => {
  it.each<[string, string[], string | null]>([
    ["合法书名 → null（含首尾空白自动 trim）", ["我的小说", "  修仙之路  "], null],
    ["空 / 纯空白 → 请输入书名", ["", "   "], "请输入书名"],
    ["路径分隔符 / 或 \\ → 拒绝（buildWorkspacePath 拼目录名，防逃出工作区目录）", ["a/b", "a\\b"], "书名不能包含 /、\\ 或为 . / .."],
    ["纯点段（. / .. / ...）→ 拒绝", ["..", "..."], "书名不能包含 /、\\ 或为 . / .."],
    ["控制字符（U+0000-U+001F）→ 拒绝", ["a\u0000b", "a\u001fb"], "书名不能包含 /、\\ 或为 . / .."],
    ["含分隔符但 trim 后不改变判断（前后空白不误判）", [" 小说/续  "], "书名不能包含 /、\\ 或为 . / .."],
  ])("%s", (_title, inputs, expected) => {
    for (const input of inputs) expect(validateBookName(input)).toBe(expected);
  });
});
