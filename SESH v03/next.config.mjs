/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  // Let phones on the local wifi load the dev server (hot reload, scripts).
  allowedDevOrigins: ["192.168.1.*", "192.168.0.*"],
  // In development the live server (realtime/server.mjs) is reached through the game's own address.
  async rewrites() {
    return process.env.NODE_ENV === "development" ? [{ source: "/mp", destination: "http://127.0.0.1:2567/mp" }] : []
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ]
  },
}

export default nextConfig
