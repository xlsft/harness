// What the artifacts catalog offers to make at the top: Page builds today, through the /artifact command in a new
// session; the other shapes are named for what is coming, disabled until they can be built. Each has its colour, so
// the row reads as six different things rather than six buttons, and the shapes still to come are shown in grey.
import { tt } from '~~/modules/locales/runtime'
import type { IconName } from '~~/modules/ui/utils/icons'

export interface ArtifactPreset {
  key: string
  label: string
  icon: IconName
  hint: string
  // The tile's background: one solid colour per thing.
  tint: string
  // Not built yet: shown, disabled, with the badge.
  soon?: boolean
  // The prompt the new session starts with: the command and its type, then what to build.
  prompt?: string
}

export const ARTIFACT_PRESETS: ArtifactPreset[] = [
  { key: 'page', label: tt('Page'), icon: 'page', hint: tt('A web page of its own'), tint: 'var(--color-accent)', prompt: '/artifact page ' },
  { key: 'docs', label: tt('Docs'), icon: 'doc', hint: tt('A document with headings and tables'), tint: 'var(--color-chart-1)', soon: true },
  { key: 'sheets', label: tt('Sheets'), icon: 'grid', hint: tt('A table you can work in'), tint: 'var(--color-ok)', soon: true },
  { key: 'slides', label: tt('Slides'), icon: 'slides', hint: tt('A deck that presents itself'), tint: 'var(--color-orange)', soon: true },
  { key: 'design', label: tt('Design'), icon: 'design', hint: tt('A mockup to look at'), tint: 'var(--color-violet)', soon: true },
  { key: 'dashboard', label: tt('Dashboard'), icon: 'chart', hint: tt('Live numbers in charts'), tint: 'var(--color-cyan)', soon: true }
]
