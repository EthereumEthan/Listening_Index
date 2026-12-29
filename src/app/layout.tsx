import type { Metadata, Viewport } from "next";
import { getActiveSiteConfig } from "@/lib/db/queries";
import { browserBarColor, themeBootScript } from "@/lib/themes";
import { fontVariables } from "./fonts";
import "./globals.css";
import "./theme-remap.css";
import "./duo-themes.css";
import "./stage.css";

export const dynamic = "force-dynamic";

export async function generateViewport(): Promise<Viewport> {
  const activeConfig = await getActiveSiteConfig();
  return {
    width: "device-width",
    initialScale: 1,
    themeColor: browserBarColor(activeConfig.theme),
  };
}

export async function generateMetadata(): Promise<Metadata> {
  const activeConfig = await getActiveSiteConfig();
  return {
    title: `${activeConfig.title} | ${activeConfig.ownerName}`,
    description: "Personal Spotify listening data aggregator and index.",
    manifest: "/manifest.webmanifest",
    icons: {
      icon: "/icon.svg",
      shortcut: "/icon.svg",
      apple: "/icon.svg",
    },
  };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const activeConfig = await getActiveSiteConfig();

  const activeTheme = activeConfig.theme || "terminal";

  return (
    <html
      lang="en"
      data-theme={activeTheme}
      suppressHydrationWarning
      className={`${fontVariables} h-full antialiased`}
    >
      <head>
        <style
          id="active-theme-accent"
          dangerouslySetInnerHTML={{
            __html: `:root, html, body { --music-accent: ${activeConfig.accentColor} !important; --color-music-accent: ${activeConfig.accentColor} !important; }`,
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: themeBootScript(),
          }}
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){if(typeof window!=="undefined"&&window.location.hostname==="localhost"){window.location.replace(window.location.href.replace("//localhost","//127.0.0.1"));}})();`,
          }}
        />
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
