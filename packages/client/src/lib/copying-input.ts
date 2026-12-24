import { isEffectiveChar } from "./copying";

export interface CopyInputPolicy {
  composing: boolean;
  suppressCompositionInput: boolean;
}

export const INITIAL_COPY_INPUT_POLICY: CopyInputPolicy = {
  composing: false,
  suppressCompositionInput: false,
};

export type CopyInputAction =
  | { kind: "none" }
  | { kind: "type"; text: string }
  | { kind: "backspace" }
  | { kind: "block" };

export interface CopyInputEventLike {
  inputType: string;
  data: string | null;
  isComposing: boolean;
}

export interface CopyKeyEventLike {
  key: string;
  isComposing: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey?: boolean;
  keyCode?: number;
}

export interface CopyInputPolicyResult {
  policy: CopyInputPolicy;
  action: CopyInputAction;
}

const NO_ACTION: CopyInputAction = { kind: "none" };
const BLOCK_ACTION: CopyInputAction = { kind: "block" };

const BLOCKED_INPUT_TYPES = new Set([
  "insertReplacementText",
  "insertLineBreak",
  "insertParagraph",
  "insertTab",
  "deleteByCut",
  "deleteByDrag",
  "deleteContentForward",
  "deleteWordBackward",
  "deleteWordForward",
  "deleteSoftLineBackward",
  "deleteSoftLineForward",
  "deleteHardLineBackward",
  "deleteHardLineForward",
  "deleteEntireSoftLine",
  "historyUndo",
  "historyRedo",
]);

const BLOCKED_KEY_NAMES = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  "Delete",
  "Insert",
  "Enter",
]);

const BLOCKED_SHORTCUT_KEYS = new Set(["a", "x", "y", "z", "v"]);

function hasEffectiveCopyText(text: string): boolean {
  for (const ch of Array.from(text)) {
    if (isEffectiveChar(ch)) return true;
  }
  return false;
}

export function isBlockedCopyInputType(inputType: string): boolean {
  if (inputType.startsWith("insertFrom")) return true;
  return BLOCKED_INPUT_TYPES.has(inputType);
}

export function isImeCopyKeyEvent(key: CopyKeyEventLike): boolean {
  return key.isComposing || key.keyCode === 229 || key.key === "Process";
}

export function copyCompositionStart(): CopyInputPolicy {
  return { composing: true, suppressCompositionInput: false };
}

export function copyCompositionEnd(data: string): CopyInputPolicyResult {
  return {
    policy: { composing: false, suppressCompositionInput: true },
    action: hasEffectiveCopyText(data) ? { kind: "type", text: data } : NO_ACTION,
  };
}

export function clearCopyCompositionSuppression(policy: CopyInputPolicy): CopyInputPolicy {
  if (!policy.suppressCompositionInput) return policy;
  return { ...policy, suppressCompositionInput: false };
}

export function copyInputEvent(
  policy: CopyInputPolicy,
  input: CopyInputEventLike,
): CopyInputPolicyResult {
  if (policy.composing || input.isComposing) return { policy, action: NO_ACTION };
  if (policy.suppressCompositionInput) {
    return { policy: { ...policy, suppressCompositionInput: false }, action: NO_ACTION };
  }
  if (isBlockedCopyInputType(input.inputType)) return { policy, action: NO_ACTION };
  if (input.inputType === "insertCompositionText") return { policy, action: NO_ACTION };
  if (input.inputType === "deleteContentBackward") return { policy, action: NO_ACTION };
  if (input.inputType === "insertText" || input.inputType === "") {
    const text = input.data ?? "";
    if (!hasEffectiveCopyText(text)) return { policy, action: NO_ACTION };
    return { policy, action: { kind: "type", text } };
  }
  return { policy, action: NO_ACTION };
}

export function copyKeyDownEvent(
  policy: CopyInputPolicy,
  key: CopyKeyEventLike,
): CopyInputPolicyResult {
  if (policy.composing || isImeCopyKeyEvent(key)) return { policy, action: NO_ACTION };
  if (key.key === "Backspace") {
    const plain = !key.ctrlKey && !key.metaKey && !key.altKey && key.shiftKey !== true;
    return { policy, action: plain ? { kind: "backspace" } : BLOCK_ACTION };
  }
  if (BLOCKED_KEY_NAMES.has(key.key)) return { policy, action: BLOCK_ACTION };
  const lower = key.key.toLowerCase();
  if ((key.ctrlKey || key.metaKey) && BLOCKED_SHORTCUT_KEYS.has(lower)) {
    return { policy, action: BLOCK_ACTION };
  }
  if (key.key.length === 1 && /\s/.test(key.key)) return { policy, action: BLOCK_ACTION };
  return { policy, action: NO_ACTION };
}
