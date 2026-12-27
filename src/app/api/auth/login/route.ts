import { NextRequest, NextResponse } from "next/server";
import {
  isAdminPasswordConfigured,
  verifyAdminPassword,
  createSessionToken,
  getSessionCookieHeader,
  isSameOriginRequest,
} from "@/lib/admin-auth";
import { attachTraceHeaders, createRequestId } from "@/lib/observability";
import { applyRateLimitHeaders, enforceRateLimit, RATE_LIMIT_POLICIES } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const startedAt = performance.now();
  const requestId = createRequestId(request.headers.get("x-request-id"));

  if (!isSameOriginRequest(request)) {
    const response = NextResponse.json(
      { success: false, error: "Cross-origin request not permitted." },
      { status: 403 }
    );
    attachTraceHeaders(response.headers, requestId, performance.now() - startedAt);
    return response;
  }

  const { result: rl, blockedResponse } = await enforceRateLimit(request, RATE_LIMIT_POLICIES.auth);
  if (blockedResponse) {
    attachTraceHeaders(blockedResponse.headers, requestId, performance.now() - startedAt);
    return blockedResponse;
  }

  if (!isAdminPasswordConfigured()) {
    const response = NextResponse.json(
      {
        success: false,
        error: "ADMIN_PASSWORD is not configured in server environment variables",
      },
      { status: 500 }
    );
    applyRateLimitHeaders(response.headers, rl);
    attachTraceHeaders(response.headers, requestId, performance.now() - startedAt);
    return response;
  }

  try {
    const body = await request.json().catch(() => ({}));
    const password = typeof body?.password === "string" ? body.password : "";

    if (!verifyAdminPassword(password)) {
      const response = NextResponse.json(
        { success: false, error: "Invalid admin password" },
        { status: 401 }
      );
      applyRateLimitHeaders(response.headers, rl);
      attachTraceHeaders(response.headers, requestId, performance.now() - startedAt);
      return response;
    }

    const token = createSessionToken();
    const cookieHeader = getSessionCookieHeader(token);

    const response = NextResponse.json({ success: true, message: "Authorized successfully" });
    response.headers.set("Set-Cookie", cookieHeader);
    applyRateLimitHeaders(response.headers, rl);
    attachTraceHeaders(response.headers, requestId, performance.now() - startedAt);
    return response;
  } catch (err) {
    console.error("[API ERROR · /api/auth/login]", err);
    const response = NextResponse.json(
      { success: false, error: "Authentication failed unexpectedly" },
      { status: 500 }
    );
    applyRateLimitHeaders(response.headers, rl);
    attachTraceHeaders(response.headers, requestId, performance.now() - startedAt);
    return response;
  }
}
