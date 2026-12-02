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
}

export default nextConfig
