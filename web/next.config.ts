import path from "node:path";
import type { NextConfig } from "next";

/** Static export: the backend Worker serves `out/` on the console host, next to its `/api` routes. */
const nextConfig: NextConfig = { output: "export", trailingSlash: true, images: { unoptimized: true }, outputFileTracingRoot: path.join(__dirname) };

export default nextConfig;
