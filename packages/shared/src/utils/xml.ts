// XML 文本安全与 W3C 时间戳（唯一实现点）：EPUB / DOCX 等 OOXML 文本条目共用。
// 纯函数、无 Node 内置、无第三方依赖——shared 会进客户端包。

/** XML 1.0 非法控制字符（转义救不了，必须先剔除） */
const XML_ILLEGAL_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g;

/** XML 文本 / 属性转义（先剔除非法控制字符，再做实体替换） */
export function escapeXml(value: string): string {
  return value
    .replace(XML_ILLEGAL_CONTROL, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * ISO 时间 → W3C 时间戳（秒级 UTC，无毫秒）：`CCYY-MM-DDThh:mm:ssZ`。
 * 坏值回落 epoch，不抛错（导出不应因一条脏时间戳失败）。
 */
export function toW3cDateStamp(value: string): string {
  const date = new Date(value);
  const iso = Number.isNaN(date.getTime()) ? new Date(0).toISOString() : date.toISOString();
  return iso.replace(/\.\d{3}Z$/, "Z");
}
