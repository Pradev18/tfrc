import type { NextConfig } from "next";

const useStandalone =
  process.env.DOCKER_BUILD === "true" || process.env.TFRC_STANDALONE === "1";

const nextConfig: NextConfig = {
  ...(useStandalone ? { output: "standalone" as const } : {}),
  poweredByHeader: false,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  // Worker paths are resolved dynamically, so deployment tracing cannot infer
  // them. They are self-contained bundles generated before every build.
  outputFileTracingIncludes: {
    "/api/admin/**/*": [
      "./scripts/runtime/office-report-parse-worker.cjs",
      "./scripts/runtime/catalogue-excel-parse-worker.cjs",
    ],
  },
  serverExternalPackages: ["emf-to-png", "@resvg/resvg-js"],
  experimental: {
    // Allow large Office Forms workbook uploads in admin Report module.
    serverActions: {
      bodySizeLimit: "30mb",
    },
    // Hostinger Node plans hit OS thread limits during page-data collection.
    // Keep the production build single-worker so it finishes on shared hosting.
    cpus: Number(process.env.NEXT_BUILD_CPUS || 1),
    workerThreads: false,
    staticGenerationMaxConcurrency: 2,
  },
  images: {
    formats: ["image/avif", "image/webp"],
    // Cache resized shop thumbnails on the server so repeat views stay fast.
    minimumCacheTTL: 60 * 60 * 24 * 30,
    // Card grids are small — do not generate huge desktop variants.
    deviceSizes: [640, 750, 828, 1080, 1200],
    imageSizes: [64, 96, 128, 256, 384],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "pub-c34decbe8eba4a2fa17498e94b1d07b5.r2.dev",
      },
      {
        protocol: "https",
        hostname: "pub-48a60a3633b2416d8d515c0e0574569c.r2.dev",
      },
      {
        protocol: "https",
        hostname: "pub-8f9c76c0cd304a4dbefccb7ee30896db.r2.dev",
      },
    ],
  },
  async headers() {
    const securityHeaders = [
      {
        key: "Strict-Transport-Security",
        value: "max-age=63072000; includeSubDomains; preload",
      },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      {
        key: "Permissions-Policy",
        value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
      },
      { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
      { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
      { key: "X-DNS-Prefetch-Control", value: "off" },
    ];

    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
      {
        source: "/admin/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
        ],
      },
      {
        source: "/api/admin/:path*",
        headers: [{ key: "Cache-Control", value: "private, no-store, max-age=0" }],
      },
    ];
  },
};

export default nextConfig;
