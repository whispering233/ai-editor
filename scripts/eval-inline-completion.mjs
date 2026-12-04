#!/usr/bin/env node
// 章正文行内补全的离线评测脚本（页面：docs/design/90-inline-completion.md §9）
//
// 两段式：
//   1) `--capture`：从**已打开的书**取 12 处「段末光标」快照（正文前缀 + 章 id）。
//      快照含正文，**永不入库** —— 默认落 `test-project/`（已在 .gitignore）。
//   2) `--run`：对每个快照发一次补全请求，记录首字延迟 / 总耗时 / 输出字数，产出 markdown 表头。
//
// 用法（服务需先跑起来且已打开目标书，端口默认 3459）：
//   node scripts/eval-inline-completion.mjs --capture [--base http://127.0.0.1:3459] [--samples 12]
//   node scripts/eval-inline-completion.mjs --run     [--base ...] [--out docs/research/....md]
//
// 已知边界（不是缺陷）：**C 臂（带只读工具）当前跑不了**——它需要服务端一个「补全也带只读工具」的
// 开发期开关，而产品面没有这个开关（Q4 裁决：C 臂只活在评测里，先不暴露）。脚本遇到 `--arm c` 会
// 明确报错并指向 backlog 的候选卡，不静默退化成 B 臂。

import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const valueOf = (flag, fallback) => {
  const index = args.indexOf(flag);
  return index === -1 ? fallback : args[index + 1];
};

// 开发服务通常落在 3500（共享常量是首选端口，被占用时会顺延）⇒ 显式传 --base 更稳
const BASE = valueOf("--base", "http://127.0.0.1:3500");
const SAMPLES_PATH = join("test-project", "eval-completion-samples.json");
const OUT_PATH = valueOf("--out", "docs/research/11-inline-completion.md");
const SAMPLE_COUNT = Number(valueOf("--samples", "12"));
const ARM = valueOf("--arm", "b");
/** 单次请求的超时（补全正常应在数秒内出首字） */
const TIMEOUT_MS = 60_000;

async function api(path, init) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}: ${await res.text()}`);
  // 服务端统一信封 { success, data }：脚本只关心 data，别把信封当业务字段
  const body = await res.json();
  return body?.data ?? body;
}

/** 大纲里按阅读序取章（只要章；卷/场景跳过） */
function chaptersInOrder(node, out = []) {
  if (node.type === "chapter") out.push(node);
  for (const child of node.children ?? []) chaptersInOrder(child, out);
  return out;
}

/** 块 JSON → 纯文本（每块一行；块内联文本递归取 `type: "text"` 节点） */
function plainTextOf(rawContent) {
  let blocks;
  try {
    blocks = JSON.parse(rawContent);
  } catch {
    return "";
  }
  const inlineText = (block) => {
    let out = "";
    const walk = (node) => {
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (!node || typeof node !== "object") return;
      if (node.type === "text" && typeof node.text === "string") out += node.text;
      if (Array.isArray(node.content)) walk(node.content);
    };
    walk(block.content ?? []);
    return out;
  };
  return blocks
    .map(inlineText)
    .filter((line) => line.trim() !== "")
    .join("\n\n");
}

/** 把章正文切成「段末」候选：保留到段号 + 段尾位置，样本 = 该段之前的全部文本 */
function cutSample(fullText) {
  const paragraphs = fullText.split(/\n+/).filter((p) => p.trim() !== "");
  if (paragraphs.length < 2) return null;
  // 取中间偏后的一段作光标（前面要有足够上下文，后面留文章给模型写）
  const index = Math.max(1, Math.floor(paragraphs.length * 0.75));
  return paragraphs.slice(0, index).join("\n\n");
}

async function capture() {
  const config = await api("/project/config");
  const outline = await api("/outline");
  // 大纲根是 `{type:"root", children:[卷…]}`；也兼容直接给 children 数组的形态
  const root = outline.tree ?? outline;
  const chapters = Array.isArray(root) ? root.flatMap((node) => chaptersInOrder(node)) : chaptersInOrder(root);
  const picked = [];
  for (const chapter of chapters) {
    if (picked.length >= SAMPLE_COUNT) break;
    const doc = await api(`/manuscript/${encodeURIComponent(chapter.id)}`);
    const before = cutSample(plainTextOf(doc.content ?? ""));
    if (before === null) continue;
    picked.push({ chapter_id: chapter.id, title: chapter.title, before_cursor: before });
  }
  if (picked.length === 0) throw new Error("没有取到样本：这本书的章都太短，或还没写正文");
  mkdirSync(dirname(SAMPLES_PATH), { recursive: true });
  writeFileSync(SAMPLES_PATH, JSON.stringify({ project: config.name ?? config.id, samples: picked }, null, 2));
  console.log(`已取 ${picked.length} 个样本 → ${SAMPLES_PATH}（含正文，勿入库）`);
}

/** 解析 SSE：返回首字延迟、总耗时、正文 */
async function runOne(sample) {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let firstTokenAt = null;
  let text = "";
  try {
    const res = await fetch(`${BASE}/api/v1/chat`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "接着写",
        context: { completion: { chapter_id: sample.chapter_id, before_cursor: sample.before_cursor } },
      }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index;
      while ((index = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        const event = block.match(/^event: (.+)$/m)?.[1];
        const dataLine = block.match(/^data: (.+)$/m)?.[1];
        if (event !== "message_update" || dataLine === undefined) continue;
        const update = JSON.parse(dataLine)?.assistantMessageEvent;
        if (update?.type !== "text_delta" || typeof update.delta !== "string") continue;
        if (firstTokenAt === null) firstTokenAt = Date.now();
        text += update.delta;
      }
    }
  } finally {
    clearTimeout(timer);
  }
  return { firstTokenMs: firstTokenAt === null ? null : firstTokenAt - startedAt, totalMs: Date.now() - startedAt, text };
}

const PARAGRAPH_BREAK = /\n/;
/** 自动判据：跨段 / 超限 / 复述光标前尾部 / 可见长度 */
function judge(sample, text, limit) {
  const crossesParagraph = PARAGRAPH_BREAK.test(text);
  const overLimit = text.length > limit;
  const prefixTail = sample.before_cursor.slice(-12);
  const repeatsTail = prefixTail !== "" && text.startsWith(prefixTail);
  return { crossesParagraph, overLimit, repeatsTail, length: text.length };
}

async function run() {
  if (ARM === "c") {
    throw new Error(
      "C 臂（补全也带只读工具）跑不了：它需要服务端一个开发期开关，产品面没有（见 docs/design/backlog.md 的候选卡）。先跑 --arm b。",
    );
  }
  if (!existsSync(SAMPLES_PATH)) throw new Error(`没有样本文件：先跑 --capture（期望 ${SAMPLES_PATH}）`);
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(SAMPLES_PATH, "utf8"));
  } catch (err) {
    throw new Error(`样本文件不是合法 JSON：${SAMPLES_PATH}（${err instanceof Error ? err.message : String(err)}）`);
  }
  const { samples } = parsed;
  const limit = 240; // = shared MAX_INLINE_SUGGESTION_CHARS（脚本独立跑，不引 client 包）
  const rows = [];
  for (const [index, sample] of samples.entries()) {
    const result = await runOne(sample);
    const verdict = judge(sample, result.text, limit);
    rows.push({ index: index + 1, title: sample.title, ...result, ...verdict });
    console.log(
      `#${index + 1} ${sample.title} · 首字 ${result.firstTokenMs ?? "—"}ms · 总 ${result.totalMs}ms · ${verdict.length} 字` +
        `${verdict.crossesParagraph ? " · 跨段!" : ""}${verdict.repeatsTail ? " · 复述!" : ""}`,
    );
  }
  const table = [
    "| # | 章 | 首字延迟 | 总耗时 | 输出字数 | 跨段 | 超限 | 复述光标前尾部 |",
    "| :-- | :--- | ---: | ---: | ---: | :-- | :-- | :-- |",
    ...rows.map(
      (row) =>
        `| ${row.index} | ${row.title} | ${row.firstTokenMs ?? "—"} ms | ${row.totalMs} ms | ${row.length} | ${row.crossesParagraph ? "✗" : "✓"} | ${row.overLimit ? "✗" : "✓"} | ${row.repeatsTail ? "✗" : "✓"} |`,
    ),
  ].join("\n");
  console.log(`\n${table}\n`);
  const target = OUT_PATH;
  if (existsSync(target)) {
    console.log(`表已生成；请手工并入 ${target} §2（脚本不自动改写文档，避免冲掉人工结论）`);
  } else {
    console.log(`表已生成；目标文档不存在：${target}`);
  }
}

try {
  if (has("--capture")) await capture();
  else if (has("--run")) await run();
  else {
    console.log("用法：--capture（取样本）或 --run（跑评测）；详见文件头注释");
    process.exitCode = 1;
  }
} catch (err) {
  console.error(`评测失败：${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
