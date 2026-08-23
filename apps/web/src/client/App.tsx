import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { api, type FolderWatch, type JobSummary, type Project } from "./api.js";
import {
  chooseProjectFolder,
  isDesktopRuntime,
  listenForDesktopProjectPaths,
  sendDesktopNotification,
  setDesktopTrayMode,
} from "./desktop.js";

const pages = [
  ["projects", "Projects"],
  ["sources", "Source browser"],
  ["build", "Build"],
  ["batch", "Batch build"],
  ["watch", "Folder watch"],
  ["jobs", "Jobs"],
  ["settings", "Settings"],
  ["diagnostics", "Diagnostics"],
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
  const [page, setPage] = useState<Page>("projects");
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [files, setFiles] = useState<string[]>([]);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();

  const refreshProjects = useCallback(async () => {
    try {
      const result = await api.projects();
      setProjects(result.projects);
      if (!projectId) {
        const first = result.projects.find((project) => project.available && project.configured);
        if (first) setProjectId(first.id);
      }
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

  const registerNativePath = useCallback(
    async (root: string) => {
      try {
        const existing = projects.find((project) => project.root === root);
        if (existing) {
          setProjectId(existing.id);
          setPage("sources");
          return;
        }
        const basename = root.split(/[\\/]/).filter(Boolean).at(-1) ?? "project";
        const stem =
          basename
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "") || "project";
        let id = stem;
        let suffix = 2;
        while (projects.some((project) => project.id === id)) id = `${stem}-${suffix++}`;
        await api.addProject({ id, root, readOnly: false });
        await refreshProjects();
        setProjectId(id);
        setPage("sources");
        setNotice(`Registered ${id} from the native folder picker`);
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
        {page === "projects" && (
          <Projects
            projects={projects}
            onRefresh={refreshProjects}
            onSelect={(id) => {
              setProjectId(id);
              setPage("sources");
            }}
            setNotice={setNotice}
            setError={setError}
            onChooseNative={() =>
              void chooseProjectFolder().then((root) => {
                if (typeof root === "string") void registerNativePath(root);
              })
            }
          />
        )}
        {page === "sources" && (
          <Sources
            projects={projects}
            projectId={projectId}
            setProjectId={setProjectId}
            files={files}
            onBuild={(file) => {
              sessionStorage.setItem("brew-selected-file", file);
              setPage("build");
            }}
          />
        )}
        {page === "build" && (
          <Build
            projects={projects}
            projectId={projectId}
            setProjectId={setProjectId}
            files={files}
            setNotice={setNotice}
            setError={setError}
          />
        )}
        {page === "batch" && (
          <Batch
            projects={projects}
            projectId={projectId}
            setProjectId={setProjectId}
            setNotice={setNotice}
            setError={setError}
          />
        )}
        {page === "watch" && (
          <WatchFolders
            projects={projects}
            projectId={projectId}
            setProjectId={setProjectId}
            setNotice={setNotice}
            setError={setError}
          />
        )}
        {page === "jobs" && (
          <Jobs projectId={projectId} projects={projects} setProjectId={setProjectId} />
        )}
        {page === "settings" && <Settings projects={projects} setError={setError} />}
        {page === "diagnostics" && <Diagnostics />}
      </main>
    </div>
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
              <h3>{project.id}</h3>
              <Status tone={project.available && project.configured ? "ok" : "warn"}>
                {project.available && project.configured ? "Ready" : "Needs attention"}
              </Status>
            </div>
            <code>{project.root}</code>
            <p>
              {project.error ??
                (project.readOnly
                  ? "Read-only source; output stays in configured writable storage."
                  : "Writable source registered.")}
            </p>
            <button
              disabled={!project.available || !project.configured}
              onClick={() => onSelect(project.id)}
            >
              Browse sources
            </button>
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
  projects,
  projectId,
  setProjectId,
  files,
  setNotice,
  setError,
}: {
  projects: Project[];
  projectId: string;
  setProjectId: (id: string) => void;
  files: string[];
  setNotice: (value?: string) => void;
  setError: (value?: string) => void;
}) {
  const [file, setFile] = useState(() => sessionStorage.getItem("brew-selected-file") ?? "");
  const [prompt, setPrompt] = useState("");
  const [seed, setSeed] = useState("");
  const [rewrite, setRewrite] = useState("");
  const [aiImagePrompt, setAiImagePrompt] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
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
      await sendDesktopNotification("BrewVault build complete", result.outputPath ?? file);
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
