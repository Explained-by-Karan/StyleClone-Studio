import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AnalysisResult,
  BinaryStatus,
  CutTelemetry,
  HistoryItem,
  LogEntry,
  PipelineStep,
  SafeAppSettings,
  VideoMetadata,
} from '@shared/types';
import { TitleBar } from './components/TitleBar';
import { HistoryDrawer } from './components/HistoryDrawer';
import { HomeView } from './components/HomeView';
import { ProgressView } from './components/ProgressView';
import { DeliveryView } from './components/DeliveryView';
import { SettingsModal, SettingsTab } from './components/SettingsModal';
import { SubscribeModal } from './components/SubscribeModal';

type ViewMode = 'home' | 'progress' | 'delivery';

const INITIAL_STEPS: PipelineStep[] = [
  { id: 1, label: 'Fetching video metadata & transcript', status: 'pending' },
  { id: 2, label: 'Downloading video & extracting keyframes / cut-timing / audio telemetry', status: 'pending' },
  { id: 3, label: 'Stage 1 — Reverse-engineering single-video Style Blueprint', status: 'pending' },
  { id: 4, label: 'Stage 2 — Compiling standalone SKILL.md', status: 'pending' },
  { id: 5, label: 'Validating YAML frontmatter & saving file', status: 'pending' },
];

export const App: React.FC = () => {
  const [view, setView] = useState<ViewMode>('home');
  const [historyOpen, setHistoryOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('provider');
  const [subscribeOpen, setSubscribeOpen] = useState(false);

  const [settings, setSettings] = useState<SafeAppSettings | null>(null);
  const [binaries, setBinaries] = useState<BinaryStatus | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [downloadingBins, setDownloadingBins] = useState(false);

  // Active pipeline state
  const [lastUrl, setLastUrl] = useState<string>('');
  const [pipelineStatus, setPipelineStatus] = useState<'running' | 'completed' | 'error' | 'cancelled'>('running');
  const [steps, setSteps] = useState<PipelineStep[]>(INITIAL_STEPS);
  const [metadata, setMetadata] = useState<VideoMetadata | null>(null);
  const [telemetry, setTelemetry] = useState<CutTelemetry | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [pipelineError, setPipelineError] = useState<string | null>(null);

  // Active delivery state
  const [activeResult, setActiveResult] = useState<AnalysisResult | null>(null);
  const activeRunIdRef = useRef<string | null>(null);
  const lastCelebratedRunIdRef = useRef<string | null>(null);

  const celebrateCompletion = useCallback((runKey?: string) => {
    const key = runKey || activeRunIdRef.current || 'completed';
    if (lastCelebratedRunIdRef.current === key) return;
    lastCelebratedRunIdRef.current = key;
    setSubscribeOpen(true);
  }, []);

  // Initial load
  useEffect(() => {
    void (async () => {
      const [s, b, h] = await Promise.all([
        window.styleClone.getSettings(),
        window.styleClone.checkBinaries(),
        window.styleClone.getHistory(),
      ]);
      setSettings(s);
      setBinaries(b);
      setHistory(h);
    })();
  }, []);

  // Subscribe to real-time pipeline progress events
  useEffect(() => {
    const unsub = window.styleClone.onPipelineProgress((event) => {
      setSteps(event.steps);
      setPipelineStatus(event.status);
      if (event.metadata) setMetadata(event.metadata);
      if (event.telemetry) setTelemetry(event.telemetry);
      if (event.log) {
        setLogs((prev) => [...prev.slice(-300), event.log!]);
      }
      if (event.error) setPipelineError(event.error);

      if (event.status === 'completed') {
        if (event.result) {
          setActiveResult(event.result);
          setView('delivery');
        }
        void window.styleClone.getHistory().then(setHistory);
        celebrateCompletion(event.runId || event.result?.item.id);
      }
    });
    return unsub;
  }, [celebrateCompletion]);

  const openSettings = useCallback((tab: SettingsTab = 'provider') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);

  const handleStartAnalysis = useCallback(
    async (url: string) => {
      setLastUrl(url);
      setSteps(INITIAL_STEPS.map((s) => ({ ...s, status: 'pending', detail: undefined })));
      setMetadata(null);
      setTelemetry(null);
      setLogs([]);
      setPipelineError(null);
      setPipelineStatus('running');
      activeRunIdRef.current = null;
      setView('progress');

      try {
        const started = await window.styleClone.startAnalysis(url) as
          | { runId?: string; result?: AnalysisResult }
          | undefined;
        if (started?.runId) {
          activeRunIdRef.current = started.runId;
        }
        if (started?.result) {
          setActiveResult(started.result);
          void window.styleClone.getHistory().then(setHistory);
          setView('delivery');
          celebrateCompletion(started.runId || started.result.item.id);
        }
      } catch (err) {
        setPipelineStatus('error');
        setPipelineError((err as Error).message || 'Could not start analysis.');
      }
    },
    [celebrateCompletion]
  );

  const handleCancel = useCallback(async () => {
    await window.styleClone.cancelAnalysis();
  }, []);

  const handleSelectHistory = useCallback(async (id: string) => {
    const res = await window.styleClone.openHistoryItem(id);
    if (res) {
      setActiveResult(res);
      setView('delivery');
    }
  }, []);

  const handleDeleteHistory = useCallback(
    async (id: string) => {
      const next = await window.styleClone.deleteHistoryItem(id, false);
      setHistory(next);
      if (activeResult?.item.id === id) {
        setActiveResult(null);
        setView('home');
      }
    },
    [activeResult]
  );

  const handleResultUpdated = useCallback((updated: AnalysisResult) => {
    setActiveResult(updated);
    void window.styleClone.getHistory().then(setHistory);
  }, []);

  const handleQuickDownloadBinaries = useCallback(async () => {
    setDownloadingBins(true);
    try {
      const fresh = await window.styleClone.downloadBinaries();
      setBinaries(fresh);
    } catch {
      openSettings('media');
    } finally {
      setDownloadingBins(false);
    }
  }, [openSettings]);

  const handleGoHome = useCallback(() => {
    if (pipelineStatus === 'running' && view === 'progress') {
      // Allow jumping back to view progress or confirm? Staying non-destructive:
      setView('home');
    } else {
      setView('home');
    }
  }, [pipelineStatus, view]);

  return (
    <div className="h-screen w-screen flex flex-col bg-obsidian-950 text-zinc-100 overflow-hidden">
      <TitleBar
        historyOpen={historyOpen}
        onToggleHistory={() => setHistoryOpen((o) => !o)}
        onOpenSettings={() => openSettings('provider')}
        onGoHome={handleGoHome}
        settings={settings}
      />

      <div className="flex-1 flex overflow-hidden">
        <HistoryDrawer
          open={historyOpen}
          items={history}
          activeId={view === 'delivery' ? (activeResult?.item.id ?? null) : null}
          onSelect={handleSelectHistory}
          onDelete={handleDeleteHistory}
          onOpenOutputFolder={() => void window.styleClone.openFolder()}
        />

        <main className="flex-1 flex flex-col overflow-hidden">
          {view === 'home' && (
            <HomeView
              settings={settings}
              binaries={binaries}
              onStart={handleStartAnalysis}
              onOpenSettings={openSettings}
              onQuickDownloadBinaries={handleQuickDownloadBinaries}
              downloadingBins={downloadingBins}
            />
          )}

          {view === 'progress' && (
            <ProgressView
              status={pipelineStatus}
              steps={steps}
              metadata={metadata}
              telemetry={telemetry}
              logs={logs}
              error={pipelineError}
              onCancel={handleCancel}
              onBackHome={() => setView('home')}
              onRetry={() => {
                if (lastUrl) void handleStartAnalysis(lastUrl);
                else setView('home');
              }}
            />
          )}

          {view === 'delivery' && activeResult && (
            <DeliveryView
              result={activeResult}
              onAnalyzeAnother={() => {
                setActiveResult(null);
                setView('home');
              }}
              onResultUpdated={handleResultUpdated}
            />
          )}
        </main>
      </div>

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        settings={settings}
        binaries={binaries}
        onClose={() => setSettingsOpen(false)}
        onSaved={(next) => setSettings(next)}
        onBinariesUpdated={(next) => setBinaries(next)}
      />

      <SubscribeModal
        open={subscribeOpen}
        onClose={() => setSubscribeOpen(false)}
      />
    </div>
  );
};

export default App;
