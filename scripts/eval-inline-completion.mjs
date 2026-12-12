#!/usr/bin/env node

import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";

const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const valueOf = (flag, fallback) => {
  const index = args.indexOf(flag);
  return index === -1 ? fallback : args[index + 1];
};

const BASE = valueOf("--base", "http://127.0.0.1:3500");
const SAMPLES_PATH = join("test-project", "eval-completion-samples.json");
const SAMPLE_COUNT = Number(valueOf("--samples", "12"));
const ARM = valueOf("--arm", "b");
const TIMEOUT_MS = 60_000;

async function api(path, init) {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}: ${await res.text()}`);
  const body = await res.json();
  return body?.data ?? body;
}

function chaptersInOrder(node, out = []) {
  if (node.type === "chapter") out.push(node);
  for (const child of node.children ?? []) chaptersInOrder(child, out);
  return out;
}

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

function cutSample(fullText) {
  const paragraphs = fullText.split(/\n+/).filter((p) => p.trim() !== "");
  if (paragraphs.length < 2) return null;
  const index = Math.max(1, Math.floor(paragraphs.length * 0.75));
  return paragraphs.slice(0, index).join("\n\n");
}

async function capture() {
  const config = await api("/project/config");
  const outline = await api("/outline");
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
      "C 臂（补全也带只读工具）跑不了：它需要服务端一个开发期开关，产品面没有（C 臂未立项，理由与数据见 docs/research/11-inline-completion.md）。先跑 --arm b。",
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
  const limit = 240;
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
  console.log("表已生成；请手工并入 docs/research/11-inline-completion.md §2（脚本不改文档，避免冲掉人工结论）");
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
