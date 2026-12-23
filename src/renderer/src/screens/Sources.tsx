import { useMemo, useState } from 'react'
import {
  Activity,
  Check,
  CircleAlert,
  Download,
  Globe,
  Loader2,
  Pencil,
  Plug,
  Power,
  Puzzle,
  Radio,
  RefreshCw,
  Search as SearchIcon,
  Shield,
  Trash2
} from 'lucide-react'
import type { InstalledProvider, ProviderManifestEntry, ProviderTestResult } from '@shared/types'
import { OFFICIAL_REPO_URL } from '@shared/types'
import { timeAgo, typeLabel } from '@shared/util'
import { useApp, notifySourcesChanged } from '../store/app'
import { invalidateHomeCache } from '../lib/cache'
import { SmartImage } from '../components/SmartImage'
import { EmptyState } from '../components/EmptyState'
import { Modal } from '../components/Modal'
import { Segmented, Toggle } from '../components/controls'

type Tab = 'available' | 'installed'

function shortSha(sha?: string): string {
  if (!sha) return 'no checksum'
  return `${sha.slice(0, 10)}…${sha.slice(-4)}`
}

function manifestUrl(entry: ProviderManifestEntry, repoUrl: string): string {
  try {
    return new URL(entry.url, repoUrl).toString()
  } catch {
    return entry.url
  }
}

function manifestIconUrl(entry: ProviderManifestEntry, repoUrl: string): string | undefined {
  if (!entry.icon) return undefined
  try {
    return new URL(entry.icon, repoUrl).toString()
  } catch {
    return undefined
  }
}

export function Sources(): React.JSX.Element {
  const installed = useApp((s) => s.installed)
  const repo = useApp((s) => s.repo)
  const repoLoading = useApp((s) => s.repoLoading)
  const refreshRepo = useApp((s) => s.refreshRepo)
  const setRepoUrl = useApp((s) => s.setRepoUrl)
  const settings = useApp((s) => s.settings)
  const reloadInstalled = useApp((s) => s.reloadInstalled)
  const toast = useApp((s) => s.toast)

  const [tab, setTab] = useState<Tab>('available')
  const [query, setQuery] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [testing, setTesting] = useState<Record<string, boolean>>({})
  const [testResults, setTestResults] = useState<Record<string, ProviderTestResult>>({})
  const [removeTarget, setRemoveTarget] = useState<InstalledProvider | null>(null)
  const [repoModal, setRepoModal] = useState(false)
  const [draftUrl, setDraftUrl] = useState('')
  const [draftError, setDraftError] = useState<string | null>(null)
  const [repoSaving, setRepoSaving] = useState(false)

  const installedById = useMemo(() => {
    const map = new Map<string, InstalledProvider>()
    for (const p of installed) map.set(p.id, p)
    return map
  }, [installed])

  const available = (repo?.manifest?.sources ?? []).filter((s) => settings.showNsfw || !s.nsfw)
  const hiddenCount =
    (repo?.manifest?.sources.length ?? 0) -
    (repo?.manifest?.sources.filter((s) => settings.showNsfw || !s.nsfw).length ?? 0)
  const repoUrl = repo?.repoUrl || OFFICIAL_REPO_URL

  const needle = query.trim().toLowerCase()
  const filteredAvailable = useMemo(() => {
    if (!needle) return available
    return available.filter((s) =>
      [s.name, s.id, s.description, s.domain, s.lang, s.type]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(needle))
    )
  }, [available, needle])
  const filteredInstalled = useMemo(() => {
    if (!needle) return installed
    return installed.filter((p) =>
      [p.name, p.id, p.description, p.domain, p.lang, p.type]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(needle))
    )
  }, [installed, needle])

  const doInstall = async (id: string, name: string, verb: 'install' | 'update' | 'reinstall'): Promise<void> => {
    if (busyId) return
    setBusyId(id)
    setErrors((prev) => {
      const next = { ...prev }
      delete next[id]
      return next
    })
    try {
      await window.movexa.sources.install(id)
      await reloadInstalled()
      notifySourcesChanged()
      setTestResults((prev) => {
        const next = { ...prev }
        delete next[id]
        return next
      })
      toast(
        verb === 'update' ? `${name} updated` : verb === 'reinstall' ? `${name} reinstalled` : `${name} installed`,
        'success'
      )
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      setErrors((prev) => ({ ...prev, [id]: message }))
      toast(`${name}: ${message}`, 'error')
    } finally {
      setBusyId(null)
    }
  }

  const runTest = async (id: string): Promise<void> => {
    if (testing[id]) return
    setTesting((prev) => ({ ...prev, [id]: true }))
    try {
      const result = await window.movexa.sources.test(id)
      setTestResults((prev) => ({ ...prev, [id]: result }))
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [id]: {
          providerId: id,
          ok: false,
          ms: 0,
          message: err instanceof Error ? err.message : String(err)
        }
      }))
    } finally {
      setTesting((prev) => ({ ...prev, [id]: false }))
    }
  }

  const toggleEnabled = async (provider: InstalledProvider, enabled: boolean): Promise<void> => {
    try {
      await window.movexa.sources.setEnabled(provider.id, enabled)
      await reloadInstalled()
      notifySourcesChanged()
      toast(enabled ? `${provider.name} enabled` : `${provider.name} disabled`, 'info')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not toggle provider', 'error')
    }
  }

  const confirmRemove = async (): Promise<void> => {
    if (!removeTarget) return
    const target = removeTarget
    setRemoveTarget(null)
    try {
      await window.movexa.sources.uninstall(target.id)
      await reloadInstalled()
      notifySourcesChanged()
      invalidateHomeCache()
      setTestResults((prev) => {
        const next = { ...prev }
        delete next[target.id]
        return next
      })
      toast(`${target.name} removed`, 'info')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'Could not remove provider', 'error')
    }
  }

  const openRepoModal = (): void => {
    setDraftUrl(repo?.repoUrl || OFFICIAL_REPO_URL)
    setDraftError(null)
    setRepoModal(true)
  }

  const saveRepo = async (url?: string): Promise<void> => {
    const target = (url ?? draftUrl).trim()
    if (!/^https?:\/\//i.test(target)) {
      setDraftError('Enter a full http:// or https:// URL to an index.json manifest.')
      return
    }
    setRepoSaving(true)
    setDraftError(null)
    try {
      const state = await setRepoUrl(target)
      if (state && !state.error) {
        invalidateHomeCache()
        setRepoModal(false)
        toast('Provider repository updated', 'success')
      } else {
        setDraftError(state?.error || 'Could not load that repository manifest.')
      }
    } catch (err) {
      setDraftError(err instanceof Error ? err.message : 'Could not load that repository manifest.')
    } finally {
      setRepoSaving(false)
    }
  }

  return (
    <div className="screen sources-screen">
      <div className="sources-head">
        <div className="sources-head-left">
          <span className="src-icon-tile">
            <Puzzle size={23} />
          </span>
          <div>
            <h1 className="page-title">Sources</h1>
            <p className="page-sub">
              Providers come from a manifest, are pinned by SHA-256 and run unmodified in a sandboxed runtime.
            </p>
          </div>
        </div>
        <div className="page-head-actions">
          <button
            className="btn btn-glass btn-sm"
            onClick={() => void refreshRepo(true)}
            disabled={repoLoading}
          >
            <RefreshCw size={15} className={repoLoading ? 'spin' : ''} />
            {repoLoading ? 'Refreshing…' : 'Refresh manifest'}
          </button>
        </div>
      </div>

      <div className="repo-card">
        <div className="repo-card-main">
          <span className="repo-icon">
            <Radio size={20} />
          </span>
          <div className="repo-info">
            <div className="repo-name-row">
              <span className="repo-name">{repo?.manifest?.name || 'Provider repository'}</span>
              {repo?.manifest?.version && <span className="pill">manifest v{repo.manifest.version}</span>}
              {repo?.manifest?.providerRuntime && (
                <span className="pill pill-mono">{repo.manifest.providerRuntime}</span>
              )}
            </div>
            <div className="repo-url" title={repoUrl}>
              {repoUrl}
            </div>
            <div className="repo-status">
              {repo?.error ? (
                <span className="repo-status-err">
                  <CircleAlert size={14} />
                  {repo.manifest
                    ? `Offline — showing cached manifest. ${repo.error}`
                    : `Could not load manifest: ${repo.error}`}
                </span>
              ) : repo?.fetchedAt ? (
                <span>
                  <Check size={14} /> Manifest fetched {timeAgo(repo.fetchedAt)} · {repo.manifest?.sources.length ?? 0}{' '}
                  provider{(repo.manifest?.sources.length ?? 0) === 1 ? '' : 's'} listed
                  {repo.manifest?.updatedAt ? ` · updated ${repo.manifest.updatedAt}` : ''}
                </span>
              ) : repoLoading ? (
                <span>
                  <Loader2 size={14} className="spin" /> Fetching manifest…
                </span>
              ) : (
                <span>No manifest loaded yet.</span>
              )}
            </div>
          </div>
        </div>
        <div className="repo-card-actions">
          <button className="btn btn-glass btn-sm" onClick={openRepoModal}>
            <Pencil size={14} /> Change repository
          </button>
        </div>
      </div>

      <div className="sources-tabs">
        <Segmented<Tab>
          value={tab}
          onChange={setTab}
          options={[
            { value: 'available', label: `Available · ${available.length}`, icon: <Globe size={15} /> },
            { value: 'installed', label: `Installed · ${installed.length}`, icon: <Plug size={15} /> }
          ]}
        />
        <div className="src-search">
          <SearchIcon size={15} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={tab === 'available' ? 'Search available sources…' : 'Search installed sources…'}
            spellCheck={false}
          />
        </div>
        {hiddenCount > 0 && tab === 'available' && (
          <span className="sources-nsfw-note">
            {hiddenCount} NSFW provider{hiddenCount === 1 ? '' : 's'} hidden — enable “Show NSFW providers” in Settings
            to see {hiddenCount === 1 ? 'it' : 'them'}.
          </span>
        )}
      </div>

      {tab === 'available' && (
        <>
          {repoLoading && !repo?.manifest && (
            <div className="source-grid">
              {[0, 1, 2, 3].map((i) => (
                <div className="source-card" key={i}>
                  <div className="sk" style={{ width: 54, height: 54, borderRadius: 15 }} />
                  <div style={{ flex: 1 }}>
                    <div className="sk sk-line" style={{ width: '34%', height: 16 }} />
                    <div className="sk sk-line" style={{ width: '64%', height: 12, marginTop: 10 }} />
                  </div>
                </div>
              ))}
            </div>
          )}
          {!repoLoading && !repo?.manifest && (
            <EmptyState
              icon={CircleAlert}
              tone="error"
              title="The manifest couldn't be loaded"
              description={repo?.error || 'Check your internet connection and try refreshing the manifest.'}
            >
              <button className="btn btn-primary" onClick={() => void refreshRepo(true)}>
                <RefreshCw size={16} /> Retry
              </button>
            </EmptyState>
          )}
          {repo?.manifest && available.length === 0 && (
            <EmptyState
              icon={Radio}
              title="No providers in this manifest"
              description="This repository doesn't list any visible providers. Switch back to the official MOVEXA-PROVIDERS manifest or add a different repository."
            >
              <button className="btn btn-primary" onClick={() => void saveRepo(OFFICIAL_REPO_URL)} disabled={repoSaving}>
                Use official repository
              </button>
            </EmptyState>
          )}
          {repo?.manifest && available.length > 0 && (
            <>
              <div className="src-overline">
                <span>Available · {available.length} source{available.length === 1 ? '' : 's'}</span>
              </div>
              {filteredAvailable.length === 0 ? (
                <div className="src-empty-hint">No available sources match “{query}”.</div>
              ) : (
                <div className="source-grid">
                  {filteredAvailable.map((entry) => {
                    const inst = installedById.get(entry.id)
                    const hasUpdate = Boolean(
                      inst && entry.sha256 && inst.sha256 && entry.sha256.toLowerCase() !== inst.sha256.toLowerCase()
                    )
                    const busy = busyId === entry.id
                    const err = errors[entry.id]
                    const scriptUrl = manifestUrl(entry, repoUrl)
                    return (
                      <div className={`source-card ${inst ? 'is-installed' : ''}`} key={entry.id}>
                        <span className="source-icon">
                          <SmartImage
                            src={manifestIconUrl(entry, repoUrl)}
                            alt={entry.name}
                            fallbackLabel={entry.name}
                            fallbackMode="icon"
                          />
                        </span>
                        <div className="source-info">
                          <div className="source-name-row">
                            <span className="source-name">{entry.name}</span>
                            <span className="pill pill-mono">{entry.id}</span>
                            {entry.version && <span className="pill">v{entry.version}</span>}
                            {entry.type && <span className="pill">{typeLabel(entry.type)}</span>}
                            {entry.lang && <span className="pill pill-lang">{entry.lang.toUpperCase()}</span>}
                            {entry.nsfw && <span className="pill pill-danger">NSFW</span>}
                            {inst && !hasUpdate && (
                              <span className="pill pill-success">
                                <Check size={12} /> Installed
                              </span>
                            )}
                            {hasUpdate && <span className="pill pill-accent">Update available</span>}
                          </div>
                          <p className="source-desc">
                            {entry.description || 'No description provided by the manifest.'}
                          </p>
                          <div className="source-meta">
                            {entry.domain && (
                              <span>
                                <Globe size={12} /> {entry.domain}
                              </span>
                            )}
                            <span className="source-sha" title={entry.sha256 || 'No checksum'}>
                              <Shield size={12} /> sha256 {shortSha(entry.sha256)}
                            </span>
                            <span className="source-url" title={scriptUrl}>
                              {scriptUrl}
                            </span>
                          </div>
                          {err && (
                            <div className="source-error">
                              <CircleAlert size={14} /> {err}
                            </div>
                          )}
                        </div>
                        <div className="source-actions">
                          {!inst ? (
                            <button
                              className="btn btn-primary btn-sm"
                              disabled={busy || busyId !== null}
                              onClick={() => void doInstall(entry.id, entry.name, 'install')}
                            >
                              {busy ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
                              {busy ? 'Installing…' : 'Install'}
                            </button>
                          ) : hasUpdate ? (
                            <button
                              className="btn btn-primary btn-sm"
                              disabled={busy || busyId !== null}
                              onClick={() => void doInstall(entry.id, entry.name, 'update')}
                            >
                              {busy ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
                              {busy ? 'Updating…' : 'Update'}
                            </button>
                          ) : (
                            <button
                              className="btn btn-glass btn-sm"
                              disabled={busy || busyId !== null}
                              onClick={() => void doInstall(entry.id, entry.name, 'reinstall')}
                              title="Download again and verify the checksum"
                            >
                              {busy ? <Loader2 size={15} className="spin" /> : <RefreshCw size={15} />}
                              {busy ? 'Reinstalling…' : 'Reinstall'}
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </>
      )}

      {tab === 'installed' && (
        <>
          {installed.length === 0 ? (
            <EmptyState
              icon={Plug}
              title="No providers installed"
              description="Install a provider from the Available tab. MOVEXA verifies its SHA-256 checksum, loads it in the sandbox and runs a quick getInfo check before finishing."
            >
              <button className="btn btn-primary" onClick={() => setTab('available')}>
                Browse available providers
              </button>
            </EmptyState>
          ) : (
            <>
              <div className="src-overline">
                <span>Installed · {installed.length} source{installed.length === 1 ? '' : 's'}</span>
              </div>
              {filteredInstalled.length === 0 ? (
                <div className="src-empty-hint">No installed sources match “{query}”.</div>
              ) : (
                <div className="source-grid">
                  {filteredInstalled.map((p) => {
                    const busy = busyId === p.id
                    const isTesting = Boolean(testing[p.id])
                    const result = testResults[p.id]
                    return (
                      <div className={`source-card installed-card ${!p.enabled ? 'is-disabled' : ''}`} key={p.id}>
                        <span className="source-icon">
                          <SmartImage
                            src={p.iconUrl || undefined}
                            alt={p.name}
                            fallbackLabel={p.name}
                            fallbackMode="icon"
                          />
                        </span>
                        <div className="source-info">
                          <div className="source-name-row">
                            <span className="source-name">{p.name}</span>
                            <span className="pill pill-mono">{p.id}</span>
                            <span className="pill">v{p.version}</span>
                            {p.type && <span className="pill">{typeLabel(p.type)}</span>}
                            {p.lang && <span className="pill pill-lang">{p.lang.toUpperCase()}</span>}
                            {!p.enabled && <span className="pill">Disabled</span>}
                          </div>
                          <p className="source-desc">{p.description || 'Installed provider.'}</p>
                          <div className="source-meta">
                            {p.domain && (
                              <span>
                                <Globe size={12} /> {p.domain}
                              </span>
                            )}
                            <span className="source-sha" title={p.sha256}>
                              <Shield size={12} /> sha256 {shortSha(p.sha256)}
                            </span>
                            <span>Installed {timeAgo(p.updatedAt)}</span>
                          </div>
                          {result && (
                            <div className={`test-result ${result.ok ? 'ok' : 'fail'}`}>
                              {result.ok ? <Check size={14} /> : <CircleAlert size={14} />}
                              <span>
                                {result.message} <em>({result.ms} ms)</em>
                              </span>
                            </div>
                          )}
                        </div>
                        <div className="source-actions source-actions-col">
                          <div className="source-toggle-row">
                            <span className="source-toggle-label">
                              <Power size={13} /> {p.enabled ? 'Enabled' : 'Disabled'}
                            </span>
                            <Toggle
                              checked={p.enabled}
                              onChange={(v) => void toggleEnabled(p, v)}
                              label={`Enable ${p.name}`}
                            />
                          </div>
                          <div className="source-btn-row">
                            <button
                              className="btn btn-glass btn-sm"
                              disabled={isTesting || !p.enabled}
                              onClick={() => void runTest(p.id)}
                              title={p.enabled ? 'Run a live search test' : 'Enable the provider to test it'}
                            >
                              {isTesting ? <Loader2 size={14} className="spin" /> : <Activity size={14} />}
                              {isTesting ? 'Testing…' : 'Test'}
                            </button>
                            <button
                              className="btn btn-glass btn-sm"
                              disabled={busy}
                              onClick={() => void doInstall(p.id, p.name, 'reinstall')}
                              title="Download the latest script and verify checksum"
                            >
                              {busy ? <Loader2 size={14} className="spin" /> : <RefreshCw size={14} />}
                              {busy ? 'Updating…' : 'Update'}
                            </button>
                            <button
                              className="btn btn-glass btn-sm btn-danger-ghost"
                              disabled={busy}
                              onClick={() => setRemoveTarget(p)}
                            >
                              <Trash2 size={14} /> Remove
                            </button>
                          </div>
                          {errors[p.id] && (
                            <div className="source-error">
                              <CircleAlert size={14} /> {errors[p.id]}
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}
        </>
      )}

      {removeTarget && (
        <Modal
          title={`Remove ${removeTarget.name}?`}
          onClose={() => setRemoveTarget(null)}
          footer={
            <>
              <button className="btn btn-glass" onClick={() => setRemoveTarget(null)}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={() => void confirmRemove()}>
                <Trash2 size={15} /> Remove provider
              </button>
            </>
          }
        >
          <p className="modal-text">
            The provider script and its icon will be deleted from this PC. Your profiles, library, watch progress and
            history are not touched — you can reinstall the provider at any time.
          </p>
        </Modal>
      )}

      {repoModal && (
        <Modal
          title="Provider repository"
          subtitle="Point MOVEXA at any index.json manifest that follows the MOVEXA-PROVIDERS schema."
          onClose={() => !repoSaving && setRepoModal(false)}
          width={560}
          footer={
            <>
              <button
                className="btn btn-ghost"
                onClick={() => {
                  setDraftUrl(OFFICIAL_REPO_URL)
                  setDraftError(null)
                }}
                disabled={repoSaving}
              >
                Use official URL
              </button>
              <button className="btn btn-glass" onClick={() => setRepoModal(false)} disabled={repoSaving}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={() => void saveRepo()} disabled={repoSaving}>
                {repoSaving ? <Loader2 size={15} className="spin" /> : <Download size={15} />}
                {repoSaving ? 'Checking…' : 'Save & fetch'}
              </button>
            </>
          }
        >
          <label className="field-label" htmlFor="repo-url-input">
            Manifest URL
          </label>
          <input
            id="repo-url-input"
            className="text-input"
            value={draftUrl}
            spellCheck={false}
            onChange={(e) => {
              setDraftUrl(e.target.value)
              setDraftError(null)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void saveRepo()
            }}
            placeholder={OFFICIAL_REPO_URL}
            autoFocus
          />
          {draftError ? (
            <div className="source-error" style={{ marginTop: 12 }}>
              <CircleAlert size={14} /> {draftError}
            </div>
          ) : (
            <p className="modal-hint">
              The manifest must list providers with <code>id</code>, <code>url</code> and a <code>sha256</code>{' '}
              checksum. Entries without a checksum are refused.
            </p>
          )}
        </Modal>
      )}
    </div>
  )
}
