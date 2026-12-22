import { StrictMode, type ReactNode, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { navigate, useHashRoute, type Route } from "./hooks/use-route";
import { useEnterLastBook } from "./hooks/use-enter-last-book";
import { workspaceRedirectPath } from "./lib/workspace-route-guard";
import { useProjectStore } from "./stores/project";
import { AppShell } from "./components/AppShell";
import { AntdProvider } from "./components/AntdProvider";
import { ErrorBoundary } from "./components/feedback/ErrorBoundary";
import Dashboard from "./pages/Dashboard";
import Outline from "./pages/Outline";
import OutlineCanvas from "./pages/OutlineCanvas";
import Deduction from "./pages/Deduction";
import EntityList from "./pages/EntityList";
import EntityDetail from "./pages/EntityDetail";
import SettingWorkbench from "./pages/SettingWorkbench";
import CharacterWorkbench from "./pages/CharacterWorkbench";
import HookPanel from "./pages/HookPanel";
import Timeline from "./pages/Timeline";
import TimelineDetail from "./pages/TimelineDetail";
import ReferenceList from "./pages/ReferenceList";
import ReferenceDetail from "./pages/ReferenceDetail";
import Reading from "./pages/Reading";
import Writing from "./pages/Writing";
import WritingStats from "./pages/WritingStats";
import TextAnalysis from "./pages/TextAnalysis";
import Diagnostics from "./pages/Diagnostics";
import AuthorIntro from "./pages/AuthorIntro";
import Works from "./pages/Works";
import StyleNotes from "./pages/StyleNotes";
import Practice from "./pages/Practice";
import PracticeDetail from "./pages/PracticeDetail";
import Free from "./pages/Free";
import FreeDetail from "./pages/FreeDetail";
import CopyList from "./pages/CopyList";
import CopySession from "./pages/CopySession";
import Trash from "./pages/Trash";
import Settings from "./pages/Settings";
import Debug from "./pages/Debug";
import "./index.css";

function RedirectTo({ to }: { to: string }) {
  useEffect(() => {
    navigate(to);
  }, [to]);
  return null;
}

function ReplaceTo({ to }: { to: string }) {
  useEffect(() => {
    window.location.replace(`#${to}`);
  }, [to]);
  return null;
}

const LEGACY_ENTITY_SEGMENT: Record<string, string> = {
  character: "characters",
  setting: "setting",
  "setting-tree": "setting",
  location: "locations",
  relations: "relations",
  hook: "hooks",
  event: "timeline",
  timepoint: "timepoints",
  reference: "references",
};

function renderPage(route: Route): ReactNode {
  const [first, second, third, fourth] = route.segments;
  switch (first) {
    case undefined:
      return <Dashboard mode="home" />;
    case "overview":
      return <Dashboard mode="overview" />;
    case "outline":
      if (second === undefined) return <Outline />;
      return third === undefined ? (
        <Outline nodeId={second} />
      ) : (
        <RedirectTo to="/outline" />
      );
    case "canvas":
      return <OutlineCanvas />;
    case "deduction": {
      if (second === undefined) return <Deduction />;
      if (fourth !== undefined || third === undefined) return <RedirectTo to="/deduction" />;
      if (second === "session") return <Deduction sessionId={third} />;
      if (second === "draft") return <Deduction draftId={third} />;
      return <RedirectTo to="/deduction" />;
    }
    case "entities": {
      const seg = LEGACY_ENTITY_SEGMENT[second ?? ""] ?? "characters";
      const carryId = third !== undefined && second !== undefined && second !== "relations";
      return <RedirectTo to={carryId ? `/${seg}/${third}` : `/${seg}`} />;
    }
    case "characters":
      return <CharacterWorkbench id={second} />;
    case "setting":
      return <SettingWorkbench id={second} />;
    case "locations":
      return second !== undefined ? (
        <EntityDetail key={`location:${second}`} type="location" id={second} />
      ) : (
        <EntityList type="location" />
      );
    case "relations":
      return second !== undefined ? (
        <RedirectTo to="/relations" />
      ) : (
        <EntityList type="relations" />
      );
    case "hooks":
      return second !== undefined ? (
        <EntityDetail key={`hook:${second}`} type="hook" id={second} />
      ) : (
        <HookPanel />
      );
    case "timepoints":
      return second !== undefined ? (
        <EntityDetail key={`timepoint:${second}`} type="timepoint" id={second} />
      ) : (
        <RedirectTo to="/timeline" />
      );
    case "timeline":
      return second !== undefined ? <TimelineDetail key={second} id={second} /> : <Timeline />;
    case "references":
      if (second === "new") {
        return third === undefined ? (
          <ReferenceDetail draft />
        ) : (
          <RedirectTo to="/references/new" />
        );
      }
      return second !== undefined ? (
        <ReferenceDetail key={second} id={second} />
      ) : (
        <ReferenceList />
      );
    case "reading":
      if (second === undefined) return <Reading />;
      return third === undefined ? (
        <Reading chapterId={second} />
      ) : (
        <RedirectTo to="/reading" />
      );
    case "writing":
      if (second === undefined) return <Writing />;
      return third === undefined ? (
        <Writing chapterId={second} />
      ) : (
        <RedirectTo to="/writing" />
      );
    case "manuscript":
      return second !== undefined && third === undefined ? (
        <ReplaceTo to={`/writing/${second}`} />
      ) : (
        <ReplaceTo to="/outline" />
      );
    case "stats":
      return <WritingStats />;
    case "analysis":
      return <TextAnalysis />;
    case "health":
      return <Diagnostics />;
    case "trash":
      return <Trash />;
    case "author":
      return <AuthorIntro />;
    case "works":
      return <Works />;
    case "style":
      return <StyleNotes />;
    case "practice":
      if (second === undefined) return <Practice />;
      return third === undefined ? (
        <PracticeDetail key={second} sampleId={second} />
      ) : (
        <RedirectTo to="/practice" />
      );
    case "free":
      if (second === undefined) return <Free />;
      return third === undefined ? (
        <FreeDetail key={second} pieceId={second} />
      ) : (
        <RedirectTo to="/free" />
      );
    case "copy":
      if (second === undefined) return <CopyList />;
      return third === undefined ? (
        <CopySession key={second} sampleId={second} />
      ) : (
        <RedirectTo to="/copy" />
      );
    case "preferences":
      return <Settings />;
    case "debug":
      return <Debug />;
    case "settings":
      return <RedirectTo to="/preferences" />;
    default:
      return <Dashboard mode="home" />;
  }
}

function App() {
  const route = useHashRoute();
  const kind = useProjectStore((s) => s.config?.kind ?? null);
  const redirect = workspaceRedirectPath(kind, route);
  useEnterLastBook();
  return (
    <AppShell route={route}>
      {redirect === null ? renderPage(route) : <RedirectTo to={redirect} />}
    </AppShell>
  );
}

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("#root 元素缺失（index.html）");

createRoot(rootEl).render(
  <StrictMode>
    <ErrorBoundary>
      <AntdProvider>
        <App />
      </AntdProvider>
    </ErrorBoundary>
  </StrictMode>,
);
