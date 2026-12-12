import type { ConfigFileName } from "@whispering233/ai-editor-shared/schemas";

export interface ConfigFileEntry {
  name: ConfigFileName;
  label: string;
  hint: string;
}

export const CONFIG_FILE_ENTRIES: readonly ConfigFileEntry[] = [
  {
    name: "auth.json",
    label: "凭据",
    hint: "各 provider 的 API key / 订阅凭据（一家一条；值可以是字面 key、$ENV_VAR 或 !命令）。与「AI 模型」页的录入框写的是同一份文件。",
  },
  {
    name: "models.json",
    label: "自定义模型",
    hint: "自定义 provider 与模型覆盖（baseUrl、模型元数据）。允许 // 注释与尾逗号（与 pi 的读取口径一致）。与上方「自定义模型」表单写同一份文件：先保存 JSON 再回来用表单。",
  },
  {
    name: "settings.json",
    label: "运行参数",
    hint: "激活模型、可见模型作用域、重试 / 压缩 / 思考预算、出站代理。必须是严格 JSON（不支持注释）。重试 / 压缩 / 空闲超时三个键的屏幕表单在上方「运行参数」卡，这里只写其余字段。",
  },
  {
    name: "search.json",
    label: "搜索凭据",
    hint: "联网检索 / 网页抓取的 API key（只接受 { \"apiKey\": \"...\" }）。搜索目前只接入 DeepSeek，与对话 key 是两份独立配置。",
  },
] as const;

export function configFileEntry(name: string): ConfigFileEntry | undefined {
  return CONFIG_FILE_ENTRIES.find((entry) => entry.name === name);
}