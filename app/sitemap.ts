import type { MetadataRoute } from "next";
import { readConfig } from "../server/config.mjs";

export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  const { origin } = readConfig();
  return origin.startsWith("https://") ? [{ url: new URL("/", origin).href }] : [];
}
