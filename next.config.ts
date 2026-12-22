import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typedRoutes: true,
  async redirects() {
    return [{ source: "/app", destination: "/decision", permanent: true }];
  }
};

export default nextConfig;
