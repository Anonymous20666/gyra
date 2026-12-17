import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  productionBrowserSourceMaps: false,
  experimental: {
    webpackMemoryOptimizations: true,
    serverSourceMaps: false,
    preloadEntriesOnStart: false,
    cpus: 1,
  },
  turbopack: {},
  webpack: (config) => {
    config.cache = false;
    return config;
  },
};

export default nextConfig;