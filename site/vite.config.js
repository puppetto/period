import { defineConfig } from 'vite'

// Build both hosts from the same public sources. Keep scripts, images and
// fonts on the origin serving the document, including at Puppetto's subpath.
export default defineConfig(({ mode }) => {
  const puppetto = mode === 'puppetto'
  return {
    base: puppetto ? '/assets/period/' : '/',
    build: {
      rollupOptions: { input: ['index.html', 'benchmarks.html'] },
    },
    plugins: [{
      name: 'period-links',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          return html.replaceAll('href="@report"', `href="${puppetto ? '/period' : ''}/benchmarks"`)
            .replaceAll('href="@home"', `href="${puppetto ? '/period' : '/'}"`)
        },
      },
    }],
  }
})
