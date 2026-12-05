// @ts-check
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["**/node_modules/**", "**/dist/**", "**/client-dist/**"],
  },
  tseslint.configs.recommended,
  {
    // 只开 rules-of-hooks（不引 exhaustive-deps：本仓大量有意省略依赖的 effect，
    // 全量接入会把现有代码变成一次性重构；先守住「条件调用 hook」这条会静默坏页面的规则）。
    files: ["**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: { "react-hooks/rules-of-hooks": "error" },
  },
);