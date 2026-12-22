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
  | { kind: "backspace" };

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
}

export interface CopyInputPolicyResult {
  policy: CopyInputPolicy;
  action: CopyInputAction;
}

const NO_ACTION: CopyInputAction = { kind: "none" };

export function isBlockedCopyInputType(inputType: string): boolean {
  return inputType.startsWith("insertFrom") || inputType === "insertReplacementText";
}

export function copyCompositionStart(): CopyInputPolicy {
  return { composing: true, suppressCompositionInput: false };
}

export function copyCompositionEnd(data: string): CopyInputPolicyResult {
  return {
    policy: { composing: false, suppressCompositionInput: true },
    action: data === "" ? NO_ACTION : { kind: "type", text: data },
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
    return { policy, action: text === "" ? NO_ACTION : { kind: "type", text } };
  }
  return { policy, action: NO_ACTION };
}

export function copyKeyDownEvent(
  policy: CopyInputPolicy,
  key: CopyKeyEventLike,
): CopyInputPolicyResult {
  if (policy.composing || key.isComposing) return { policy, action: NO_ACTION };
  if (key.key === "Backspace" && !key.ctrlKey && !key.metaKey && !key.altKey) {
    return { policy, action: { kind: "backspace" } };
  }
  return { policy, action: NO_ACTION };
}
