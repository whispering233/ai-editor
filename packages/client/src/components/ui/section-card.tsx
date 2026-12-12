import type { ReactNode } from "react";
import { Card, Typography } from "antd";

export interface SectionCardProps {
  title?: ReactNode;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function SectionCard({ title, action, className, children }: SectionCardProps) {
  return (
    <Card className={className}>
      {title !== undefined && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <Typography.Title level={5}>{title}</Typography.Title>
          {action}
        </div>
      )}
      {children}
    </Card>
  );
}
