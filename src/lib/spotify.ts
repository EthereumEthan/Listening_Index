/**
 * Headless Spotify Web API Client
 *
 * Implements server-to-server OAuth token refresh and recently played tracks ingestion.
 */

import { isConfigured } from "@/lib/db";
import { getOwnerCredential, rotateOwnerCredential } from "@/lib/owner-spotify";

/** Resolve the current database connection before reusing credentials. */
export async function resolveCredentials(): Promise<{
  clientId: string;
  clientSecret: string | undefined;
  refreshToken: string;
  displayName: string | null;
  revision: string;
} | null> {
  const stored = await getOwnerCredential();
  if (!stored) return null;
  const clientId =
    process.env.SPOTIFY_CLIENT_ID ||
    process.env.NEXT_PUBLIC_SPOTIFY_CLIENT_ID;
  if (!clientId) return null;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  return {
    clientId,
    clientSecret: isConfigured(clientSecret) ? clientSecret : undefined,
    refreshToken: stored.refreshToken,
    displayName: stored.displayName,
    revision: stored.revision ?? "0",
  };
}

/** True when the owner's Spotify connection is configured in the database. */
export async function isOwnerSpotifyConfigured(): Promise<boolean> {
  return (await resolveCredentials()) !== null;
}

export interface SpotifyApiErrorDetails {
  status: number;
  message: string;
  retryAfter?: number;
}

export class SpotifyApiError extends Error {
  public status: number;
  public retryAfter?: number;

  constructor(details: SpotifyApiErrorDetails) {
    super(`Spotify API Error [${details.status}]: ${details.message}`);
    this.name = "SpotifyApiError";
    this.status = details.status;
    this.retryAfter = details.retryAfter;
  }
}

export interface SpotifyArtistSimple {
  id: string;
  name: string;
}

export interface SpotifyImage {
  url: string;
  height: number | null;
  width: number | null;
}

export interface SpotifyAlbum {
  id: string;
  name: string;
  images: SpotifyImage[];
  artists?: SpotifyArtistSimple[];
}

export interface SpotifyTrack {
  id: string;
  name: string;
  duration_ms: number;
  is_local: boolean;
  artists: SpotifyArtistSimple[];
  album: SpotifyAlbum;
}

export interface SpotifyPlayHistoryItem {
  track: SpotifyTrack;
  played_at: string; // ISO 8601
  context: {
    type: string;
    href: string;
    external_urls: Record<string, string>;
    uri: string;
  } | null;
}

export interface SpotifyRecentlyPlayedResponse {
  items: SpotifyPlayHistoryItem[];
  next: string | null;
  cursors: {
    after: string;
    before: string;
  } | null;
  limit: number;
  href: string;
}

// In-memory token cache to prevent duplicate token requests
interface CachedToken {
  accessToken: string;
  expiresAt: number; // Unix timestamp ms
  connection: string;
}

let tokenCache: CachedToken | null = null;
const activeTokenPromises = new Map<string, Promise<string>>();
let tokenCacheGeneration = 0;

/**
 * Drops the cached access token. Called when the owner connects or
 * disconnects from the settings menu: the cache would otherwise keep
 * answering for the previous account for up to an hour.
 */
export function resetSpotifyTokenCache(): void {
  tokenCache = null;
  tokenCacheGeneration += 1;
}

/**
 * Returns the expiration timestamp (ms) of the currently cached access token,
 * or null if no token is cached.
 */
export function getCachedTokenExpiresAt(): number | null {
  return tokenCache ? tokenCache.expiresAt : null;
}

/**
 * Refreshes a Spotify access token using a refresh token.
 * Supports both Client Secret (Authorization Code) and Client ID only (PKCE).
 */
export async function refreshAccessToken(
  refreshToken: string,
  clientId: string,
  clientSecret?: string
): Promise<Response> {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });

  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
  };

  // A refresh token from the Authorization Code flow is redeemed with the
  // client secret; one from the PKCE flow has no secret and is redeemed with
  // the client id alone. Support both, so a token minted by a PKCE app works.
  if (isConfigured(clientSecret)) {
    headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
  } else {
    body.set("client_id", clientId);
  }

  return fetch("https://accounts.spotify.com/api/token", {
    signal: AbortSignal.timeout(12000),
    redirect: "error",
    cache: "no-store",
    method: "POST",
    headers,
    body: body.toString(),
  });
}

/**
 * Exchanges a Spotify authorization code for access and refresh tokens.
 * Supports optional code_verifier (for PKCE) and client secret.
 */
export async function exchangeAuthorizationCode(
  code: string,
  redirectUri: string,
  clientId: string,
  clientSecret?: string,
  codeVerifier?: string
): Promise<Response> {
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
  });

  if (codeVerifier) {
    body.set("code_verifier", codeVerifier);
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/x-www-form-urlencoded",
  };

  if (isConfigured(clientSecret)) {
    headers.Authorization = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
  } else {
    body.set("client_id", clientId);
  }

  return fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers,
    body: body.toString(),
  });
}

/**
 * Retrieves an active Spotify access token using the refresh token flow.
 * Caches token in-memory with a 5-minute safety buffer.
 * Deduplicates concurrent token refresh calls via an in-flight promise latch.
 */
export async function getAccessToken(): Promise<string> {
  return tokenForConnection();
}

async function tokenForConnection(expectedConnection?: string): Promise<string> {
  const creds = await resolveCredentials();
  if (!creds) throw new Error("Spotify is not connected. Connect it from the Spotify Connection Manager.");
  const connection = JSON.stringify([creds.revision, creds.refreshToken]);
  if (expectedConnection && connection !== expectedConnection) {
    throw new Error("Spotify connection changed during retry.");
  }
  const generation = tokenCacheGeneration;
  if (tokenCache?.connection === connection && Date.now() < tokenCache.expiresAt - 5 * 60 * 1000) {
    return tokenCache.accessToken;
  }
  const pendingKey = JSON.stringify([generation, connection]);
  const pending = activeTokenPromises.get(pendingKey);
  if (pending) return pending;

  const work = (async () => {
    const response = await refreshAccessToken(creds.refreshToken, creds.clientId, creds.clientSecret);
    if (!response.ok) {
      const retryAfter = response.headers.get("Retry-After");
      throw new SpotifyApiError({
        status: response.status,
        message: response.status === 401
          ? "Invalid Spotify credentials or revoked refresh token"
          : "Failed to refresh Spotify access token",
        retryAfter: response.status === 429 && retryAfter ? parseInt(retryAfter, 10) : undefined,
      });
    }
    const data = await response.json().catch(() => null) as {
      access_token: string;
      expires_in: number;
      refresh_token?: string;
    };
    if (typeof data?.access_token !== "string" || !data.access_token.trim() ||
        !Number.isFinite(data.expires_in) || data.expires_in <= 0) {
      throw new SpotifyApiError({ status: 502, message: "Invalid Spotify token response." });
    }
    let revision = creds.revision;
    const refreshToken = data.refresh_token || creds.refreshToken;
    if (refreshToken !== creds.refreshToken) {
      const rotatedRevision = await rotateOwnerCredential(creds, refreshToken);
      if (rotatedRevision === null) throw new Error("Spotify connection changed during token refresh.");
      revision = rotatedRevision;
    }
    const current = await getOwnerCredential();
    if (!current || (current.revision ?? "0") !== revision || current.refreshToken !== refreshToken || generation !== tokenCacheGeneration) {
      throw new Error("Spotify connection changed during token refresh.");
    }
    tokenCache = {
      accessToken: data.access_token,
      expiresAt: Date.now() + data.expires_in * 1000,
      connection: JSON.stringify([revision, refreshToken]),
    };
    return data.access_token;
  })();
  activeTokenPromises.set(pendingKey, work);
  try {
    return await work;
  } finally {
    if (activeTokenPromises.get(pendingKey) === work) activeTokenPromises.delete(pendingKey);
  }
}

/**
 * Fetches the user's recently played tracks from the Spotify Web API.
 * Endpoint: GET https://api.spotify.com/v1/me/player/recently-played?limit=50
 * No after cursor: the endpoint returns only the latest 50, and a cursor would skip
 * Plays that end while a sync is running. bulkInsertPlays dedupes the overlap.
 */
export async function fetchRecentlyPlayed(limit = 50): Promise<SpotifyRecentlyPlayedResponse> {
  const clampedLimit = Number.isFinite(limit) ? Math.min(Math.max(1, Math.trunc(limit)), 50) : 50;

  const token = await getAccessToken();
  const searchParams = new URLSearchParams({ limit: String(clampedLimit) });

  const url = `https://api.spotify.com/v1/me/player/recently-played?${searchParams.toString()}`;

  const connection = tokenCache?.accessToken === token ? tokenCache.connection : undefined;
  const request = (accessToken: string) => fetch(url, {
    signal: AbortSignal.timeout(12000),
    method: "GET",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
  });
  let usedToken = token;
  let response = await request(token);
  // Replay this read once. A late 401 must never evict another request's fresh token.
  if (response.status === 401 && connection) {
    await response.body?.cancel();
    if (tokenCache?.accessToken === token) tokenCache = null;
    usedToken = await tokenForConnection(connection);
    response = await request(usedToken);
  }

  if (!response.ok) {
    const retryAfter = response.headers.get("Retry-After");

    if (response.status === 429) {
      throw new SpotifyApiError({
        status: 429,
        message: `Rate limited by Spotify API (/me/player/recently-played). Retry after ${retryAfter ?? "unknown"}s`,
        retryAfter: retryAfter ? parseInt(retryAfter, 10) : undefined,
      });
    }

    if (response.status === 401) {
      if (tokenCache?.accessToken === usedToken) tokenCache = null;
      throw new SpotifyApiError({
        status: 401,
        message: "Spotify history access denied",
      });
    }

    throw new SpotifyApiError({
      status: response.status,
      message: "Spotify history request failed",
    });
  }

  const payload = await response.json().catch(() => null);
  if (!Array.isArray(payload?.items)) {
    throw new SpotifyApiError({ status: 502, message: "Invalid Spotify history response." });
  }
  return payload as SpotifyRecentlyPlayedResponse;
}
