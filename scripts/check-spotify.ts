import { localSpotify } from "../src/lib/local-spotify";
import { isDbConfigured } from "../src/lib/db";

async function check() {
  process.loadEnvFile(".env.local");
  console.log("PostgreSQL configured:", isDbConfigured());
  for (const endpoint of ["recently-played?limit=50", "currently-playing", ""] as const) {
    const response = await localSpotify(endpoint);
    console.log(endpoint || "playback state", response.status);
    if (endpoint && endpoint.startsWith("recently")) console.log("Recent plays:", (await response.json()).items.length);
  }
}
check().catch((e) => {
  console.error(/^Spotify HTTP \d{3}$/.test(e.message) ? e.message : "Check failed. Verify .env.local and network access.");
  process.exitCode = 1;
});
