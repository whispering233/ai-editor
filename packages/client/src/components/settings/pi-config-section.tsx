import { ConfigFileEditor } from "./config-file-editor";
import { ModelsProvidersPanel } from "./models-providers-panel";
import { PiDirPanel } from "./pi-dir-panel";
import { RuntimeParamsPanel } from "./runtime-params-panel";
import { SearchKeyPanel } from "./search-key-panel";

export function PiConfigSection() {
  return (
    <div className="flex flex-col gap-3">
      <PiDirPanel />
      <SearchKeyPanel />
      <ModelsProvidersPanel />
      <RuntimeParamsPanel />
      <ConfigFileEditor />
    </div>
  );
}