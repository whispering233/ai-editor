// 设置页「高级」tab 的内容壳：pi 配置目录 + 联网搜索 key + 自定义模型 + 运行参数 + 本机配置文件编辑器
// （顺序见 docs/ui/DESIGN.md「tab-advanced」）。独立成组件是为了新增面板不必再改页面壳（页面壳只负责 tab 表）。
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