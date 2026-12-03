import { nextTestSetup } from 'e2e-utils'
import { retry } from 'next-test-utils'

const hostEditor = `export default function Editor() { return <p>Host editor</p> }`
const baseEditor = `export default function Editor() { return <p>Base editor</p> }`

// The experimental appLayers option is only implemented in Turbopack.
// @force-gate turbopack
describe('App Router layers', () => {
  const { next, isNextDev } = nextTestSetup({
    files: {
      'next.config.js': `
        module.exports = {
          experimental: { appLayers: ['./base', './fallback'] },
        }
      `,
      'app/page.js': `export default function Home() { return <p>Host home</p> }`,
      'app/(admin)/editor/page.js': hostEditor,
      'base/app/layout.js': `
        export default function RootLayout({ children }) {
          return <html><body><main id="shared-layout">{children}</main></body></html>
        }
      `,
      'base/app/(admin)/editor/page.jsx': baseEditor,
      'base/app/(admin)/reports/page.js': `
        import title from './title'
        export default function Reports() { return <p>{title}</p> }
      `,
      'base/app/(admin)/reports/title.js': `export default 'Base reports'`,
      'fallback/app/(admin)/reports/page.js': `
        export default function Reports() { return <p>Fallback reports</p> }
      `,
      'fallback/app/(admin)/help/page.js': `
        export default function Help() { return <p>Fallback help</p> }
      `,
    },
  })

  it('merges pages and layouts and resolves imports from the selected source', async () => {
    for (const [path, text] of [
      ['/', 'Host home'],
      ['/editor', 'Host editor'],
      ['/reports', 'Base reports'],
      ['/help', 'Fallback help'],
    ]) {
      const $ = await next.render$(path)
      expect($('#shared-layout p').text()).toBe(text)
    }
  })

  if (isNextDev) {
    it('uses the base page when a host override is removed in development', async () => {
      const override = 'app/(admin)/editor/page.js'
      try {
        await next.deleteFile(override)
        await retry(async () => {
          const $ = await next.render$('/editor')
          expect($('#shared-layout p').text()).toBe('Base editor')
        })
      } finally {
        await next.patchFile(override, hostEditor)
      }
      await retry(async () => {
        const $ = await next.render$('/editor')
        expect($('#shared-layout p').text()).toBe('Host editor')
      })
    })
  }
})
