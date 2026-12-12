import type { CloudStatus } from "@whispering233/ai-editor-shared";

export interface CloudConfigForm {
  url: string;
  username: string;
  password: string;
  device: string;
}

export const EMPTY_CLOUD_CONFIG_FORM: CloudConfigForm = { url: "", username: "", password: "", device: "" };

export function cloudConfigFormFrom(status: CloudStatus | null): CloudConfigForm {
  if (status === null) return { ...EMPTY_CLOUD_CONFIG_FORM };
  return {
    url: status.url ?? "",
    username: status.username ?? "",
    password: "",
    device: status.deviceConfigured ? status.device : "",
  };
}

export function isCredentialHalfFilled(form: CloudConfigForm): boolean {
  const hasUrl = form.url.trim() !== "";
  const hasUsername = form.username.trim() !== "";
  return hasUrl !== hasUsername;
}

export function buildCloudConfigPatch(form: CloudConfigForm): {
  url: string;
  username: string;
  password?: string;
  device: string;
} {
  const url = form.url.trim();
  const username = form.username.trim();
  const password = form.password;
  const credentialsComplete = url !== "" && username !== "";
  const passwordProvided = password.trim() !== "";
  return {
    url,
    username,
    device: form.device.trim(),
    ...(passwordProvided && credentialsComplete ? { password } : {}),
  };
}

export function isCloudConfigDirty(form: CloudConfigForm, status: CloudStatus | null): boolean {
  if (status === null) {
    return (
      form.url.trim() !== "" ||
      form.username.trim() !== "" ||
      form.password.trim() !== "" ||
      form.device.trim() !== ""
    );
  }
  return (
    form.url.trim() !== (status.url ?? "") ||
    form.username.trim() !== (status.username ?? "") ||
    form.device.trim() !== (status.deviceConfigured ? status.device : "") ||
    form.password.trim() !== ""
  );
}
