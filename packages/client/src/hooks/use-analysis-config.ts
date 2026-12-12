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
  projectId: string | null;
  value: AnalysisBookConfig;
}

export interface AnalysisConfigSession {
  display: AnalysisDisplayConfig;
  book: AnalysisBookConfig;
  setDisplay: (patch: Partial<AnalysisDisplayConfig>) => void;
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
