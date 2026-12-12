export const UPDATE_PROMPT_BUTTONS = ["立即重启安装", "查看更新说明", "稍后"] as const;

export type UpdatePromptAction = "install" | "notes" | "later";

export const UPDATE_PROMPT_DEFAULT_INDEX = UPDATE_PROMPT_BUTTONS.length - 1;

export function updatePromptAction(buttonIndex: number): UpdatePromptAction {
  switch (buttonIndex) {
    case 0:
      return "install";
    case 1:
      return "notes";
    default:
      return "later";
  }
}