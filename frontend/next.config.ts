import type { NextConfig } from "next";

/**
 * Static export: `npm run build` writes plain HTML/JS to out/, which Capacitor
 * copies into the iOS and Android apps (webDir "out") and Vercel serves as-is.
 */
const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "export",
  images: { unoptimized: true },
  trailingSlash: true,
};

export default nextConfig;
