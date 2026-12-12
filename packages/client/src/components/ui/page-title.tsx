import type { ReactNode } from "react";
import { Typography } from "antd";

export interface PageTitleProps {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  title?: string;
}

export function PageTitle({ children, className, onClick, title }: PageTitleProps) {
  return (
    <Typography.Title level={4} className={className} onClick={onClick} title={title}>
      {children}
    </Typography.Title>
  );
}
