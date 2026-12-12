import { useEffect, useState } from "react";
import {
  defaultWritingGoalPreference,
  isValidWritingGoal,
  parseWritingGoalPreference,
  writingGoalStorageKey,
  type WritingGoalPreference,
} from "../lib/writing-goal";

interface GoalState {
  projectId: string | null;
  preference: WritingGoalPreference;
}

function readStored(projectId: string | null): WritingGoalPreference {
  const key = writingGoalStorageKey(projectId);
  if (key === null) return defaultWritingGoalPreference();
  try {
    return parseWritingGoalPreference(window.localStorage.getItem(key));
  } catch {
    return defaultWritingGoalPreference();
  }
}

const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notify(): void {
  for (const listener of listeners) listener();
}

function writeStored(projectId: string | null, preference: WritingGoalPreference): void {
  const key = writingGoalStorageKey(projectId);
  if (key === null) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(preference));
  } catch (error) {
    void error;
  }
}

export interface WritingGoalSession {
  preference: WritingGoalPreference;
  setGoal: (goal: number) => void;
  setEnabled: (enabled: boolean) => void;
  setWritingDays: (days: number[]) => void;
}

export function useWritingGoal(projectId: string | null): WritingGoalSession {
  const [state, setState] = useState<GoalState>(() => ({
    projectId,
    preference: readStored(projectId),
  }));

  if (state.projectId !== projectId) {
    setState({ projectId, preference: readStored(projectId) });
  }

  useEffect(
    () =>
      subscribe(() => {
        setState({ projectId, preference: readStored(projectId) });
      }),
    [projectId],
  );

  const update = (patch: Partial<WritingGoalPreference>): void => {
    const next = parseWritingGoalPreference(
      JSON.stringify({ ...readStored(projectId), ...patch }),
    );
    setState({ projectId, preference: next });
    writeStored(projectId, next);
    notify();
  };

  return {
    preference: state.preference,
    setGoal: (goal) => {
      if (!isValidWritingGoal(goal)) return;
      update({ goal });
    },
    setEnabled: (enabled) => update({ enabled }),
    setWritingDays: (writingDays) => update({ writingDays }),
  };
}
