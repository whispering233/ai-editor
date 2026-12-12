import { startServer } from "../index.js";
import type { ServerHandle } from "../index.js";
import type { TestBook } from "./book.js";
import { onCleanup } from "./lifecycle.js";

export async function bootTestServer(book: TestBook): Promise<ServerHandle> {
  const handle = await startServer(book.root, { port: 0 });
  onCleanup(async () => {
    await handle.close();
  });
  return handle;
}
