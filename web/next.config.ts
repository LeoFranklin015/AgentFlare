import path from "node:path";
import type { NextConfig } from "next";

// Optional peers of @coinbase/cdp-sdk (x402 payments), pulled in through Reown AppKit and never called here.
const UNUSED_OPTIONAL_PEERS = ["@x402/core", "@x402/evm", "@x402/extensions", "@x402/svm"];

/** Static export: the backend Worker serves `out/` on the console host, next to its `/api` routes. */
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  outputFileTracingRoot: path.join(__dirname),
  webpack: (config) => {
    config.resolve.alias = { ...config.resolve.alias, ...Object.fromEntries(UNUSED_OPTIONAL_PEERS.map((p) => [p, false])) };
    return config;
  },
};

export default nextConfig;
