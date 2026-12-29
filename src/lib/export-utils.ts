import type { OverviewData, StreamLogItem } from "@/lib/types";
import { getThemeDefinition, type ThemeId } from "@/lib/themes";

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportStreamLogCsv(entries: StreamLogItem[], filename = "listening-index-log.csv"): void {
  const header = ["played_at", "title", "artist", "album", "duration_ms"];
  const rows = entries.map((e) =>
    [e.playedAt, e.title, e.artist, e.album, e.durationMs].map(escapeCsvCell).join(",")
  );
  triggerDownload(filename, [header.join(","), ...rows].join("\n"), "text/csv;charset=utf-8");
}

export function exportListeningJson(
  overview: OverviewData,
  entries: StreamLogItem[],
  siteTitle: string,
  filename = "listening-index-export.json"
): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    source: siteTitle,
    range: overview.range,
    metrics: overview.rawMetrics,
    topTracks: overview.topTracks,
    topArtists: overview.topArtists,
    topAlbums: overview.topAlbums,
    streamLog: entries,
  };
  triggerDownload(filename, JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Generates a clean, shareable receipt-style SVG card styled to the active theme.
 * Zero server cost, instant download — no waiting days for Spotify archives.
 */
export function buildListeningReceiptSvg(params: {
  title: string;
  ownerName: string;
  rangeLabel: string;
  overview: OverviewData;
  themeId?: ThemeId;
  accentColor: string;
}): { svg: string; width: number; height: number; filename: string } {
  const { title, ownerName, rangeLabel, overview, themeId, accentColor } = params;
  const theme = getThemeDefinition(themeId).preview;
  const tracks = overview.topTracks.slice(0, 10);
  const rowHeight = 28;
  const height = 250 + Math.max(tracks.length, 1) * rowHeight + 86;
  const width = 440;
  const nowStr = new Date().toISOString().slice(0, 10);

  const trackLines = tracks
    .map((t, i) => {
      const y = 228 + i * rowHeight;
      const name = escapeXml(t.name.length > 26 ? `${t.name.slice(0, 25)}…` : t.name);
      const artist = escapeXml(t.artist.length > 22 ? `${t.artist.slice(0, 21)}…` : t.artist);
      return `
        <text x="32" y="${y}" fill="${theme.muted}" font-size="11" font-family="ui-monospace, monospace">${String(i + 1).padStart(2, "0")}</text>
        <text x="60" y="${y}" fill="${theme.text}" font-size="12" font-family="ui-monospace, monospace">${name}</text>
        <text x="60" y="${y + 12}" fill="${theme.muted}" font-size="10" font-family="ui-monospace, monospace">${artist}</text>
        <text x="${width - 32}" y="${y}" text-anchor="end" fill="${accentColor}" font-size="11" font-family="ui-monospace, monospace">${t.plays}</text>
      `;
    })
    .join("");

  const footerY = height - 48;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="${theme.bg}"/>
  <rect x="16" y="16" width="${width - 32}" height="${height - 32}" fill="${theme.surface}" stroke="${theme.border}" stroke-width="1"/>
  <text x="${width / 2}" y="58" text-anchor="middle" fill="${theme.text}" font-size="22" font-weight="600" font-family="ui-monospace, monospace">${escapeXml(title)}<tspan fill="${accentColor}">.</tspan></text>
  <text x="${width / 2}" y="80" text-anchor="middle" fill="${theme.muted}" font-size="11" font-family="ui-monospace, monospace">${escapeXml(ownerName)} · ${escapeXml(rangeLabel)} · ${nowStr}</text>
  <line x1="32" y1="98" x2="${width - 32}" y2="98" stroke="${theme.border}" stroke-dasharray="3 3"/>
  <text x="32" y="122" fill="${theme.muted}" font-size="10" font-family="ui-monospace, monospace">Time</text>
  <text x="32" y="140" fill="${theme.text}" font-size="16" font-weight="600" font-family="ui-monospace, monospace">${escapeXml(overview.metrics[0])}</text>
  <text x="160" y="122" fill="${theme.muted}" font-size="10" font-family="ui-monospace, monospace">Tracks</text>
  <text x="160" y="140" fill="${theme.text}" font-size="16" font-weight="600" font-family="ui-monospace, monospace">${escapeXml(overview.metrics[1])}</text>
  <text x="292" y="122" fill="${theme.muted}" font-size="10" font-family="ui-monospace, monospace">Artists</text>
  <text x="292" y="140" fill="${theme.text}" font-size="16" font-weight="600" font-family="ui-monospace, monospace">${escapeXml(overview.metrics[2])}</text>
  <line x1="32" y1="160" x2="${width - 32}" y2="160" stroke="${theme.border}" stroke-dasharray="3 3"/>
  <text x="32" y="186" fill="${theme.muted}" font-size="10" font-family="ui-monospace, monospace">#   Track</text>
  <text x="${width - 32}" y="186" text-anchor="end" fill="${theme.muted}" font-size="10" font-family="ui-monospace, monospace">Plays</text>
  <line x1="32" y1="196" x2="${width - 32}" y2="196" stroke="${theme.border}"/>
  ${trackLines || `<text x="${width / 2}" y="232" text-anchor="middle" fill="${theme.muted}" font-size="12" font-family="ui-monospace, monospace">No plays recorded in this window</text>`}
  <line x1="32" y1="${footerY - 18}" x2="${width - 32}" y2="${footerY - 18}" stroke="${theme.border}" stroke-dasharray="3 3"/>
  <text x="${width / 2}" y="${footerY + 6}" text-anchor="middle" fill="${theme.muted}" font-size="10" font-family="ui-monospace, monospace">Generated instantly by Listening Index</text>
</svg>`;
  return { svg, width, height, filename: `listening-receipt-${overview.range}-${nowStr}` };
}

export function exportListeningReceiptSvg(params: Parameters<typeof buildListeningReceiptSvg>[0]): void {
  const { svg, filename } = buildListeningReceiptSvg(params);
  triggerDownload(`${filename}.svg`, svg, "image/svg+xml;charset=utf-8");
}

async function rasterizeSvgToPngBlob(svg: string, width: number, height: number, scale = 2): Promise<Blob> {
  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = new Image();
    img.decoding = "sync";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Could not render receipt SVG"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = height * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas unavailable");
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("PNG encode failed"))), "image/png");
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function exportListeningReceiptPng(params: Parameters<typeof buildListeningReceiptSvg>[0]): Promise<void> {
  const { svg, width, height, filename } = buildListeningReceiptSvg(params);
  const blob = await rasterizeSvgToPngBlob(svg, width, height, 2);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${filename}.png`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export async function copyListeningReceiptPng(params: Parameters<typeof buildListeningReceiptSvg>[0]): Promise<boolean> {
  if (typeof navigator === "undefined" || !navigator.clipboard || typeof ClipboardItem === "undefined") {
    return false;
  }
  const { svg, width, height } = buildListeningReceiptSvg(params);
  const blob = await rasterizeSvgToPngBlob(svg, width, height, 2);
  await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
  return true;
}

export function exportFullBackupJson(data: Record<string, unknown>, filenamePrefix = "listening-index-backup"): void {
  const stamp = new Date().toISOString().slice(0, 10);
  triggerDownload(
    `${filenamePrefix}-${stamp}.json`,
    JSON.stringify({ exportedAt: new Date().toISOString(), ...data }, null, 2),
    "application/json;charset=utf-8"
  );
}
