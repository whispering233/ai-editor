export function validateBookName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed === "") return "请输入书名";
  if (/[\\/]|^\.+$|[\u0000-\u001f]/.test(trimmed)) return "书名不能包含 /、\\ 或为 . / ..";
  return null;
}
