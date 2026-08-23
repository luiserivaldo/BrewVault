import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import {
  api,
  type Bootstrap as BootstrapState,
  type FolderWatch,
  type JobSummary,
  type ManagedWorkspaceWarning,
  type Project,
  type ProjectConfig,
  type ProjectInspection,
} from "./api.js";
import {
  chooseMarkdownFile,
  choosePdfDestination,
  chooseProjectFolder,
  isDesktopRuntime,
  listenForDesktopProjectPaths,
  sendDesktopNotification,
  setDesktopTrayMode,
} from "./desktop.js";

const pages = [
  ["workspace", "Documents"],
  ["advanced", "Advanced"],
] as const;
type Page = (typeof pages)[number][0];

function Status({ children, tone = "neutral" }: { children: React.ReactNode; tone?: string }) {
  return <span className={`status status-${tone}`}>{children}</span>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <div className="empty">{children}</div>;
}

function ProjectPicker({
  projects,
  value,
  onChange,
}: {
  projects: Project[];
  value: string;
  onChange: (value: string) => void;
}) {
  const ready = projects.filter((project) => project.available && project.configured);
  return (
    <label>
      Project
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Select a project…</option>
        {ready.map((project) => (
          <option key={project.id} value={project.id}>
            {project.id}
          </option>
        ))}
      </select>
    </label>
  );
}

export function App() {
  const [page, setPage] = useState<Page>("workspace");
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [selectedFile, setSelectedFile] = useState("");
  const [preview, setPreview] = useState<{ jobId: string; projectId: string }>();
  const [bootstrap, setBootstrap] = useState<BootstrapState>();
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingRoot, setOnboardingRoot] = useState("");
  const [onboardingFile, setOnboardingFile] = useState("");
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();

  const refreshProjects = useCallback(async () => {
    try {
      const result = await api.bootstrap();
      setBootstrap(result);
      setProjects(result.projects);
      if (!projectId || !result.projects.some((project) => project.id === projectId)) {
        const active = result.state.activeProjectId
          ? result.projects.find((project) => project.id === result.state.activeProjectId)
          : undefined;
        const first =
          active ?? result.projects.find((project) => project.available && project.configured);
        setProjectId(first?.id ?? "");
      }
      if (result.onboardingRequired) setShowOnboarding(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [projectId]);

  const refreshFiles = useCallback(async () => {
    if (!projectId) return setFiles([]);
    try {
      setFiles((await api.files(projectId)).files);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [projectId]);

  useEffect(() => void refreshProjects(), [refreshProjects]);
  useEffect(() => void refreshFiles(), [refreshFiles]);
  useEffect(() => {
    if (!bootstrap || !projectId || selectedFile) return;
    const recent = bootstrap.state.recentDocuments.find((entry) => entry.projectId === projectId);
    if (recent && files.includes(recent.file)) setSelectedFile(recent.file);
  }, [bootstrap, files, projectId, selectedFile]);

  const registerNativePath = useCallback(
    async (root: string) => {
      try {
        if (/\.md$/i.test(root)) {
          setOnboardingRoot("");
          setOnboardingFile(root);
          setShowOnboarding(true);
          return;
        }
        const existing = projects.find((project) => project.root === root);
        if (existing) {
          setProjectId(existing.id);
          setPage("workspace");
          return;
        }
        setOnboardingFile("");
        setOnboardingRoot(root);
        setShowOnboarding(true);
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
      }
    },
    [projects, refreshProjects],
  );

  useEffect(() => {
    let dispose: (() => void) | undefined;
    void listenForDesktopProjectPaths((root) => void registerNativePath(root)).then(
      (unlisten) => (dispose = unlisten),
    );
    return () => dispose?.();
  }, [registerNativePath]);

  const currentTitle = pages.find(([id]) => id === page)?.[1] ?? "BrewVault";
  const selectedProject = projects.find((project) => project.id === projectId);
  const activateProject = (id: string) => {
    setProjectId(id);
    setSelectedFile("");
    setPreview(undefined);
    void api.updateState({ activeProjectId: id || null });
  };

  if (!bootstrap || showOnboarding) {
    return (
      <OnboardingWizard
        initialRoot={onboardingRoot}
        initialFile={onboardingFile}
        canCancel={Boolean(bootstrap && !bootstrap.onboardingRequired)}
        onCancel={() => setShowOnboarding(false)}
        onComplete={async (id) => {
          setShowOnboarding(false);
          setOnboardingRoot("");
          setOnboardingFile("");
          setProjectId(id);
          await refreshProjects();
          setNotice(`BrewVault is ready with ${id}`);
        }}
      />
    );
  }

  return (
    <div className="shell">
      <aside>
        <div className="brand">
          <span className="brand-mark">BV</span>
          <div>
            <strong>BrewVault</strong>
            <small>Local document forge</small>
          </div>
        </div>
        <nav aria-label="Primary navigation">
          {pages.map(([id, label], index) => (
            <button key={id} className={page === id ? "active" : ""} onClick={() => setPage(id)}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              {label}
            </button>
          ))}
        </nav>
        <div className="local-badge">
          <i /> {isDesktopRuntime() ? "Desktop sidecar" : "Local only"} · 127.0.0.1
        </div>
      </aside>
      <main>
        <header>
          <div>
            <p className="eyebrow">Control panel</p>
            <h1>{currentTitle}</h1>
          </div>
          <div className="project-context">
            <span>Active project</span>
            <strong>{selectedProject?.id ?? "None selected"}</strong>
          </div>
        </header>
        {error && (
          <div className="alert alert-error" role="alert">
            <span>{error}</span>
            <button onClick={() => setError(undefined)}>Dismiss</button>
          </div>
        )}
        {notice && (
          <div className="alert alert-ok">
            <span>{notice}</span>
            <button onClick={() => setNotice(undefined)}>Dismiss</button>
          </div>
        )}
        {page === "workspace" && (
          <section className="stack">
            <div className="workspace-actions">
              <button
                type="button"
                onClick={() => {
                  setOnboardingRoot("");
                  setOnboardingFile("");
                  setShowOnboarding(true);
                }}
              >
                Add project
              </button>
              {isDesktopRuntime() && (
                <button
                  className="secondary"
                  type="button"
                  onClick={() =>
                    void chooseProjectFolder().then((root) => {
                      if (typeof root === "string") void registerNativePath(root);
                    })
                  }
                >
                  Open folder…
                </button>
              )}
            </div>
            <div className="workspace-grid">
              <Sources
                projects={projects}
                projectId={projectId}
                setProjectId={activateProject}
                files={files}
                onBuild={(file) => {
                  setSelectedFile(file);
                  sessionStorage.setItem("brew-selected-file", file);
                  void api.updateState({ projectId, recentDocument: file });
                }}
              />
              <Build
                key={`${projectId}-${selectedFile}`}
                initialFile={selectedFile}
                onBuilt={(jobId) => setPreview({ jobId, projectId })}
                projects={projects}
                projectId={projectId}
                setProjectId={activateProject}
                files={files}
                setNotice={setNotice}
                setError={setError}
              />
            </div>
            <div className="panel preview-panel">
              <div className="section-heading">
                <div>
                  <h2>PDF preview</h2>
                  <p>The preview is served only from a completed verified job.</p>
                </div>
              </div>
              {preview ? (
                <>
                  <ExportPdf
                    jobId={preview.jobId}
                    projectId={preview.projectId}
                    suggestedName={`${selectedFile.replace(/\.md$/i, "") || "BrewVault"}.pdf`}
                    setNotice={setNotice}
                    setError={setError}
                  />
                  <iframe
                    title="Verified PDF preview"
                    src={api.outputUrl(preview.jobId, preview.projectId)}
                  />
                </>
              ) : (
                <Empty>Build a document to preview its verified PDF here.</Empty>
              )}
            </div>
          </section>
        )}
        {page === "advanced" && (
          <Advanced
            projects={projects}
            projectId={projectId}
            setProjectId={activateProject}
            setNotice={setNotice}
            setError={setError}
            onRefreshProjects={refreshProjects}
            onAddProject={() => {
              setOnboardingRoot("");
              setOnboardingFile("");
              setShowOnboarding(true);
            }}
          />
        )}
      </main>
    </div>
  );
}

function ExportPdf({
  jobId,
  projectId,
  suggestedName,
  setNotice,
  setError,
}: {
  jobId: string;
  projectId: string;
  suggestedName: string;
  setNotice: (value?: string) => void;
  setError: (value?: string) => void;
}) {
  const [destination, setDestination] = useState("");
  const [busy, setBusy] = useState(false);

  async function exportTo(destinationPath: string, overwriteConfirmed = false) {
    setBusy(true);
    setError(undefined);
    try {
      const response = await api.exportJob(jobId, {
        projectId,
        destinationPath,
        overwriteConfirmed,
      });
      if (response.result.status === "confirmation-required") {
        if (
          window.confirm(
            `A file already exists at ${response.result.destinationPath}. Replace it with this verified PDF?`,
          )
        ) {
          await exportTo(response.result.destinationPath, true);
        }
        return;
      }
      setNotice(`Exported verified PDF to ${response.result.destinationPath}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="export-controls">
      {isDesktopRuntime() ? (
        <button
          type="button"
          disabled={busy}
          onClick={() =>
            void choosePdfDestination(suggestedName).then((selected) => {
              if (typeof selected === "string") void exportTo(selected);
            })
          }
        >
          {busy ? "Exporting…" : "Export verified PDF…"}
        </button>
      ) : (
        <>
          <label>
            Absolute PDF export path
            <input
              value={destination}
              onChange={(event) => setDestination(event.target.value)}
              placeholder={`/output/${suggestedName}`}
            />
          </label>
          <button
            type="button"
            disabled={busy || !destination}
            onClick={() => void exportTo(destination)}
          >
            {busy ? "Exporting…" : "Export verified PDF"}
          </button>
        </>
      )}
    </div>
  );
}

function projectIdFor(root: string) {
  const basename = root.split(/[\\/]/).filter(Boolean).at(-1) ?? "project";
  return (
    basename
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "project"
  );
}

function OnboardingWizard({
  initialRoot,
  initialFile,
  canCancel,
  onCancel,
  onComplete,
}: {
  initialRoot: string;
  initialFile: string;
  canCancel: boolean;
  onCancel: () => void;
  onComplete: (id: string) => Promise<void>;
}) {
  const [step, setStep] = useState<"welcome" | "select" | "review" | "diagnostics" | "ready">(
    initialRoot || initialFile ? "select" : "welcome",
  );
  const [root, setRoot] = useState(initialRoot);
  const [managedFile, setManagedFile] = useState(initialFile);
  const [id, setId] = useState(initialRoot ? projectIdFor(initialRoot) : "");
  const [displayName, setDisplayName] = useState(
    initialRoot.split(/[\\/]/).filter(Boolean).at(-1) ?? "",
  );
  const [inspection, setInspection] = useState<ProjectInspection>();
  const [draft, setDraft] = useState<ProjectConfig>();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [diagnostics, setDiagnostics] = useState<Record<string, unknown>>();
  const [createdId, setCreatedId] = useState("");
  const [managedWarnings, setManagedWarnings] = useState<ManagedWorkspaceWarning[]>([]);

  async function inspect(selectedRoot = root) {
    setBusy(true);
    setError(undefined);
    try {
      const result = (await api.inspectProject(selectedRoot)).inspection;
      setRoot(result.projectRoot);
      setId(projectIdFor(result.projectRoot));
      setDisplayName(result.projectRoot.split(/[\\/]/).filter(Boolean).at(-1) ?? "Project");
      setInspection(result);
      setDraft(structuredClone(result.config ?? result.suggestedConfig));
      setConfirmed(false);
      setStep("review");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function chooseFolder() {
    const selected = await chooseProjectFolder();
    if (typeof selected === "string") await inspect(selected);
  }

  async function chooseFile() {
    const selected = await chooseMarkdownFile();
    if (typeof selected === "string") {
      setManagedFile(selected);
      setStep("select");
    }
  }

  async function importFile() {
    if (!managedFile) return;
    setBusy(true);
    setError(undefined);
    try {
      const imported = await api.importManagedFile({ sourcePath: managedFile });
      setCreatedId(imported.project.id);
      setManagedWarnings(imported.workspace.manifest.warnings);
      const next = await api.bootstrap();
      setDiagnostics(next.diagnostics);
      setStep("diagnostics");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function configure() {
    if (!inspection || !draft) return;
    setBusy(true);
    setError(undefined);
    try {
      const action =
        inspection.status === "valid"
          ? "register"
          : inspection.status === "missing"
            ? "create"
            : "reset";
      await api.configureProject({
        id,
        root: inspection.projectRoot,
        displayName,
        expectedDigest: inspection.digest,
        action,
        ...(action === "register" ? {} : { config: draft }),
        confirmed,
      });
      setCreatedId(id);
      const next = await api.bootstrap();
      setDiagnostics(next.diagnostics);
      setStep("diagnostics");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="onboarding-shell">
      <section className="onboarding-card">
        <div className="brand onboarding-brand">
          <span className="brand-mark">BV</span>
          <div>
            <strong>BrewVault</strong>
            <small>Local document forge</small>
          </div>
        </div>
        <div className="onboarding-progress" aria-label="Onboarding progress">
          {(["welcome", "select", "review", "diagnostics", "ready"] as const).map((name, index) => (
            <span key={name} className={step === name ? "active" : ""}>
              {index + 1}
            </span>
          ))}
        </div>
        {error && <div className="alert alert-error">{error}</div>}
        {step === "welcome" && (
          <div className="onboarding-copy">
            <p className="eyebrow">Welcome</p>
            <h1>Forge local Markdown into D&amp;D-style PDFs.</h1>
            <p>
              BrewVault runs on this computer and binds only to <code>127.0.0.1</code>. Your
              documents are not uploaded, and AI or ComfyUI stays disabled unless you configure it
              later.
            </p>
            <div className="button-row">
              <button onClick={() => setStep("select")}>Choose a vault</button>
              <button
                className="secondary"
                onClick={() => (isDesktopRuntime() ? void chooseFile() : setStep("select"))}
              >
                Open one Markdown file
              </button>
              {canCancel && (
                <button className="secondary" onClick={onCancel}>
                  Cancel
                </button>
              )}
            </div>
          </div>
        )}
        {step === "select" && (
          <div className="onboarding-copy">
            <p className="eyebrow">Open a project</p>
            <h1>Link a vault or import one Markdown file.</h1>
            <p>
              BrewVault will inspect the folder first. It will not create configuration or output
              until you review and confirm the next step.
            </p>
            {isDesktopRuntime() ? (
              <div className="stack">
                {root && (
                  <p>
                    Selected folder: <code>{root}</code>
                  </p>
                )}
                <div className="button-row">
                  {root && (
                    <button disabled={busy} onClick={() => void inspect()}>
                      {busy ? "Inspecting…" : "Inspect selected folder"}
                    </button>
                  )}
                  <button
                    className={root ? "secondary" : ""}
                    disabled={busy}
                    onClick={() => void chooseFolder()}
                  >
                    {root ? "Choose a different folder…" : "Open folder…"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="form-grid">
                <label className="span-2">
                  Mounted or absolute folder path
                  <input value={root} onChange={(event) => setRoot(event.target.value)} />
                </label>
                <button disabled={busy || !root} onClick={() => void inspect()}>
                  {busy ? "Inspecting…" : "Inspect folder"}
                </button>
              </div>
            )}
            <div className="callout managed-option">
              <strong>Open one Markdown file</strong>
              <p>
                BrewVault copies only the selected file and uniquely resolved local images into a
                private app-data workspace. Sibling Markdown is never imported.
              </p>
              {isDesktopRuntime() ? (
                <div className="stack">
                  {managedFile && (
                    <p>
                      Selected file: <code>{managedFile}</code>
                    </p>
                  )}
                  <div className="button-row">
                    <button className="secondary" disabled={busy} onClick={() => void chooseFile()}>
                      {managedFile ? "Choose a different file…" : "Choose Markdown file…"}
                    </button>
                    {managedFile && (
                      <button disabled={busy} onClick={() => void importFile()}>
                        {busy ? "Importing…" : "Import this file"}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <div className="form-grid">
                  <label className="span-2">
                    Absolute Markdown file path
                    <input
                      value={managedFile}
                      onChange={(event) => setManagedFile(event.target.value)}
                    />
                  </label>
                  <button disabled={busy || !managedFile} onClick={() => void importFile()}>
                    {busy ? "Importing…" : "Import one file"}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}
        {step === "review" && inspection && draft && (
          <div className="onboarding-copy">
            <p className="eyebrow">Review project</p>
            <h1>
              {inspection.status === "valid"
                ? "Use the existing configuration"
                : inspection.status === "missing"
                  ? "Create project configuration"
                  : "Reset invalid configuration"}
            </h1>
            <p>
              Config path: <code>{inspection.configPath}</code>
            </p>
            {inspection.error && <div className="alert alert-error">{inspection.error}</div>}
            <div className="form-grid wide">
              <label>
                Project ID
                <input required value={id} onChange={(event) => setId(event.target.value)} />
              </label>
              <label>
                Display name
                <input
                  required
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                />
              </label>
              <label>
                Source root
                <input
                  value={draft.sourceRoot}
                  disabled={inspection.status === "valid"}
                  onChange={(event) => setDraft({ ...draft, sourceRoot: event.target.value })}
                />
              </label>
              <label>
                Output root
                <input
                  value={draft.outputRoot}
                  disabled={inspection.status === "valid"}
                  onChange={(event) => setDraft({ ...draft, outputRoot: event.target.value })}
                />
              </label>
              <label className="span-2">
                Markdown include patterns
                <input
                  value={draft.include.join(", ")}
                  disabled={inspection.status === "valid"}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      include: event.target.value
                        .split(",")
                        .map((value) => value.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </label>
              <label className="checkbox span-2">
                <input
                  type="checkbox"
                  checked={draft.render.autoPaginate}
                  disabled={inspection.status === "valid"}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      render: { ...draft.render, autoPaginate: event.target.checked },
                    })
                  }
                />
                Automatically add safe page breaks when content overflows
              </label>
              <div className="span-2 callout">
                <strong>Local defaults</strong>
                <p>Manual images enabled · Letter paper · ComfyUI and AI disabled</p>
              </div>
              {inspection.status === "invalid" && (
                <div className="span-2 callout warning-callout">
                  <strong>The invalid file will be backed up before reset.</strong>
                  <p>BrewVault will write reviewed defaults and will not salvage invalid values.</p>
                </div>
              )}
              <label className="checkbox span-2">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                I reviewed the path and configuration operation above
              </label>
              <div className="button-row span-2">
                <button disabled={busy || !confirmed || !id} onClick={() => void configure()}>
                  {busy
                    ? "Saving…"
                    : inspection.status === "valid"
                      ? "Register project"
                      : inspection.status === "missing"
                        ? "Create and register"
                        : "Back up, reset, and register"}
                </button>
                <button className="secondary" onClick={() => setStep("select")}>
                  Back
                </button>
              </div>
            </div>
          </div>
        )}
        {step === "diagnostics" && (
          <div className="onboarding-copy">
            <p className="eyebrow">Project checks</p>
            <h1>Your local project service is ready.</h1>
            <div className="metric-grid">
              {Object.entries(diagnostics ?? {}).map(([name, value]) => (
                <article className="metric" key={name}>
                  <span>{name}</span>
                  <strong>{String(value)}</strong>
                </article>
              ))}
            </div>
            {managedWarnings.length > 0 && (
              <div className="warning-list">
                <strong>Imported with {managedWarnings.length} image warning(s)</strong>
                {managedWarnings.map((warning) => (
                  <p key={`${warning.code}-${warning.reference}`}>
                    <code>{warning.reference}</code> — {warning.message}
                  </p>
                ))}
              </div>
            )}
            <p>
              Bundled runtime and installer smoke checks are part of M10c and are intentionally
              separate from these project checks.
            </p>
            <button onClick={() => setStep("ready")}>Continue</button>
          </div>
        )}
        {step === "ready" && (
          <div className="onboarding-copy">
            <p className="eyebrow">Ready</p>
            <h1>Choose a document and build your first PDF.</h1>
            <button onClick={() => void onComplete(createdId)}>Open document workspace</button>
          </div>
        )}
      </section>
    </main>
  );
}

type AdvancedPage = "projects" | "batch" | "watch" | "jobs" | "settings" | "diagnostics";

function Advanced({
  projects,
  projectId,
  setProjectId,
  setNotice,
  setError,
  onRefreshProjects,
  onAddProject,
}: {
  projects: Project[];
  projectId: string;
  setProjectId: (id: string) => void;
  setNotice: (value?: string) => void;
  setError: (value?: string) => void;
  onRefreshProjects: () => Promise<void>;
  onAddProject: () => void;
}) {
  const [advancedPage, setAdvancedPage] = useState<AdvancedPage>("batch");
  const choices: Array<[AdvancedPage, string]> = [
    ["projects", "Projects"],
    ["batch", "Batch build"],
    ["watch", "Folder Watch"],
    ["jobs", "Jobs"],
    ["settings", "Settings"],
    ["diagnostics", "Diagnostics"],
  ];
  return (
    <section className="stack">
      <div className="advanced-tabs" role="tablist" aria-label="Advanced tools">
        {choices.map(([id, label]) => (
          <button
            key={id}
            className={advancedPage === id ? "active" : "secondary"}
            onClick={() => setAdvancedPage(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {advancedPage === "projects" && (
        <Projects
          projects={projects}
          onRefresh={onRefreshProjects}
          onSelect={setProjectId}
          setNotice={setNotice}
          setError={setError}
          onChooseNative={onAddProject}
        />
      )}
      {advancedPage === "batch" && (
        <Batch
          projects={projects}
          projectId={projectId}
          setProjectId={setProjectId}
          setNotice={setNotice}
          setError={setError}
        />
      )}
      {advancedPage === "watch" && (
        <WatchFolders
          projects={projects}
          projectId={projectId}
          setProjectId={setProjectId}
          setNotice={setNotice}
          setError={setError}
        />
      )}
      {advancedPage === "jobs" && (
        <Jobs projectId={projectId} projects={projects} setProjectId={setProjectId} />
      )}
      {advancedPage === "settings" && <Settings projects={projects} setError={setError} />}
      {advancedPage === "diagnostics" && <Diagnostics />}
    </section>
  );
}

function Projects({
  projects,
  onRefresh,
  onSelect,
  setNotice,
  setError,
  onChooseNative,
}: {
  projects: Project[];
  onRefresh: () => Promise<void>;
  onSelect: (id: string) => void;
  setNotice: (value?: string) => void;
  setError: (value?: string) => void;
  onChooseNative: () => void;
}) {
  const [id, setId] = useState("");
  const [root, setRoot] = useState("");
  const [adding, setAdding] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setAdding(true);
    setError(undefined);
    try {
      await api.addProject({ id, root, readOnly: true });
      await onRefresh();
      setId("");
      setRoot("");
      setNotice(`Registered ${id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setAdding(false);
    }
  }
  async function remove(project: Project, mode?: "keep" | "delete") {
    const label = project.displayName ?? project.id;
    const prompt =
      project.kind === "linked"
        ? `Unregister ${label}? Its vault files and generated PDFs will not be changed.`
        : mode === "delete"
          ? `Permanently delete the private managed workspace for ${label}? The original imported file and images will not be changed.`
          : `Unregister ${label} but keep its private managed workspace files?`;
    if (!window.confirm(prompt)) return;
    setError(undefined);
    try {
      const result = await api.removeProject(project.id, mode, true);
      await onRefresh();
      setNotice(
        project.kind === "linked"
          ? `Unregistered ${label}; its files were not changed.`
          : result.workspaceDisposition === "deleted"
            ? `Deleted the private workspace for ${label}; its original files were not changed.`
            : `Unregistered ${label} and kept its private workspace files.`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }
  return (
    <section className="stack">
      <div className="section-heading">
        <div>
          <h2>Mounted projects</h2>
          <p>Only configured roots visible to this process can be used.</p>
        </div>
        <button className="secondary" onClick={() => void onRefresh()}>
          Refresh
        </button>
        {isDesktopRuntime() && (
          <button type="button" onClick={onChooseNative}>
            Choose folder…
          </button>
        )}
      </div>
      <div className="card-grid">
        {projects.map((project) => (
          <article className="project-card" key={project.id}>
            <div className="card-top">
              <h3>{project.displayName ?? project.id}</h3>
              <Status tone={project.available && project.configured ? "ok" : "warn"}>
                {project.available && project.configured ? "Ready" : "Needs attention"}
              </Status>
            </div>
            <code>{project.root}</code>
            <p>
              {project.error ??
                (project.kind === "managed"
                  ? "Private managed copy; the originally selected file remains unchanged."
                  : project.readOnly
                    ? "Read-only source; output stays in configured writable storage."
                    : "Writable source registered.")}
            </p>
            <div className="button-row">
              <button
                disabled={!project.available || !project.configured}
                onClick={() => onSelect(project.id)}
              >
                Browse sources
              </button>
              {project.kind === "linked" ? (
                <button className="secondary" onClick={() => void remove(project)}>
                  Unregister
                </button>
              ) : (
                <>
                  <button className="secondary" onClick={() => void remove(project, "keep")}>
                    Keep workspace
                  </button>
                  <button className="danger" onClick={() => void remove(project, "delete")}>
                    Delete workspace
                  </button>
                </>
              )}
            </div>
          </article>
        ))}
        {projects.length === 0 && <Empty>No projects registered yet.</Empty>}
      </div>
      <form className="panel form-grid" onSubmit={(event) => void submit(event)}>
        <div className="section-heading">
          <div>
            <h2>Register a project</h2>
            <p>
              The root must contain <code>.homebrew-pipeline/config.json</code>.
            </p>
          </div>
        </div>
        <label>
          Project ID
          <input
            required
            pattern="[a-zA-Z0-9][a-zA-Z0-9._-]*"
            value={id}
            onChange={(event) => setId(event.target.value)}
            placeholder="my-vault"
          />
        </label>
        <label>
          Mounted absolute path
          <input
            required
            value={root}
            onChange={(event) => setRoot(event.target.value)}
            placeholder="/projects/my-vault"
          />
        </label>
        <button disabled={adding}>{adding ? "Checking…" : "Register project"}</button>
      </form>
    </section>
  );
}

function Sources({
  projects,
  projectId,
  setProjectId,
  files,
  onBuild,
}: {
  projects: Project[];
  projectId: string;
  setProjectId: (id: string) => void;
  files: string[];
  onBuild: (file: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const shown = useMemo(
    () => files.filter((file) => file.toLowerCase().includes(filter.toLowerCase())),
    [files, filter],
  );
  return (
    <section className="stack">
      <div className="toolbar">
        <ProjectPicker projects={projects} value={projectId} onChange={setProjectId} />
        <label>
          Filter
          <input
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            placeholder="Search paths…"
          />
        </label>
      </div>
      <div className="panel">
        <div className="section-heading">
          <div>
            <h2>Markdown sources</h2>
            <p>
              {shown.length} of {files.length} included files
            </p>
          </div>
        </div>
        <div className="file-list">
          {shown.map((file) => (
            <button key={file} onClick={() => onBuild(file)}>
              <span className="file-icon">MD</span>
              <span>{file}</span>
              <small>Build →</small>
            </button>
          ))}
          {projectId && shown.length === 0 && <Empty>No included Markdown files found.</Empty>}
          {!projectId && <Empty>Select a ready project first.</Empty>}
        </div>
      </div>
    </section>
  );
}

function Build({
  initialFile,
  onBuilt,
  projects,
  projectId,
  setProjectId,
  files,
  setNotice,
  setError,
}: {
  initialFile?: string;
  onBuilt?: (jobId: string) => void;
  projects: Project[];
  projectId: string;
  setProjectId: (id: string) => void;
  files: string[];
  setNotice: (value?: string) => void;
  setError: (value?: string) => void;
}) {
  const [file, setFile] = useState(
    () => initialFile ?? sessionStorage.getItem("brew-selected-file") ?? "",
  );
  const [prompt, setPrompt] = useState("");
  const [seed, setSeed] = useState("");
  const [rewrite, setRewrite] = useState("");
  const [aiImagePrompt, setAiImagePrompt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<"idle" | "building" | "complete" | "failed">("idle");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProgress("building");
    setError(undefined);
    try {
      const response = await api.build({
        projectId,
        file,
        ...(prompt ? { imagePrompt: prompt } : {}),
        ...(seed ? { imageSeed: Number(seed) } : {}),
        ...(rewrite ? { rewriteInstruction: rewrite } : {}),
        ...(aiImagePrompt ? { aiImagePrompt: true } : {}),
      });
      const result = response.result as { outputPath?: string; jobId?: string };
      setNotice(`Build ${result.jobId ?? "completed"}: ${result.outputPath ?? file}`);
      if (result.jobId) onBuilt?.(result.jobId);
      setProgress("complete");
      await sendDesktopNotification("BrewVault build complete", result.outputPath ?? file);
    } catch (caught) {
      setProgress("failed");
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel form-grid wide" onSubmit={(event) => void submit(event)}>
      <div className="section-heading">
        <div>
          <h2>Build one document</h2>
          <p>Runs the same durable BuildService used by the CLI.</p>
        </div>
        <Status tone="ok">Verified PDF</Status>
      </div>
      <ProjectPicker projects={projects} value={projectId} onChange={setProjectId} />
      <label>
        Source file
        <select required value={file} onChange={(event) => setFile(event.target.value)}>
          <option value="">Choose a Markdown file…</option>
          {files.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
      </label>
      <details className="build-options span-2">
        <summary>Optional image and AI settings</summary>
        <div className="form-grid">
          <label className="span-2">
            ComfyUI prompt <span className="optional">optional</span>
            <textarea
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              placeholder="Required only when this project uses ComfyUI"
            />
          </label>
          <label>
            Image seed <span className="optional">optional</span>
            <input
              inputMode="numeric"
              value={seed}
              onChange={(event) => setSeed(event.target.value)}
              placeholder="42"
            />
          </label>
          <label className="span-2">
            AI rewrite instruction <span className="optional">disabled when blank</span>
            <textarea
              value={rewrite}
              onChange={(event) => setRewrite(event.target.value)}
              maxLength={1000}
              placeholder="For example: Make the prose concise while preserving rules text"
            />
          </label>
          <label className="checkbox span-2">
            <input
              type="checkbox"
              checked={aiImagePrompt}
              onChange={(event) => setAiImagePrompt(event.target.checked)}
            />
            Explicitly enable a bounded AI-generated ComfyUI prompt for this job
          </label>
        </div>
      </details>
      <div className={`build-progress span-2 progress-${progress}`} aria-live="polite">
        <i />
        <span>
          {progress === "building"
            ? "Building, exporting, and verifying the PDF…"
            : progress === "complete"
              ? "Verified PDF ready for preview."
              : progress === "failed"
                ? "Build did not complete. Review the error above."
                : "Ready to build."}
        </span>
      </div>
      <button disabled={busy || !projectId || !file}>
        {busy ? "Building and verifying…" : "Build PDF"}
      </button>
    </form>
  );
}

function Batch({
  projects,
  projectId,
  setProjectId,
  setNotice,
  setError,
}: {
  projects: Project[];
  projectId: string;
  setProjectId: (id: string) => void;
  setNotice: (value?: string) => void;
  setError: (value?: string) => void;
}) {
  const [directory, setDirectory] = useState(".");
  const [rewrite, setRewrite] = useState("");
  const [aiImagePrompt, setAiImagePrompt] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const { result } = await api.buildDirectory({
        projectId,
        directory,
        ...(rewrite ? { rewriteInstruction: rewrite } : {}),
        ...(aiImagePrompt ? { aiImagePrompt: true } : {}),
      });
      setNotice(
        `Batch complete: ${result.counts.rebuilt ?? 0} rebuilt, ${result.counts.unchanged ?? 0} unchanged, ${result.counts.failed ?? 0} failed.`,
      );
      await sendDesktopNotification(
        "BrewVault batch complete",
        `${result.counts.rebuilt ?? 0} rebuilt · ${result.counts.failed ?? 0} failed`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="panel form-grid wide" onSubmit={(event) => void submit(event)}>
      <div className="section-heading">
        <div>
          <h2>Build a directory</h2>
          <p>One project scan, shared cache, one durable manifest per file.</p>
        </div>
        <Status>Cached</Status>
      </div>
      <ProjectPicker projects={projects} value={projectId} onChange={setProjectId} />
      <label>
        Directory relative to source root
        <input required value={directory} onChange={(event) => setDirectory(event.target.value)} />
      </label>
      <div className="span-2 callout">
        <strong>Safe by default</strong>
        <p>Configured include/exclude rules apply. Unchanged outputs skip rendering.</p>
      </div>
      <label className="span-2">
        AI rewrite instruction <span className="optional">disabled when blank</span>
        <textarea
          value={rewrite}
          onChange={(event) => setRewrite(event.target.value)}
          maxLength={1000}
          placeholder="Applied independently to each bounded paragraph request"
        />
      </label>
      <label className="checkbox span-2">
        <input
          type="checkbox"
          checked={aiImagePrompt}
          onChange={(event) => setAiImagePrompt(event.target.checked)}
        />
        Explicitly enable bounded image-prompt generation for this batch
      </label>
      <button disabled={busy || !projectId}>
        {busy ? "Building directory…" : "Start batch build"}
      </button>
    </form>
  );
}

function WatchFolders({
  projects,
  projectId,
  setProjectId,
  setNotice,
  setError,
}: {
  projects: Project[];
  projectId: string;
  setProjectId: (id: string) => void;
  setNotice: (value?: string) => void;
  setError: (value?: string) => void;
}) {
  const [directory, setDirectory] = useState(".");
  const [watch, setWatch] = useState<FolderWatch>();
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!projectId) return setWatch(undefined);
    try {
      const next = (await api.watch(projectId)).watch;
      setWatch(next);
      if (next.active && next.lastBuildAt && next.lastBuildAt !== watch?.lastBuildAt) {
        await sendDesktopNotification(
          next.lastError ? "BrewVault watched build failed" : "BrewVault watched build complete",
          next.lastError ?? `${next.counts?.rebuilt ?? 0} rebuilt`,
        );
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [projectId, setError, watch?.lastBuildAt]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1500);
    return () => window.clearInterval(timer);
  }, [refresh]);

  async function start() {
    setBusy(true);
    setError(undefined);
    try {
      const next = (await api.startWatch({ projectId, directory })).watch;
      setWatch(next);
      setNotice(`Watching ${directory} for Markdown changes`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    setBusy(true);
    try {
      setWatch((await api.stopWatch(projectId)).watch);
      setNotice("Folder watch stopped");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="stack">
      <div className="panel form-grid wide">
        <div className="section-heading">
          <div>
            <h2>Build on Markdown changes</h2>
            <p>Events are debounced and routed through the existing cached batch service.</p>
          </div>
          <Status tone={watch?.active ? "ok" : "neutral"}>
            {watch?.building ? "Building" : watch?.active ? "Watching" : "Stopped"}
          </Status>
        </div>
        <ProjectPicker projects={projects} value={projectId} onChange={setProjectId} />
        <label>
          Directory relative to source root
          <input value={directory} onChange={(event) => setDirectory(event.target.value)} />
        </label>
        <div className="button-row span-2">
          <button disabled={busy || !projectId || watch?.active} onClick={() => void start()}>
            Start watching
          </button>
          <button
            className="secondary"
            disabled={busy || !watch?.active}
            onClick={() => void stop()}
          >
            Stop
          </button>
        </div>
      </div>
      <div className="metric-grid">
        <article className="metric">
          <span>Last change</span>
          <strong>{watch?.lastEventAt ? new Date(watch.lastEventAt).toLocaleString() : "—"}</strong>
        </article>
        <article className="metric">
          <span>Last build</span>
          <strong>{watch?.lastBuildAt ? new Date(watch.lastBuildAt).toLocaleString() : "—"}</strong>
        </article>
        <article className="metric">
          <span>Result</span>
          <strong>
            {watch?.lastError ??
              (watch?.counts
                ? `${watch.counts.rebuilt ?? 0} rebuilt · ${watch.counts.failed ?? 0} failed`
                : "Waiting")}
          </strong>
        </article>
      </div>
    </section>
  );
}

function Jobs({
  projectId,
  projects,
  setProjectId,
}: {
  projectId: string;
  projects: Project[];
  setProjectId: (id: string) => void;
}) {
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [selected, setSelected] = useState<JobSummary>();
  const [log, setLog] = useState("");
  const [error, setError] = useState<string>();
  const refresh = useCallback(async () => {
    try {
      setJobs((await api.jobs(projectId || undefined)).jobs);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, [projectId]);
  useEffect(() => void refresh(), [refresh]);
  async function inspect(job: JobSummary) {
    setSelected(job);
    try {
      setLog((await api.log(job.manifest.id, job.projectId)).log);
    } catch (caught) {
      setLog(caught instanceof Error ? caught.message : String(caught));
    }
  }
  return (
    <section className="stack">
      <div className="toolbar">
        <ProjectPicker projects={projects} value={projectId} onChange={setProjectId} />
        <button className="secondary" onClick={() => void refresh()}>
          Refresh jobs
        </button>
      </div>
      {error && <div className="alert alert-error">{error}</div>}
      <div className="jobs-layout">
        <div className="panel job-list">
          {jobs.map((job) => (
            <button
              key={`${job.projectId}-${job.manifest.id}`}
              className={selected?.manifest.id === job.manifest.id ? "selected" : ""}
              onClick={() => void inspect(job)}
            >
              <div>
                <strong>{job.manifest.source.path}</strong>
                <small>
                  {job.manifest.id} · {job.projectId}
                </small>
              </div>
              <Status
                tone={
                  job.manifest.state === "complete"
                    ? "ok"
                    : job.manifest.state === "failed"
                      ? "warn"
                      : "neutral"
                }
              >
                {job.manifest.state}
              </Status>
            </button>
          ))}
          {jobs.length === 0 && <Empty>No jobs recorded for this selection.</Empty>}
        </div>
        <div className="panel job-detail">
          {selected ? (
            <>
              <div className="section-heading">
                <div>
                  <h2>{selected.manifest.source.path}</h2>
                  <p>{selected.manifest.outputPath}</p>
                </div>
                <Status tone={selected.manifest.state === "complete" ? "ok" : "warn"}>
                  {selected.manifest.state}
                </Status>
              </div>
              <div className="stage-row">
                {Object.entries(selected.manifest.stages).map(([name, stage]) => (
                  <div key={name} className={stage.status === "completed" ? "done" : stage.status}>
                    <i />
                    <span>{name}</span>
                  </div>
                ))}
              </div>
              <h3>Job log</h3>
              <pre>{log || "No log entries."}</pre>
            </>
          ) : (
            <Empty>Select a job to inspect its stages and log.</Empty>
          )}
        </div>
      </div>
    </section>
  );
}

function Settings({
  projects,
  setError,
}: {
  projects: Project[];
  setError: (value?: string) => void;
}) {
  const [trayMode, setTrayMode] = useState(false);
  return (
    <section className="stack">
      <div className="panel">
        <div className="section-heading">
          <div>
            <h2>Runtime settings</h2>
            <p>Shared configuration remains on disk and is never hidden in browser state.</p>
          </div>
        </div>
        <dl className="settings-list">
          <div>
            <dt>Network bind</dt>
            <dd>
              <code>127.0.0.1</code> only
            </dd>
          </div>
          <div>
            <dt>Project registry</dt>
            <dd>
              <code>config/sources.local.json</code>
            </dd>
          </div>
          <div>
            <dt>Registered roots</dt>
            <dd>{projects.length}</dd>
          </div>
          <div>
            <dt>Project contract</dt>
            <dd>
              <code>.homebrew-pipeline/config.json</code>
            </dd>
          </div>
          {isDesktopRuntime() && (
            <div>
              <dt>Close behavior</dt>
              <dd>
                <label className="checkbox inline-checkbox">
                  <input
                    type="checkbox"
                    checked={trayMode}
                    onChange={(event) => {
                      const enabled = event.target.checked;
                      setTrayMode(enabled);
                      void setDesktopTrayMode(enabled).catch((caught: unknown) =>
                        setError(caught instanceof Error ? caught.message : String(caught)),
                      );
                    }}
                  />
                  Keep running in the system tray
                </label>
              </dd>
            </div>
          )}
        </dl>
      </div>
      <div className="panel callout">
        <strong>Running in Docker?</strong>
        <p>
          A browser cannot grant the container host filesystem access. Mount each project under{" "}
          <code>/projects</code> first, then register that container path here. The source may stay
          read-only; mount writable state/output separately.
        </p>
      </div>
    </section>
  );
}

function Diagnostics() {
  const [health, setHealth] = useState<Record<string, unknown>>();
  const [error, setError] = useState<string>();
  const refresh = useCallback(async () => {
    try {
      setHealth(await api.health());
      setError(undefined);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);
  return (
    <section className="stack">
      <div className="section-heading">
        <div>
          <h2>Local service</h2>
          <p>Read-only runtime facts for troubleshooting.</p>
        </div>
        <button className="secondary" onClick={() => void refresh()}>
          Run checks
        </button>
      </div>
      {error && <div className="alert alert-error">{error}</div>}
      <div className="metric-grid">
        {health ? (
          Object.entries(health).map(([key, value]) => (
            <article className="metric" key={key}>
              <span>{key}</span>
              <strong>{typeof value === "object" ? JSON.stringify(value) : String(value)}</strong>
            </article>
          ))
        ) : (
          <Empty>Checking the local service…</Empty>
        )}
      </div>
      <div className="panel callout">
        <strong>Need full environment diagnostics?</strong>
        <p>
          Run <code>npm exec -- homebrew-pipeline doctor</code> for Node, npm, Homebrewery,
          Chromium, Poppler, ComfyUI, and source checks.
        </p>
      </div>
    </section>
  );
}
