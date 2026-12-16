import { useState } from "react";
import { ApiError } from "../lib/api";

type ErrorMapper = (err: unknown) => string;

export function useDialogSubmit(
  fallback: string,
  mapError: ErrorMapper = (err) => (err instanceof ApiError ? err.message : fallback),
) {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  async function run<T>(task: () => Promise<T>): Promise<T | false> {
    setSubmitting(true);
    setError(null);
    try {
      return await task();
    } catch (err) {
      setError(mapError(err));
      return false;
    } finally {
      setSubmitting(false);
    }
  }
  return { error, setError, submitting, run };
}
