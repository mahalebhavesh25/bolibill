import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output:
    process.env.DOCKER_BUILD === "1" || process.platform !== "win32"
      ? "standalone"
      : undefined,
  serverExternalPackages: ["node:sqlite"],
};

export default nextConfig;
