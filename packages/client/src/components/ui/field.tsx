import type { ReactNode } from "react";

export interface FieldProps {
  label: ReactNode;
  id: string | null;
  className?: string;
  children: ReactNode;
}

export function Field({ label, id, className, children }: FieldProps) {
  return (
    <div className={className}>
      <label htmlFor={id ?? undefined} className="mb-1 block text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}