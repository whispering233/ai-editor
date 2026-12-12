export interface AboutInfo {
  appVersion: string;
  electron: string;
  chromium: string;
  node: string;
  libraryRoot: string;
  logFile: string;
}

export interface AboutInfoInput {
  appVersion: string;
  versions: { electron?: string; chrome?: string; node?: string };
  libraryRoot: string;
  logFile: string;
}

export function buildAboutInfo(input: AboutInfoInput): AboutInfo {
  return {
    appVersion: input.appVersion,
    electron: input.versions.electron ?? "",
    chromium: input.versions.chrome ?? "",
    node: input.versions.node ?? "",
    libraryRoot: input.libraryRoot,
    logFile: input.logFile,
  };
}