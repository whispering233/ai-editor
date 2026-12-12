import { readFile, rm, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";

const packageJsonPath = join(process.cwd(), "package.json");
const backupPath = join(process.cwd(), ".package.json.publish-backup");

async function writeAtomic(path, content) {
  const tempPath = `${path}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tempPath, content, "utf-8");
  await rename(tempPath, path);
}

async function main() {
  try {
    const original = await readFile(backupPath, "utf-8");
    await writeAtomic(packageJsonPath, original);
    await rm(backupPath, { force: true });
    process.stderr.write("[postpack] package.json 已恢复\n");
  } catch {
  }
}

await main();
