import { Button } from "antd";
import { EmptyState } from "@/components/ui/empty-state";
import { navigate } from "@/hooks/use-route";

export function ManuscriptMissing() {
  return (
    <section>
      <EmptyState
        padding="lg"
        action={
          <div className="flex justify-center gap-2">
            <Button href="#/trash">去回收站</Button>
            <Button onClick={() => navigate("/outline")}>返回大纲</Button>
          </div>
        }
      >
        该章不存在或已被删除
      </EmptyState>
    </section>
  );
}

export function ManuscriptLoadFailure({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <section>
      <EmptyState
        padding="lg"
        action={<Button onClick={onRetry}>重试</Button>}
      >
        正文加载失败
        <span className="mt-1 block text-xs text-muted-foreground/70">{message}</span>
      </EmptyState>
    </section>
  );
}
