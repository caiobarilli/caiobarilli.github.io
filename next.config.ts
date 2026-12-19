import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: { unoptimized: true },
  productionBrowserSourceMaps: process.env.GENERATE_SOURCEMAPS === "true",
  experimental: { globalNotFound: true },
};

export default nextConfig;
