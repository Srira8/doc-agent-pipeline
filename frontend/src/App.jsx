import { useRef, useState } from 'react'
import './App.css'

const AGENTS = [
  { id: 0, name: 'Extractor', description: 'Parses structured fields from document' },
  { id: 1, name: 'Validator', description: 'Checks completeness & consistency' },
  { id: 2, name: 'Decision',  description: 'Issues final verdict with reasoning' },
]

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp'])

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function ext(name) {
  const i = name.lastIndexOf('.')
  return i >= 0 ? name.slice(i).toLowerCase() : ''
}

function DocIcon() {
  return (
    <svg className="upload-zone__icon" viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <rect x="8" y="4" width="28" height="36" rx="3" stroke="currentColor" strokeWidth="2" />
      <path d="M30 4v10h10" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
      <line x1="14" y1="22" x2="34" y2="22" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <line x1="14" y1="28" x2="34" y2="28" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <line x1="14" y1="34" x2="26" y2="34" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  )
}

function StatusDot({ status }) {
  return <span className={`status-dot status-dot--${status}`} aria-hidden="true" />
}

function AgentCard({ agent, status, result }) {
  return (
    <div className={`agent-card agent-card--${status}`}>
      <div className="agent-card__header">
        <div className="agent-card__title-row">
          <StatusDot status={status} />
          <span className="agent-card__index">0{agent.id + 1}</span>
          <span className="agent-card__name">{agent.name}</span>
        </div>
        <p className="agent-card__desc">{agent.description}</p>
      </div>

      <div className="agent-card__body">
        {status === 'idle' && (
          <span className="agent-card__placeholder">Awaiting pipeline start…</span>
        )}
        {status === 'running' && (
          <div className="agent-card__running">
            <div className="loader" />
            <span>Processing document…</span>
          </div>
        )}
        {status === 'done' && result && (
          <pre className="agent-card__output">{JSON.stringify(result, null, 2)}</pre>
        )}
        {status === 'error' && (
          <span className="agent-card__error">Agent encountered an error.</span>
        )}
      </div>
    </div>
  )
}

function VerdictBadge({ verdict }) {
  if (!verdict) return null
  const cls = verdict === 'APPROVED' ? 'approved' : verdict === 'REJECTED' ? 'rejected' : 'flagged'
  return <span className={`verdict-badge verdict-badge--${cls}`}>{verdict}</span>
}

function FieldGrid({ fields }) {
  if (!fields) return null
  return (
    <div className="field-grid">
      {Object.entries(fields).map(([key, value]) => (
        <div key={key} className="field-item">
          <span className="field-key">{key.replace(/_/g, ' ')}</span>
          <span className="field-value">
            {Array.isArray(value)
              ? value.length > 0 ? value.join(', ') : '—'
              : value != null ? String(value) : '—'}
          </span>
        </div>
      ))}
    </div>
  )
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export default function App() {
  const [file, setFile]           = useState(null)
  const [previewUrl, setPreviewUrl] = useState(null)
  const [dragging, setDragging]   = useState(false)
  const [loading, setLoading]     = useState(false)
  const [statuses, setStatuses]   = useState(['idle', 'idle', 'idle'])
  const [results, setResults]     = useState(null)
  const [log, setLog]             = useState([])
  const logRef                    = useRef(null)
  const fileInputRef              = useRef(null)

  const addLog = (msg) => {
    const entry = { time: new Date().toLocaleTimeString('en-US', { hour12: false }), msg }
    setLog((prev) => {
      const next = [...prev, entry]
      setTimeout(() => {
        if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight
      }, 0)
      return next
    })
  }

  const setStatus = (idx, s) =>
    setStatuses((prev) => prev.map((cur, i) => (i === idx ? s : cur)))

  const acceptFile = (f) => {
    if (!f) return
    setFile(f)
    setResults(null)
    setLog([])
    setStatuses(['idle', 'idle', 'idle'])
    if (IMAGE_EXTS.has(ext(f.name))) {
      setPreviewUrl(URL.createObjectURL(f))
    } else {
      setPreviewUrl(null)
    }
  }

  const clearFile = () => {
    setFile(null)
    setPreviewUrl(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const onDragOver = (e) => { e.preventDefault(); setDragging(true) }
  const onDragLeave = () => setDragging(false)
  const onDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    const f = e.dataTransfer.files[0]
    if (f) acceptFile(f)
  }
  const onFileChange = (e) => {
    const f = e.target.files[0]
    if (f) acceptFile(f)
  }

  const runPipeline = async () => {
    if (loading || !file) return
    setLoading(true)
    setResults(null)
    setLog([])
    setStatuses(['idle', 'idle', 'idle'])

    addLog(`File: ${file.name} (${formatSize(file.size)})`)
    addLog('Pipeline initialised.')
    addLog('Agent 1 — Extractor: extracting structured fields…')
    setStatus(0, 'running')

    try {
      const form = new FormData()
      form.append('file', file)

      const res = await fetch('https://doc-agent-pipeline.onrender.com/process', {
        method: 'POST',
        body: form,
      })

      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: 'Unknown server error' }))
        throw new Error(err.detail || `HTTP ${res.status}`)
      }

      const data = await res.json()

      setStatus(0, 'done')
      addLog('Agent 1 — Extractor: fields extracted ✓')
      await sleep(350)

      addLog('Agent 2 — Validator: validating extracted data…')
      setStatus(1, 'running')
      await sleep(700)
      setStatus(1, 'done')
      addLog('Agent 2 — Validator: validation complete ✓')
      await sleep(350)

      addLog('Agent 3 — Decision: issuing final verdict…')
      setStatus(2, 'running')
      await sleep(700)
      setStatus(2, 'done')
      addLog(`Agent 3 — Decision: verdict → ${data.verdict} ✓`)
      addLog('Pipeline complete.')

      setResults(data)
    } catch (err) {
      addLog(`✗ Error: ${err.message}`)
      setStatuses((prev) => prev.map((s) => (s === 'running' ? 'error' : s)))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header__inner">
          <div className="app-header__brand">
            <svg className="app-header__hex" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M12 2L21.39 7.5V16.5L12 22L2.61 16.5V7.5L12 2Z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
            <h1 className="app-header__title">DocAgent Pipeline</h1>
          </div>
          <p className="app-header__sub">3-Agent Autonomous Document Processing · Anthropic Claude</p>
        </div>
      </header>

      <main className="app-main">
        {/* Upload zone */}
        <section className="input-section">
          <label className="section-label">Document Input</label>

          {!file ? (
            <div
              className={`upload-zone${dragging ? ' upload-zone--dragging' : ''}`}
              onDragOver={onDragOver}
              onDragLeave={onDragLeave}
              onDrop={onDrop}
              onClick={() => fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && fileInputRef.current?.click()}
            >
              <DocIcon />
              <span className="upload-zone__primary">Drop any document here</span>
              <span className="upload-zone__sub">PDF, image, Word, Excel, CSV — anything with data</span>
              <input
                ref={fileInputRef}
                type="file"
                className="upload-zone__input"
                onChange={onFileChange}
                tabIndex={-1}
              />
            </div>
          ) : (
            <div className="file-preview">
              {previewUrl && (
                <img
                  src={previewUrl}
                  alt="Preview"
                  className="file-preview__thumb"
                />
              )}
              <div className="file-preview__info">
                <span className="file-preview__name">{file.name}</span>
                <span className="file-preview__size">{formatSize(file.size)}</span>
              </div>
              <button
                className="file-preview__clear"
                onClick={clearFile}
                type="button"
                aria-label="Remove file"
              >
                ✕
              </button>
            </div>
          )}

          <button
            className={`run-btn${loading ? ' run-btn--loading' : ''}`}
            onClick={runPipeline}
            disabled={loading || !file}
            type="button"
          >
            {loading ? (
              <><span className="run-btn__spinner" aria-hidden="true" />Processing…</>
            ) : (
              <>
                <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="run-btn__icon">
                  <path d="M3 2l11 6-11 6V2z" />
                </svg>
                Run Pipeline
              </>
            )}
          </button>
        </section>

        {/* Agent cards */}
        <section className="agents-section" aria-label="Agent outputs">
          {AGENTS.map((agent, i) => (
            <AgentCard
              key={agent.id}
              agent={agent}
              status={statuses[i]}
              result={results ? [results.extractor, results.validator, results.decision][i] : null}
            />
          ))}
        </section>

        {/* Bottom row: log + results */}
        <section className="bottom-section">
          <div className="log-panel">
            <div className="log-panel__title">Activity Log</div>
            <div className="log-panel__body" ref={logRef}>
              {log.length === 0 ? (
                <span className="log-panel__empty">No activity yet.</span>
              ) : (
                log.map((entry, i) => (
                  <div key={i} className="log-entry">
                    <span className="log-entry__time">{entry.time}</span>
                    <span className="log-entry__msg">{entry.msg}</span>
                  </div>
                ))
              )}
            </div>
          </div>

          {results && (
            <div className="results-panel">
              <div className="results-panel__header">
                <div className="results-panel__title-group">
                  <span className="results-panel__title">Final Result</span>
                  {results.filename && (
                    <span className="results-panel__filename">
                      {results.filename}
                      {results.file_type && (
                        <span className="results-panel__filetype">.{results.file_type}</span>
                      )}
                    </span>
                  )}
                </div>
                <VerdictBadge verdict={results.verdict} />
              </div>

              {results.decision?.reasoning && (
                <p className="results-panel__reasoning">{results.decision.reasoning}</p>
              )}

              <div className="results-panel__section-label">Extracted Fields</div>
              <FieldGrid fields={results.extractor} />

              {results.decision?.action_items?.length > 0 && (
                <>
                  <div className="results-panel__section-label" style={{ marginTop: '1.25rem' }}>
                    Action Items
                  </div>
                  <ul className="action-list">
                    {results.decision.action_items.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
        </section>
      </main>
    </div>
  )
}
