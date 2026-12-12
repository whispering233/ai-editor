export function normalizeSourceUrl(input: unknown): string {
  if (typeof input !== "string") return "";
  const trimmed = input.trim();
  if (trimmed === "") return "";
  const hashIndex = trimmed.indexOf("#");
  const withoutFragment = hashIndex === -1 ? trimmed : trimmed.slice(0, hashIndex);
  const withoutTrailingSlash = withoutFragment.replace(/\/+$/, "");
  return withoutTrailingSlash.endsWith(":") ? withoutFragment : withoutTrailingSlash;
}