import { EmptyState } from "./empty-state";

export function NoProjectEmpty({ message }: { message: string }) {
  return (
    <EmptyState
      padding="sm"
      action={
        <a href="#/" className="text-sm text-muted-foreground underline hover:text-foreground">
          回到首页打开或创建书籍
        </a>
      }
    >
      {message}
    </EmptyState>
  );
}
