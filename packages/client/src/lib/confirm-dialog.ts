export function canCloseConfirm(submitting: boolean, next: boolean): boolean {
  if (next) return false;
  return !submitting;
}

export function reloadDiscardConfirm(subject: string, title = "重新读取会丢弃未保存的修改") {
  return { title, description: `${subject}，重新读取后这些修改会丢失。`, danger: true };
}
