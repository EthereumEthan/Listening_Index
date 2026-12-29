"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  X,
  Check,
  AlertTriangle,
  Loader2,
  Upload,
  Download,
  Trash2,
} from "lucide-react";
import { extractAudioHistoryEntries, isAudioHistoryFilename } from "@/lib/zip-utils";
import { parseHistoryRecords } from "@/lib/history-parser";
import {
  buildImportDryRunSummary,
  detectHistoryFormat,
  parseExternalHistoryText,
  type ImportDryRunSummary,
  type NormalizedImportPlay,
} from "@/lib/history-importers";
import { exportFullBackupJson } from "@/lib/export-utils";
import { loadQolPrefs } from "@/lib/qol-prefs";
import {
  CatalogEnrichmentCard,
  EnrichmentProgress,
} from "./CatalogEnrichmentCard";
import { HistoryDropzone } from "./HistoryDropzone";
import { useBodyScrollLock } from "@/lib/hooks/useBodyScrollLock";
import { useDialogFocus } from "@/lib/hooks/useDialogFocus";
import { MODAL_EXIT_MS, modalBackdropClass, modalPanelClass, modalPhase } from "@/lib/modal-motion";
import { withRevealCap } from "@/lib/motion";
import { classifyHistoryFile, resolveImportOutcome, stepOnOpen, type UploadStep } from "./upload-outcome";

const FORMAT_LABELS: Record<ImportDryRunSummary["format"], string> = {
  spotify: "Spotify extended",
  "lastfm-csv": "Last.fm CSV",
  "apple-csv": "Apple Music CSV",
  "listenbrainz-json": "ListenBrainz JSON/JSONL",
  unknown: "Unknown format",
};

interface DryRunState {
  files: File[];
  uploadableFiles: File[];
  fileCount: number;
  summary: ImportDryRunSummary;
  externalPlays: NormalizedImportPlay[];
  skippedFiles: number;
  basicExportFiles: number;
}

/** Longest the first open waits for enrichment progress before showing the panel. */
const ENRICHMENT_REVEAL_CAP_MS = 250;

interface UploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploadComplete?: () => void;
  isDbConfigured: boolean;
}

export const UploadModal: React.FC<UploadModalProps> = ({
  isOpen,
  onClose,
  onUploadComplete,
  isDbConfigured,
}) => {
  const [step, setStep] = useState<UploadStep>("idle");
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [errorMessage, setErrorMessage] = useState<string>("");

  // Lock document body scroll while upload modal is open
  useBodyScrollLock(isOpen);

  // Ingestion Progress
  const [stage1Current, setStage1Current] = useState<number>(0);
  const [stage1Total, setStage1Total] = useState<number>(0);

  // Overall Database Catalog Enrichment Status
  const [enrichmentProgress, setEnrichmentProgress] = useState<EnrichmentProgress | null>(null);
  const [isEnrichmentPending, setIsEnrichmentPending] = useState(false);
  const [enrichmentStatusNote, setEnrichmentStatusNote] = useState<string | null>(null);
  const enrichmentProgressRef = useRef<EnrichmentProgress | null>(null);
  enrichmentProgressRef.current = enrichmentProgress;

  // Dry-run inspection & local backup state
  const [dryRun, setDryRun] = useState<DryRunState | null>(null);
  const [isDryRunLoading, setIsDryRunLoading] = useState(false);
  const [dryRunError, setDryRunError] = useState<string | null>(null);
  const [backupNote, setBackupNote] = useState<string | null>(null);

  const fetchEnrichmentProgress = useCallback(async (manual = false) => {
    if (!isDbConfigured) return;
    setIsEnrichmentPending(true);
    try {
      const res = await fetch("/api/upload/enrich", { method: "GET" });
      if (res.ok) {
        const data = await res.json();
        if (data.progress) {
          setEnrichmentProgress(data.progress);
        }
        if (manual) {
          const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
          setEnrichmentStatusNote(`Checked at ${time}`);
        }
      } else if (manual) {
        setEnrichmentStatusNote(`Refresh failed (HTTP ${res.status}) · retry`);
      }
    } catch {
      if (manual) {
        setEnrichmentStatusNote("Network error · click refresh to retry");
      }
    } finally {
      setIsEnrichmentPending(false);
    }
  }, [isDbConfigured]);

  // Summary Metrics
  const [summary, setSummary] = useState<{
    totalPlays: number;
    newPlays: number;
    skippedNote: string | null;
  }>({
    totalPlays: 0,
    newPlays: 0,
    skippedNote: null,
  });

  const isProcessingRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // Animation transition states
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isVisible, setIsVisible] = useState(false);

  useDialogFocus(isOpen && shouldRender, panelRef);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let raf1: number | undefined;
    let raf2: number | undefined;
    let cancelled = false;
    const reveal = () => {
      if (cancelled) return;
      raf1 = window.requestAnimationFrame(() => {
        raf2 = window.requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
    };
    if (isOpen) {
      setShouldRender(true);
      if (!isDbConfigured) {
        reveal();
      } else if (enrichmentProgressRef.current) {
        // Known progress shows at once and refreshes in place
        fetchEnrichmentProgress();
        reveal();
      } else {
        // First open: hold the panel so the status card arrives with everything else
        withRevealCap(fetchEnrichmentProgress(), ENRICHMENT_REVEAL_CAP_MS).then(reveal);
      }
    } else {
      setIsVisible(false);
      timer = setTimeout(() => setShouldRender(false), MODAL_EXIT_MS);
    }
    return () => {
      cancelled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (raf1 !== undefined) window.cancelAnimationFrame(raf1);
      if (raf2 !== undefined) window.cancelAnimationFrame(raf2);
    };
  }, [isOpen, isDbConfigured, fetchEnrichmentProgress]);

  // Reopening after a finished import shows the dropzone again
  useEffect(() => {
    if (isOpen) setStep((current) => stepOnOpen(current));
  }, [isOpen]);

  // Handle ESC key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isOpen && !isProcessingRef.current) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  /**
   * Inspects selected files before ingestion to show a dry-run preview,
   * duplicate/zero-ms anomaly counts, and normalized external format rows.
   */
  const inspectFilesForDryRun = async (files: File[]) => {
    setIsDryRunLoading(true);
    setDryRunError(null);
    setDryRun(null);

    try {
      const spotifyRows: Array<{
        ts?: string;
        endTime?: string;
        ms_played?: number;
        msPlayed?: number;
        master_metadata_track_name?: string | null;
        trackName?: string;
        master_metadata_album_artist_name?: string | null;
        artistName?: string;
      }> = [];
      const externalPlays: NormalizedImportPlay[] = [];
      const uploadableFiles: File[] = [];
      let detectedFormat: ImportDryRunSummary["format"] = "unknown";
      let skippedFiles = 0;
      let basicExportFiles = 0;
      let sourceCount = 0;

      for (const file of files) {
        const lower = file.name.toLowerCase();
        if (lower.endsWith(".zip")) {
          uploadableFiles.push(file);
          const arrayBuffer = await file.arrayBuffer();
          const entries = await extractAudioHistoryEntries(arrayBuffer);
          for (const entry of entries) {
            sourceCount++;
            const text = await entry.readText();
            const classified = classifyHistoryFile(text);
            if (classified.kind !== "history") {
              skippedFiles++;
              if (classified.kind === "basic-export") basicExportFiles++;
              continue;
            }
            detectedFormat = "spotify";
            for (const row of classified.rows) {
              if (row && typeof row === "object") {
                spotifyRows.push(row as (typeof spotifyRows)[number]);
              }
            }
          }
        } else if (lower.endsWith(".csv") || lower.endsWith(".jsonl")) {
          sourceCount++;
          const text = await file.text();
          const parsed = parseExternalHistoryText(file.name, text);
          if (parsed.format !== "unknown" && detectedFormat === "unknown") {
            detectedFormat = parsed.format;
          }
          if (parsed.plays.length === 0) {
            skippedFiles++;
          } else {
            externalPlays.push(...parsed.plays);
          }
        } else if (lower.endsWith(".json")) {
          sourceCount++;
          const text = await file.text();
          const fmt = detectHistoryFormat(file.name, text);
          if (fmt === "listenbrainz-json") {
            const parsed = parseExternalHistoryText(file.name, text);
            if (detectedFormat === "unknown") detectedFormat = "listenbrainz-json";
            if (parsed.plays.length === 0) {
              skippedFiles++;
            } else {
              externalPlays.push(...parsed.plays);
            }
          } else {
            const classified = classifyHistoryFile(text);
            if (classified.kind === "history") {
              uploadableFiles.push(file);
              detectedFormat = "spotify";
              for (const row of classified.rows) {
                if (row && typeof row === "object") {
                  spotifyRows.push(row as (typeof spotifyRows)[number]);
                }
              }
            } else {
              skippedFiles++;
              if (classified.kind === "basic-export") basicExportFiles++;
            }
          }
        } else {
          skippedFiles++;
        }
      }

      const combinedRows = [...spotifyRows, ...externalPlays];
      const summaryFormat: ImportDryRunSummary["format"] =
        spotifyRows.length > 0 ? "spotify" : detectedFormat;
      const previewSummary = buildImportDryRunSummary(summaryFormat, combinedRows);

      setDryRun({
        files,
        uploadableFiles,
        fileCount: sourceCount || files.length,
        summary: previewSummary,
        externalPlays,
        skippedFiles,
        basicExportFiles,
      });
    } catch (err: unknown) {
      setDryRunError(
        err instanceof Error ? err.message : "Could not inspect the selected files."
      );
    } finally {
      setIsDryRunLoading(false);
    }
  };

  const handleDownloadNormalizedJson = () => {
    if (!dryRun || dryRun.externalPlays.length === 0) return;
    const blob = new Blob([JSON.stringify(dryRun.externalPlays, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    const stamp = new Date().toISOString().slice(0, 10);
    anchor.download = `spotify-compatible-history-${stamp}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  };

  const handleExportLocalBackup = () => {
    const root = typeof document !== "undefined" ? document.documentElement : null;
    exportFullBackupJson({
      version: 1,
      theme: root?.getAttribute("data-theme") ?? null,
      qolPrefs: loadQolPrefs(),
      enrichmentProgress,
      lastImportSummary: summary.totalPlays > 0 ? summary : null,
      lastDryRun: dryRun
        ? {
            fileCount: dryRun.fileCount,
            summary: dryRun.summary,
            skippedFiles: dryRun.skippedFiles,
            basicExportFiles: dryRun.basicExportFiles,
          }
        : null,
    });
    setBackupNote("Backup JSON downloaded");
    setTimeout(() => setBackupNote(null), 2500);
  };

  /**
   * Main File Ingestion: Ingests all qualified plays into PostgreSQL.
   * Completely decoupled from Spotify metadata enrichment.
   */
  const processFiles = async (files: File[]) => {
    isProcessingRef.current = true;
    setStep("inspecting");
    setStatusMessage("Inspecting uploaded files...");
    setErrorMessage("");
    setStage1Current(0);
    setStage1Total(0);

    try {
      const tasks: Array<{ name: string; getText: () => Promise<string> }> = [];

      for (const file of files) {
        if (file.name.toLowerCase().endsWith(".zip")) {
          setStatusMessage(`Decompressing archive: ${file.name}...`);
          const arrayBuffer = await file.arrayBuffer();
          const entries = await extractAudioHistoryEntries(arrayBuffer);
          for (const entry of entries) {
            tasks.push({
              name: entry.filename,
              getText: () => entry.readText(),
            });
          }
        } else if (file.name.toLowerCase().endsWith(".json")) {
          // Accept any non-hidden json file selected by the user
          if (isAudioHistoryFilename(file.name) || !file.name.startsWith(".")) {
            tasks.push({
              name: file.name,
              getText: () => file.text(),
            });
          }
        }
      }

      if (tasks.length === 0) {
        throw new Error(
          "No valid audio history files found. Upload your Spotify .zip export or JSON files starting with 'Streaming_History_Audio' or 'endsong_'."
        );
      }

      setStatusMessage(`Found ${tasks.length} history source file(s). Ingesting plays...`);
      setStep("stage1");

      let totalQualified = 0;
      let totalNew = 0;
      let skippedFiles = 0;
      let basicExportFiles = 0;

      for (let i = 0; i < tasks.length; i++) {
        const task = tasks[i];
        setStatusMessage(`Reading ${task.name} (${i + 1}/${tasks.length})...`);
        const jsonText = await task.getText();

        const file = classifyHistoryFile(jsonText);
        if (file.kind !== "history") {
          skippedFiles++;
          if (file.kind === "basic-export") basicExportFiles++;
          continue;
        }

        const plays = parseHistoryRecords(file.rows);
        totalQualified += plays.length;
        setStage1Total(totalQualified);

        // Stream plays in 1,000-item chunks
        const CHUNK_SIZE = 1000;
        for (let offset = 0; offset < plays.length; offset += CHUNK_SIZE) {
          const chunk = plays.slice(offset, offset + CHUNK_SIZE);
          setStatusMessage(
            `Ingesting plays from ${task.name}... (${offset + chunk.length}/${plays.length})`
          );

          const MAX_429_RETRIES = 3;
          let response: Response | null = null;
          for (let attempt = 0; attempt <= MAX_429_RETRIES; attempt++) {
            response = await fetch("/api/upload/history", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ plays: chunk }),
            });

            if (response.status !== 429 || attempt === MAX_429_RETRIES) {
              break;
            }

            const retryHeader = Number(response.headers.get("Retry-After"));
            const fallbackWaitSec = Math.min(60, 2 ** (attempt + 1));
            const waitSec =
              Number.isFinite(retryHeader) && retryHeader > 0
                ? Math.min(60, Math.ceil(retryHeader))
                : fallbackWaitSec;

            setStatusMessage(
              `Rate limit reached while ingesting ${task.name}. Retrying in ${waitSec}s...`
            );
            await new Promise((resolve) => setTimeout(resolve, waitSec * 1000));
          }

          if (!response || !response.ok) {
            const errData = response ? await response.json().catch(() => ({})) : {};
            throw new Error(
              errData.error || `HTTP ${response?.status ?? "error"} during ingestion`
            );
          }

          const resJson = await response.json();
          totalNew += resJson.newPlays || 0;
          setStage1Current((prev) => prev + chunk.length);
        }
      }

      const outcome = resolveImportOutcome({ qualifiedPlays: totalQualified, skippedFiles, basicExportFiles });
      if (!outcome.ok) {
        throw new Error(outcome.error);
      }

      setSummary({ totalPlays: totalQualified, newPlays: totalNew, skippedNote: outcome.skippedNote });
      setStep("completed");
      setStatusMessage("All streaming history successfully uploaded to your database!");
      fetchEnrichmentProgress();
      onUploadComplete?.();
    } catch (err: unknown) {
      console.error("[UPLOAD ERROR]", err);
      setStep("error");
      setErrorMessage(err instanceof Error ? err.message : "Upload failed unexpectedly");
    } finally {
      isProcessingRef.current = false;
    }
  };

  const handleReset = () => {
    setStep("idle");
    setStatusMessage("");
    setErrorMessage("");
    setStage1Current(0);
    setStage1Total(0);
    setDryRun(null);
    setDryRunError(null);
  };

  if (!shouldRender) return null;

  const phase = modalPhase(isOpen, isVisible);

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 md:p-6 overscroll-contain ${modalBackdropClass(phase)}`}
      aria-modal="true"
      aria-labelledby="upload-modal-title"
      role="dialog"
    >
      {/* Dimmed backdrop */}
      <div
        className="fixed inset-0 bg-black/85 backdrop-blur-xs overscroll-contain touch-none"
        onClick={() => {
          if (!isProcessingRef.current) onClose();
        }}
        onTouchMove={(e) => {
          e.preventDefault();
        }}
      />

      {/* Main Modal Window */}
      <div
        ref={panelRef}
        tabIndex={-1}
        className={`relative z-10 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden border border-[#26261F] bg-[#0A0A09] text-[#EDEDE8] shadow-2xl focus:outline-none ${modalPanelClass(phase)}`}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#1C1C1A] px-5 py-3.5 select-none shrink-0">
          <div className="flex items-center gap-2">
            <Upload className="w-4 h-4 text-music-accent" />
            <h2 id="upload-modal-title" className="font-mono text-[13px] text-[#EDEDE8]">
              Import listening history
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isProcessingRef.current}
              className="text-[#6A6A64] hover:text-[#EDEDE8] motion-hover p-1 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed focus-ring"
              title="Close modal (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-5 sm:p-6 space-y-5 font-mono text-[12px] overflow-y-auto overscroll-contain scrollbar-hidden">
          {/* Always-Visible Database Enrichment Status Bar */}
          {isDbConfigured && enrichmentProgress ? (
            <CatalogEnrichmentCard
              progress={enrichmentProgress}
              onRefresh={() => fetchEnrichmentProgress(true)}
              isRefreshing={isEnrichmentPending}
              statusNote={enrichmentStatusNote}
            />
          ) : isDbConfigured && isEnrichmentPending ? (
            /* A fetch slower than the reveal cap keeps the card's space so nothing below shifts */
            <div data-enrichment-slot aria-hidden="true" className="invisible">
              <CatalogEnrichmentCard progress={{ total: 0, enriched: 0, pending: 0 }} />
            </div>
          ) : null}

          {!isDbConfigured ? (
            /* Locked Gate State */
            <div className="border border-[#3A2222] bg-[#140D0D] p-4 text-[#FF7A7A] space-y-2">
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="w-4 h-4" />
                <span>Database not configured</span>
              </div>
              <p className="text-[12px] text-[#D49A9A] leading-relaxed">
                A connected PostgreSQL database (<code className="text-[#FFC4C4]">DATABASE_URL</code>) is
                required to store your streaming history.
              </p>
            </div>
          ) : (
            <div className="min-h-[340px] flex flex-col gap-4">
              {step === "idle" ? (
                /* Idle Drag & Drop Zone + Dry-Run Preview */
                <div className="space-y-4">
                  <HistoryDropzone
                    onFilesSelected={inspectFilesForDryRun}
                    isProcessing={isProcessingRef.current || isDryRunLoading}
                  />

                  {isDryRunLoading && (
                    <div className="border border-[#1C1C1A] bg-[#0E0E0D] p-3.5 flex items-center gap-2.5 text-[11px] text-[#A8A8A2]">
                      <Loader2 className="w-4 h-4 text-music-accent animate-spin shrink-0" />
                      <span>Building dry-run preview and checking duplicates...</span>
                    </div>
                  )}

                  {dryRunError && (
                    <div className="border border-[#3A2222] bg-[#140D0D] p-3 text-[#FFB3B3] text-[11px] break-words">
                      {dryRunError}
                    </div>
                  )}

                  {dryRun && (
                    <div className="border border-[#26261F] bg-[#0E0E0D] p-3.5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-[#EDEDE8] font-bold text-[12px] truncate">
                            Dry-run preview
                          </span>
                          <span className="px-1.5 py-0.5 border border-[#26261F] bg-[#141413] text-music-accent text-[10px] shrink-0">
                            {FORMAT_LABELS[dryRun.summary.format]}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDryRun(null);
                            setDryRunError(null);
                          }}
                          className="inline-flex items-center gap-1 text-[10.5px] text-[#6A6A64] hover:text-[#EDEDE8] cursor-pointer focus-ring shrink-0"
                          title="Clear selected files"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Clear</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                        <div className="border border-[#1C1C1A] bg-[#121211] p-2">
                          <span className="block text-[10px] text-[#6A6A64]">Total rows</span>
                          <span className="text-[#EDEDE8] font-bold tabular-nums">
                            {dryRun.summary.totalRows.toLocaleString()}
                          </span>
                        </div>
                        <div className="border border-[#1C1C1A] bg-[#121211] p-2">
                          <span className="block text-[10px] text-[#6A6A64]">Valid unique</span>
                          <span className="text-music-accent font-bold tabular-nums">
                            {dryRun.summary.validRows.toLocaleString()}
                          </span>
                        </div>
                        <div className="border border-[#1C1C1A] bg-[#121211] p-2">
                          <span className="block text-[10px] text-[#6A6A64]">Duplicates</span>
                          <span
                            className={`font-bold tabular-nums ${
                              dryRun.summary.skippedDuplicates > 0 ? "text-amber-400" : "text-[#A8A8A2]"
                            }`}
                          >
                            {dryRun.summary.skippedDuplicates.toLocaleString()}
                          </span>
                        </div>
                        <div className="border border-[#1C1C1A] bg-[#121211] p-2">
                          <span className="block text-[10px] text-[#6A6A64]">Zero-ms rows</span>
                          <span
                            className={`font-bold tabular-nums ${
                              dryRun.summary.zeroMsRows > 0 ? "text-amber-400" : "text-[#A8A8A2]"
                            }`}
                          >
                            {dryRun.summary.zeroMsRows.toLocaleString()}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[#8A8A82]">
                        <span>
                          {dryRun.fileCount} source {dryRun.fileCount === 1 ? "file" : "files"} ·{" "}
                          {dryRun.summary.uniqueArtists.toLocaleString()} unique artists
                        </span>
                        <span>
                          {dryRun.summary.earliestDate && dryRun.summary.latestDate
                            ? `${dryRun.summary.earliestDate} → ${dryRun.summary.latestDate}`
                            : "No date range detected"}
                        </span>
                      </div>

                      {(dryRun.summary.skippedDuplicates > 0 || dryRun.summary.zeroMsRows > 0) && (
                        <p className="text-[10.5px] text-amber-400/90 leading-relaxed">
                          Anomalies detected:{" "}
                          {dryRun.summary.skippedDuplicates.toLocaleString()} duplicate{" "}
                          {dryRun.summary.skippedDuplicates === 1 ? "entry" : "entries"} and{" "}
                          {dryRun.summary.zeroMsRows.toLocaleString()} zero-ms{" "}
                          {dryRun.summary.zeroMsRows === 1 ? "play" : "plays"} will be filtered or
                          deduplicated during import.
                        </p>
                      )}

                      {dryRun.skippedFiles > 0 && (
                        <p className="text-[10.5px] text-[#A8A8A2]">
                          {dryRun.skippedFiles}{" "}
                          {dryRun.skippedFiles === 1 ? "file was" : "files were"} skipped
                          {dryRun.basicExportFiles > 0
                            ? ` (${dryRun.basicExportFiles} basic Spotify export)`
                            : ""}
                          .
                        </p>
                      )}

                      {dryRun.externalPlays.length > 0 && (
                        <div className="space-y-2 pt-2 border-t border-[#1C1C1A]">
                          <div className="flex items-center justify-between gap-2 text-[10.5px]">
                            <span className="text-[#EDEDE8] font-bold">
                              Normalized external preview ({dryRun.externalPlays.length.toLocaleString()} rows)
                            </span>
                            <span className="text-[#6A6A64]">No Spotify track URIs</span>
                          </div>
                          <div className="space-y-1">
                            {dryRun.externalPlays.slice(0, 3).map((play, idx) => (
                              <div
                                key={`${play.ts}-${idx}`}
                                className="flex items-center justify-between gap-2 text-[10.5px] px-2 py-1 bg-[#141413] border border-[#1F1F1C]"
                              >
                                <span className="truncate text-[#EDEDE8]">
                                  {play.master_metadata_track_name}{" "}
                                  <span className="text-[#6A6A64]">
                                    — {play.master_metadata_album_artist_name}
                                  </span>
                                </span>
                                <span className="text-[#8A8A82] shrink-0 tabular-nums">
                                  {play.ts.slice(0, 10)} · {Math.round(play.ms_played / 1000)}s
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {dryRun.uploadableFiles.length > 0 && (
                          <button
                            type="button"
                            onClick={() => processFiles(dryRun.uploadableFiles)}
                            className="flex-1 min-w-[160px] flex items-center justify-center gap-2 py-2 px-3 bg-music-accent text-black font-bold hover:opacity-90 transition-opacity cursor-pointer focus-ring"
                          >
                            <Upload className="w-4 h-4" />
                            <span>
                              Import {dryRun.uploadableFiles.length}{" "}
                              {dryRun.uploadableFiles.length === 1 ? "file" : "files"} to database
                            </span>
                          </button>
                        )}
                        {dryRun.externalPlays.length > 0 && (
                          <button
                            type="button"
                            onClick={handleDownloadNormalizedJson}
                            className="flex-1 min-w-[180px] flex items-center justify-center gap-2 py-2 px-3 border border-[#3A3A32] bg-[#141413] text-[#EDEDE8] hover:border-music-accent hover:text-music-accent motion-hover cursor-pointer focus-ring"
                          >
                            <Download className="w-4 h-4" />
                            <span>Download Spotify-compatible JSON</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : step === "inspecting" || step === "stage1" ? (
                /* Upload & Ingestion Progress State */
                <div className="space-y-5 py-2">
                  <div className="flex items-center gap-3">
                    <Loader2 className="w-5 h-5 text-music-accent animate-spin flex-none" />
                    <div className="space-y-1 overflow-hidden">
                      <div className="flex items-center gap-2">
                        <span className="text-music-accent font-bold">
                          {step === "inspecting"
                            ? "Inspecting history files..."
                            : "Ingesting plays into database..."}
                        </span>
                      </div>
                      <p className="text-[#A8A8A2] text-[12px] truncate">{statusMessage}</p>
                    </div>
                  </div>

                  {/* Ingestion Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[11px] text-[#6A6A64]">
                      <span>Raw ingestion (qualified &ge; 30s)</span>
                      <span className="tabular-nums">
                        {stage1Total > 0
                          ? `${Math.round((stage1Current / stage1Total) * 100)}% (${stage1Current.toLocaleString()}/${stage1Total.toLocaleString()})`
                          : "--"}
                      </span>
                    </div>
                    <div className="h-2 w-full bg-[#181816] border border-[#26261F] overflow-hidden">
                      <div
                        className="h-full w-full origin-left bg-music-accent transition-transform duration-[var(--motion-medium)] ease-out-strong"
                        style={{
                          transform: `scaleX(${stage1Total > 0 ? Math.min(1, stage1Current / stage1Total) : 0})`,
                        }}
                      />
                    </div>
                  </div>

                  <p className="text-[11px] text-[#6A6A64] leading-relaxed">
                    Keep this modal open while chunks upload. Rate limits retry automatically with
                    backoff.
                  </p>
                </div>
              ) : step === "completed" ? (
                /* Completed State */
                <div className="space-y-4 py-2">
                  <div className="flex items-center gap-2.5 text-music-accent font-bold">
                    <Check className="w-5 h-5" />
                    <span>Upload successful</span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 border border-[#1C1C1A] bg-[#0E0E0D] p-3 text-[12px]">
                    <div>
                      <span className="text-[#6A6A64] block text-[11px]">Qualified plays</span>
                      <span className="text-[#EDEDE8] font-bold text-[14px] tabular-nums">
                        {summary.totalPlays.toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#6A6A64] block text-[11px]">New plays added</span>
                      <span className="text-music-accent font-bold text-[14px] tabular-nums">
                        {summary.newPlays.toLocaleString()}
                      </span>
                    </div>
                    <div>
                      <span className="text-[#6A6A64] block text-[11px]">Duplicates skipped</span>
                      <span className="text-[#A8A8A2] font-bold text-[14px] tabular-nums">
                        {Math.max(0, summary.totalPlays - summary.newPlays).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  <p className="text-[#A8A8A2] text-[12px] leading-relaxed">
                    All qualified stream events are saved in your database and immediately active on your dashboard.
                    Album artwork and track metadata will enrich automatically in the background and as you browse.
                  </p>

                  {summary.skippedNote && (
                    <p className="text-[#A8A8A2] text-[11px] leading-relaxed">{summary.skippedNote}</p>
                  )}

                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="w-full flex items-center justify-center gap-2 py-2.5 bg-music-accent text-black font-bold hover:opacity-90 transition-opacity cursor-pointer focus-ring"
                    >
                      <Check className="w-4 h-4" />
                      <span>View dashboard</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* Error State */
                <div className="space-y-3 py-2">
                  <div className="flex items-center gap-2 text-[#FF7A7A] font-bold">
                    <AlertTriangle className="w-5 h-5" />
                    <span>Upload failed</span>
                  </div>
                  <div className="border border-[#3A2222] bg-[#140D0D] p-3 text-[#FFB3B3] text-[12px] break-words">
                    {errorMessage}
                  </div>
                  <button
                    type="button"
                    onClick={handleReset}
                    className="w-full py-2 border border-[#3A3A32] bg-[#1A1A18] text-[#EDEDE8] hover:border-music-accent hover:text-music-accent motion-hover cursor-pointer focus-ring"
                  >
                    Try again
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer: local backup export (#96) */}
        <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-[#1C1C1A] bg-[#0E0E0D] font-mono text-[11px] shrink-0">
          <span className="text-[#6A6A64] truncate">
            {backupNote ?? "Local preferences & import snapshot"}
          </span>
          <button
            type="button"
            onClick={handleExportLocalBackup}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-[#26261F] text-[#A8A8A2] hover:text-[#EDEDE8] hover:border-[#3A3A32] bg-transparent cursor-pointer shrink-0 motion-hover focus-ring"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export backup JSON</span>
          </button>
        </div>
      </div>
    </div>
  );
};
