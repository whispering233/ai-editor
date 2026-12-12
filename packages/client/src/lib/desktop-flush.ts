export async function flushSucceeded(save: Promise<void | boolean> | null): Promise<boolean> {
  if (save === null) return true;
  try {
    return (await save) !== false;
  } catch {
    return false;
  }
}