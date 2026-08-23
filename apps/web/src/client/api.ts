export interface Project {
  id: string;
  root: string;
  readOnly: boolean;
  available: boolean;
  configured: boolean;
  error?: string;
  kind: "linked" | "managed";
  displayName?: string;
  workspaceId?: string;
}

export interface ProjectConfig {
  version: 1;
  sourceRoot: string;
  outputRoot: string;
  assetRoots: string[];
  include: string[];
  exclude: string[];
  markdown: { obsidian: boolean };
  render: { paper: "letter"; autoPaginate: boolean };
  images: Record<string, unknown> & { provider: string };
  ai?: Record<string, unknown> & { provider: string };
}

export interface ProjectInspection {
  status: "valid" | "missing" | "invalid";
  projectRoot: string;
  configPath: string;
  digest: string;
  suggestedConfig: ProjectConfig;
  config?: ProjectConfig;
  error?: string;
}

export interface AppState {
  activeProjectId: string | null;
  recentDocuments: Array<{ projectId: string; file: string }>;
}

export interface Bootstrap {
  onboardingRequired: boolean;
  localOnly: boolean;
  bind: string;
  projects: Project[];
  state: AppState;
  diagnostics: Record<string, unknown>;
}

export interface ManagedWorkspaceWarning {
  code: "remote-image" | "unsupported-image" | "unresolved-image" | "ambiguous-image";
  reference: string;
  message: string;
}

export interface ImportedManagedWorkspace {
  workspaceId: string;
  workspaceRoot: string;
  configPath: string;
  sourceFile: string;
  manifest: {
    documents: Array<{ sourceFile: string; outputFile: string; originalName: string }>;
    warnings: ManagedWorkspaceWarning[];
  };
}

export interface JobManifest {
  id: string;
  state: "pending" | "running" | "failed" | "complete";
  source: { path: string };
  outputPath: string;
  updatedAt: string;
  currentStage?: string;
  error?: { code: string; message: string };
  stages: Record<string, { status: string }>;
}

export interface JobSummary {
  projectId: string;
  manifest: JobManifest;
}

export interface FolderWatch {
  projectId: string;
  directory: string;
  active: boolean;
  building: boolean;
  lastEventAt?: string;
  lastBuildAt?: string;
  lastError?: string;
  counts?: Record<string, number>;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const body = (await response.json()) as T & { message?: string };
  if (!response.ok) throw new Error(body.message ?? `Request failed with HTTP ${response.status}`);
  return body;
}

export const api = {
  bootstrap: () => request<Bootstrap>("/api/bootstrap"),
  health: () => request<Record<string, unknown>>("/api/health"),
  projects: () => request<{ projects: Project[] }>("/api/projects"),
  addProject: (project: { id: string; root: string; readOnly: boolean }) =>
    request<{ project: Project }>("/api/projects", {
      method: "POST",
      body: JSON.stringify(project),
    }),
  inspectProject: (root: string) =>
    request<{ inspection: ProjectInspection }>("/api/projects/inspect", {
      method: "POST",
      body: JSON.stringify({ root }),
    }),
  configureProject: (input: {
    id: string;
    root: string;
    displayName?: string;
    expectedDigest: string;
    action: "register" | "create" | "reset";
    config?: ProjectConfig;
    confirmed: boolean;
  }) =>
    request<{ project: Project; backupPath?: string }>("/api/projects/configure", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  updateState: (input: {
    activeProjectId?: string | null;
    projectId?: string;
    recentDocument?: string;
  }) =>
    request<{ state: AppState }>("/api/app-state", {
      method: "PATCH",
      body: JSON.stringify(input),
    }),
  importManagedFile: (input: { sourcePath: string; id?: string; displayName?: string }) =>
    request<{ project: Project; workspace: ImportedManagedWorkspace }>(
      "/api/workspaces/import-file",
      { method: "POST", body: JSON.stringify(input) },
    ),
  removeProject: (id: string, mode?: "keep" | "delete", confirmed?: boolean) =>
    request<{ project: Project; workspaceDisposition: "unregistered" | "kept" | "deleted" }>(
      `/api/projects/${encodeURIComponent(id)}${
        mode ? `?mode=${mode}&confirmed=${confirmed ? "true" : "false"}` : ""
      }`,
      {
        method: "DELETE",
      },
    ),
  files: (project: string) =>
    request<{ files: string[] }>(`/api/files?project=${encodeURIComponent(project)}`),
  build: (input: {
    projectId: string;
    file: string;
    imagePrompt?: string;
    imageSeed?: number;
    rewriteInstruction?: string;
    aiImagePrompt?: boolean;
  }) =>
    request<{ result: Record<string, unknown> }>("/api/build", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  buildDirectory: (input: {
    projectId: string;
    directory: string;
    imagePrompt?: string;
    imageSeed?: number;
    rewriteInstruction?: string;
    aiImagePrompt?: boolean;
  }) =>
    request<{ result: { counts: Record<string, number>; files: unknown[] } }>(
      "/api/build-directory",
      { method: "POST", body: JSON.stringify(input) },
    ),
  watch: (project: string) =>
    request<{ watch: FolderWatch }>(`/api/watch?project=${encodeURIComponent(project)}`),
  startWatch: (input: { projectId: string; directory: string }) =>
    request<{ watch: FolderWatch }>("/api/watch/start", {
      method: "POST",
      body: JSON.stringify(input),
    }),
  stopWatch: (projectId: string) =>
    request<{ watch: FolderWatch }>("/api/watch/stop", {
      method: "POST",
      body: JSON.stringify({ projectId }),
    }),
  jobs: (project?: string) =>
    request<{ jobs: JobSummary[] }>(
      `/api/jobs${project ? `?project=${encodeURIComponent(project)}` : ""}`,
    ),
  job: (id: string, project: string) =>
    request<{ projectId: string; manifest: JobManifest }>(
      `/api/jobs/${id}?project=${encodeURIComponent(project)}`,
    ),
  log: (id: string, project: string) =>
    request<{ log: string }>(`/api/jobs/${id}/log?project=${encodeURIComponent(project)}`),
  outputUrl: (id: string, project: string) =>
    `/api/jobs/${encodeURIComponent(id)}/output?project=${encodeURIComponent(project)}`,
  exportJob: (
    id: string,
    input: {
      projectId: string;
      destinationPath: string;
      overwriteConfirmed: boolean;
    },
  ) =>
    request<{
      result:
        | { status: "confirmation-required"; destinationPath: string }
        | { status: "exported"; destinationPath: string; sha256: string; size: number };
    }>(`/api/jobs/${encodeURIComponent(id)}/export`, {
      method: "POST",
      body: JSON.stringify(input),
    }),
};
