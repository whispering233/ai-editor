// 应用级错误边界：防止渲染异常导致整页白屏——无 ErrorBoundary 时 React 渲染异常会卸载整棵组件树（#root 清空）。
// 异常时展示可恢复的错误卡（错误信息 + 重新加载 / 回到首页），而不是无提示白屏。
// 实现约束：**必须是 class 组件**（React 对函数组件无 componentDidCatch）；样式用 token 类（禁止硬编码色类）。
import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "antd";
import { ExclamationCircleFilled, UndoOutlined } from "@ant-design/icons";

interface Props {
  children: ReactNode;
}

interface State {
  /** 渲染异常信息（null = 无异常） */
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // 异常上抛给全局（浏览器控制台可见原始堆栈，便于排查），UI 侧由本组件承接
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
                // 回到首页：重置 hash 后 reload 完整恢复（仅重置 hash 可能仍落在异常路由上）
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
