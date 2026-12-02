import type { MetadataRoute } from "next";
import { readConfig } from "../server/config.mjs";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const { origin } = readConfig();
  if (!origin.startsWith("https://")) return { rules: { userAgent: "*", disallow: "/" } };
  return { rules: { userAgent: "*", allow: "/" }, sitemap: new URL("/sitemap.xml", origin).href };
}
