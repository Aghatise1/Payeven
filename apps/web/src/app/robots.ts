import type { MetadataRoute } from "next";

const AI_AND_SEARCH_CRAWLERS = [
  "*",
  "Googlebot",
  "Google-Extended",
  "Bingbot",
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "anthropic-ai",
  "PerplexityBot",
  "Applebot-Extended",
  "Meta-ExternalAgent",
];

export default function robots(): MetadataRoute.Robots {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://payeven.app").replace(/\/+$/, "");

  return {
    rules: AI_AND_SEARCH_CRAWLERS.map((userAgent) => ({
      userAgent,
      allow: "/",
      disallow: ["/auth/callback"],
    })),
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}
