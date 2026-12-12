import { defaultDeviceName } from "../device-name.js";
import { configuredDeviceName } from "./state.js";

export function currentDeviceName(): string {
  return configuredDeviceName() ?? defaultDeviceName();
}
