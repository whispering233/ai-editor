import type { ComponentProps, ReactNode } from "react";
import { PanelHeader } from "@/components/ui/panel-header";

type DetailPaneProps = Omit<ComponentProps<typeof PanelHeader>, "title" | "meta"> & {
  children: ReactNode;
};

export function DetailPane({ children, ...header }: DetailPaneProps) {
  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <PanelHeader className="-mx-6" insetClassName="px-6" title="详情" {...header} />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
    </section>
  );
}
