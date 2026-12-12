import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "antd";
import { ExclamationCircleFilled, UndoOutlined } from "@ant-design/icons";

interface Props {
  children: ReactNode;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary] 渲染异常:", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    return (
      <div className="flex h-full min-h-64 flex-col items-center justify-center gap-3 p-8">
        <div className="flex flex-col items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-8 py-6 text-center">
          <ExclamationCircleFilled className="text-2xl text-destructive" />
          <p className="text-base font-medium text-foreground">界面出现异常</p>
          <p className="max-w-md text-sm text-muted-foreground">
            数据不会丢失，请重新加载页面继续写作。
          </p>
          <p className="max-w-md font-mono text-xs break-all text-destructive/80">
            {error.message || String(error)}
          </p>
          <div className="mt-2 flex gap-2">
            <Button type="primary" onClick={() => window.location.reload()}>
              <UndoOutlined className="text-base" />
              重新加载
            </Button>
            <Button
              onClick={() => {
                window.location.hash = "#/";
                window.location.reload();
              }}
            >
              回到首页
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
