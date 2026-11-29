// 小说分析配置的读写（口径 = docs/design/80-text-analysis.md §5.3，key 形状 = docs/design/config.md）
//
// 存储哲学同其他展示偏好 hook（use-writing-goal / use-outline-rail）：纯本机偏好，
// 不进 data.db / 备份 / 导出 / 云端。两组参数**作用域不同**：
// - 显示参数（候选数 / 字号档 / 画布高）全局一份；
// - 口径参数（关键词三门槛 / 专有词豁免 / 两张词表）按书一份，换书即重读。
//
// 本 hook 只做「读写 + 归一」：夹逼、词表归一、缺省回落全部在 `lib/analysis-config.ts`，
// 有分支的逻辑不搬到这里（本仓无 jsdom，hooks 不做组件测试）。
import { useState } from "react";
import {
  defaultAnalysisBook,
  defaultAnalysisDisplay,
  loadAnalysisBook,
  loadAnalysisDisplay,
  resetAnalysisBook,
  resetAnalysisDisplay,
  sanitizeBook,
  sanitizeDisplay,
  saveAnalysisBook,
  saveAnalysisDisplay,
  type AnalysisBookConfig,
  type AnalysisDisplayConfig,
} from "../lib/analysis-config";

interface BookState {
  /** 该状态归属的项目 id（null = 未打开项目）；与入参不一致时在渲染期重读 */
  projectId: string | null;
  value: AnalysisBookConfig;
}

export interface AnalysisConfigSession {
  display: AnalysisDisplayConfig;
  book: AnalysisBookConfig;
  /** 显示参数：改完立即重排词云（不发请求） */
  setDisplay: (patch: Partial<AnalysisDisplayConfig>) => void;
  /** 口径参数：改完由页面防抖后重算一次端点 */
  setBook: (patch: Partial<AnalysisBookConfig>) => void;
  resetDisplay: () => void;
  resetBook: () => void;
  resetAll: () => void;
}

export function useAnalysisConfig(projectId: string | null): AnalysisConfigSession {
  const [display, setDisplayState] = useState<AnalysisDisplayConfig>(() => loadAnalysisDisplay());
  const [bookState, setBookState] = useState<BookState>(() => ({
    projectId,
    value: loadAnalysisBook(projectId),
  }));

  // 换书 = 换 key：渲染期重读（不用 effect，避免先渲染上一本书的口径再纠正）
  if (bookState.projectId !== projectId) {
    setBookState({ projectId, value: loadAnalysisBook(projectId) });
  }

  const setDisplay = (patch: Partial<AnalysisDisplayConfig>): void => {
    const next = sanitizeDisplay({ ...display, ...patch });
    setDisplayState(next);
    saveAnalysisDisplay(next);
  };

  const setBook = (patch: Partial<AnalysisBookConfig>): void => {
    const next = sanitizeBook({ ...bookState.value, ...patch });
    setBookState({ projectId, value: next });
    saveAnalysisBook(projectId, next);
  };

  return {
    display,
    book: bookState.value,
    setDisplay,
    setBook,
    resetDisplay: () => {
      setDisplayState(defaultAnalysisDisplay());
      resetAnalysisDisplay();
    },
    resetBook: () => {
      setBookState({ projectId, value: defaultAnalysisBook() });
      resetAnalysisBook(projectId);
    },
    resetAll: () => {
      setDisplayState(defaultAnalysisDisplay());
      resetAnalysisDisplay();
      setBookState({ projectId, value: defaultAnalysisBook() });
      resetAnalysisBook(projectId);
    },
  };
}
