import { hostname } from "node:os";
import { deviceNameFromHostname } from "@whispering233/ai-editor-shared";

export function defaultDeviceName(): string {
  return deviceNameFromHostname(hostname());
}
