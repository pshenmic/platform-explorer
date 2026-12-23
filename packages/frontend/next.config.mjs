/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    const apiUrl = process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '')
    if (!apiUrl) throw new Error('NEXT_PUBLIC_API_URL is required')
    return [{ source: '/api/:path+', destination: `${apiUrl}/:path*` }]
  },
  // Next 16 uses Turbopack by default. Force WASM build of pshenmic-dpp so SSR
  // does not resolve the Node/NAPI entry (native.js). Replaces old webpack alias.
  turbopack: {
    resolveAlias: {
      'pshenmic-dpp': 'pshenmic-dpp/wasm',
      worker_threads: { browser: './src/util/browserWorkerThreads.ts' }
    }
  },
  experimental: {
    proxyTimeout: 95000,
    optimizePackageImports: ['d3'],
    // First-visit mobile LCP: skip the render-blocking CSS waterfall.
    inlineCss: true
  }
}

export default nextConfig
