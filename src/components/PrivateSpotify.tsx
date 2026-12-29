"use client";

import { useEffect, useState, useRef } from "react";
import { parseHistoryRecords } from "@/lib/history-parser";
import { privatePlay, type PrivateSummary } from "@/lib/private-play";

async function request(action: string, signal: AbortSignal, plays?: unknown[]) {
  const res = await fetch("/api/owner/private-history", {
    method:"POST", cache:"no-store", signal, headers:{"Content-Type":"application/json"},
    body:JSON.stringify({action,plays}),
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

function HistoryPanel({close}: {close: () => void}) {
  const [summary,setSummary] = useState<PrivateSummary>();
  const [playing,setPlaying] = useState("Checking playback…");
  const [status,setStatus] = useState("Opening local history…");
  const [busy,setBusy] = useState(false);
  const controller = useRef<AbortController | null>(null);

  useEffect(() => {
    const current = new AbortController();
    controller.current = current;
    const {signal} = current;
    const hide = () => { if (document.hidden) close(); };
    document.addEventListener("visibilitychange",hide);
    const live = async () => {
      try {
        const {live} = await request("live",signal);
        setPlaying(live ? live.trackName + " · " + live.artistName : "Nothing playing");
      } catch (e) {
        if (!signal.aborted && e instanceof Error && e.message === "401") close();
        setPlaying("Playback unavailable");
      }
    };
    const sync = async () => {
      try {
        const result = await request("sync",signal);
        setSummary(result);
        setStatus("Synced " + new Date().toLocaleTimeString() + " · " + result.added + " new");
      } catch {
        setStatus("Sync unavailable · showing saved plays");
        try { setSummary(await request("read",signal)); }
        catch { setSummary(undefined); setStatus("Local history unavailable. Check sign-in and encryption settings."); }
      }
    };
    void live();
    void sync();
    const playback = setInterval(live,30000);
    const history = setInterval(sync,300000);
    return () => {
      current.abort();
      clearInterval(playback);
      clearInterval(history);
      document.removeEventListener("visibilitychange",hide);
    };
  },[close]);

  async function importFiles(files: File[]) {
    const signal = controller.current?.signal;
    if (!signal || !files.length) return;
    setBusy(true);
    let added = 0;
    try {
      for (const file of files) {
        if (file.size > 64 * 1024 * 1024) throw new Error();
        const rows = JSON.parse(await file.text());
        if (!Array.isArray(rows)) throw new Error();
        const plays = parseHistoryRecords(rows.filter(row => row && row.incognito_mode !== true)).map(privatePlay);
        for (let i=0; i<plays.length; i+=2000) {
          setStatus("Importing · " + added.toLocaleString() + " new plays");
          const result = await request("import",signal,plays.slice(i,i+2000));
          added += result.added;
          setSummary(result);
        }
      }
      setStatus("Import complete · " + added.toLocaleString() + " new plays");
    } catch {
      setStatus("Import stopped after " + added + " new plays. Check the JSON and connection, then retry.");
    } finally { setBusy(false); }
  }

  return <div className="mt-3 border-t border-[var(--border)] pt-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <strong className="text-sm">Now playing · {playing}</strong>
      <label className="cursor-pointer text-[var(--music-accent)] focus-within:underline">
        {busy ? "Importing…" : "Import extended history (.json)"}
        <input className="sr-only" type="file" multiple accept=".json" disabled={busy}
          onChange={e => {void importFiles(Array.from(e.target.files ?? [])); e.target.value = "";}} />
      </label>
    </div>
    <p role="status" className="my-2">{status}</p>
    {summary && <div className="grid gap-5 sm:grid-cols-2">
      <div><strong>Recent tracks · {summary.count.toLocaleString()} saved plays</strong>
        {summary.recent.map(p => <div className="mt-1 flex justify-between gap-3" key={p.trackId+p.playedAt}>
          <span className="truncate">{p.trackName} · {p.artistName}</span>
          <time className="shrink-0" dateTime={p.playedAt}>{new Date(p.playedAt).toLocaleString(undefined,{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"})}</time>
        </div>)}</div>
      <div><strong>Top artists · all saved plays</strong>
        {summary.artists.map(([name,count]) => <div className="mt-1 flex justify-between gap-3" key={name}>
          <span className="truncate">{name}</span><span>{count.toLocaleString()}</span>
        </div>)}</div>
    </div>}
    <p className="mt-3">Only this panel uses private data. The dashboard below shows sample data.</p>
  </div>;
}

export function PrivateSpotify() {
  const [open,setOpen] = useState(false);
  const close = useRef(() => setOpen(false)).current;
  return <section className="my-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 text-xs">
    <button type="button" aria-expanded={open} className="flex w-full items-center justify-between gap-3 text-left"
      onClick={() => setOpen(!open)}>
      <strong>Private Spotify · encrypted on this computer</strong>
      <span className="text-[var(--music-accent)]">{open ? "Hide & pause" : "Open & sync"}</span>
    </button>
    {open && <HistoryPanel close={close} />}
  </section>;
}
