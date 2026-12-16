import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { SplitterGroup, SplitterPanel } from 'reka-ui'
import UiSplitHandle from './SplitHandle.vue'

const meta = {
  title: 'Layout/SplitHandle',
  component: UiSplitHandle,
  args: { dir: 'row' },
  render: args => ({
    components: { UiSplitHandle, SplitterGroup, SplitterPanel },
    setup: () => ({ args }),
    template: '<SplitterGroup class="h-40 w-72" :direction="args.dir === \'row\' ? \'horizontal\' : \'vertical\'"><SplitterPanel>First</SplitterPanel><UiSplitHandle v-bind="args" /><SplitterPanel>Second</SplitterPanel></SplitterGroup>'
  })
} satisfies Meta<typeof UiSplitHandle>

export default meta
type Story = StoryObj<typeof meta>

/** Show the default SplitHandle appearance. */
export const Default: Story = {}

/** Preview the vertical variant. */
export const Vertical: Story = { args: { dir: 'col' } }
