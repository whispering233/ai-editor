export function canCloseConfirm(submitting: boolean, next: boolean): boolean {
  if (next) return false;
  return !submitting;
}