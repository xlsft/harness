// https://nuxt.com/docs/api/configuration/nuxt-config
import pkg from './package.json'
import { APPEARANCE_KEY, DEFAULT_THEME, THEME_CACHE_KEY, themeById, themeVars } from './app/themes'

// Runs before the app: puts the theme the last load used (or the default one of the system's kind) on <html>,
// so the page does not flash the other theme. composables/settings/useAppearance.ts takes over once the app starts.
const DEFAULT_VARS = { light: themeVars(themeById(DEFAULT_THEME.light, 'light')), dark: themeVars(themeById(DEFAULT_THEME.dark, 'dark')) }
const THEME_SCRIPT = `(function(){try{var d=${JSON.stringify(DEFAULT_VARS)},a={},c=null;
try{a=JSON.parse(localStorage.getItem(${JSON.stringify(APPEARANCE_KEY)})||'{}')}catch(e){}
try{c=JSON.parse(localStorage.getItem(${JSON.stringify(THEME_CACHE_KEY)})||'null')}catch(e){}
var k=a.mode==='light'||a.mode==='dark'?a.mode:(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');
var v=c&&c.kind===k&&c.vars?c.vars:d[k],r=document.documentElement;
for(var n in v)r.style.setProperty(n,v[n]);r.classList.add(k);
if(v['--app-zoom']&&v['--app-zoom']!=='1')r.style.zoom=v['--app-zoom'];if(v['--code-size'])r.dataset.codeSize=''}catch(e){}})()`

const STORYBOOK = process.env.STORYBOOK === 'true'

// The build an editor extension loads in a webview (packages/extensions/vscode/scripts/build.mjs): no address bar to route on, no
// server to read an app manifest from, and fonts stay with the page's own stack rather than a request to the web.
const IDE_BUILD = process.env.HARNESS_UI_TARGET === 'ide'

export default defineNuxtConfig({
  // The Connect transport is loaded lazily; pre-bundle its deps so the first dev load does not reload.
  modules: [
    '@nuxt/eslint',
    '@nuxt/ui',
    '@nuxtjs/mdc',
    '~~/modules/ui',
    '~~/modules/locales',
    '~~/modules/stores'
  ],

  // The UI is a client app talking to a local agent: no server rendering needed.
  ssr: false,

  // MDC requires global Prose components. Application components derive names from their paths.
  components: [
    { path: '~~/modules/platform/components' },
    { path: '~/components/prose', global: true, priority: 10 },
    { path: '~/components', ignore: ['prose/**'] }
  ],

  imports: {
    dirs: ['composables/*/*.ts']
  },

  devtools: {
    enabled: false
  },

  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      script: STORYBOOK ? [] : [{ innerHTML: THEME_SCRIPT, tagPriority: 'critical' }],
      title: 'xlsft`s harness',
      meta: [
        { name: 'robots', content: 'noindex, nofollow, noarchive, nosnippet, noimageindex' },
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        { name: 'theme-color', content: '#000000' }
      ],
      link: IDE_BUILD
        ? []
        : [
            { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
            { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
            { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
            {
              rel: 'stylesheet',
              href: 'https://fonts.googleapis.com/css2?family=Cascadia+Code:wght@400;600;700&family=JetBrains+Mono:wght@400;700&display=swap'
            }
          ]
    }
  },

  css: ['katex/dist/katex.min.css', 'temml/dist/Temml-Local.css', '~/assets/css/main.css'],

  // Code blocks are highlighted by app/utils/highlight.ts with the design's palette, not Shiki.
  // Math: remark-math parses $...$ / $$...$$; app/utils/math.ts normalizes the other delimiters people write
  // and renders each formula with KaTeX or Temml according to the font chosen in the theme.
  mdc: {
    highlight: false,
    headings: {
      anchorLinks: false
    },
    remarkPlugins: {
      'remark-math': {
        src: 'remark-math',
        options: { singleDollarTextMath: true }
      }
    }
  },

  ui: {
    // Fonts come from Google Fonts (see app.head); no build-time font resolution.
    fonts: false,
    // Themes and the light / dark class are ours (composables/settings/useAppearance.ts), not @nuxtjs/color-mode's.
    colorMode: false
  },

  runtimeConfig: {
    public: {
      // AgentService base URL for the Connect transport (NUXT_PUBLIC_AGENT_URL).
      agentUrl: '',
      // Bearer token of `harness-client serve --listen` (NUXT_PUBLIC_AGENT_TOKEN). An `?agentToken=` query
      // parameter overrides it for the tab (kept in sessionStorage).
      agentToken: '',
      // Without a configured endpoint the browser presents the connection console.
      transport: 'connect',
      // This UI's version: package.json, which the release workflow stamps (scripts/release/stamp.sh).
      version: pkg.version
    }
  },
  buildDir: STORYBOOK ? '.nuxt/storybook' : '.nuxt',
  ignore: STORYBOOK ? ['app/plugins/appearance.client.ts'] : [],

  ...(IDE_BUILD ? { router: { options: { hashMode: true } }, experimental: { appManifest: false } } : {}),

  compatibilityDate: '2026-06-30',
  vite: {
    optimizeDeps: {
      include: ['@bufbuild/protobuf', '@bufbuild/protobuf/codegenv2', '@connectrpc/connect', '@connectrpc/connect-web']
    }
  },

  eslint: {
    config: {
      stylistic: {
        commaDangle: 'never',
        braceStyle: '1tbs'
      }
    }
  }
})
