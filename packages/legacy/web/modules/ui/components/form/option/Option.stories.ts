import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiOption from './Option.vue'

const meta = {
  title: 'Form/Option',
  component: UiOption,
  args: { label: 'Workspace', icon: 'folder', value: 'main' },
  render: args => ({
    components: { UiOption },
    setup: () => ({ args }),
    template: '<div role="listbox" aria-label="Workspace" class="w-64"><UiOption v-bind="args" /></div>'
  })
} satisfies Meta<typeof UiOption>

export default meta
type Story = StoryObj<typeof meta>

/** File label, leading icon and metadata. */
export const Default: Story = {}

/** Additional details stay visible below a selected label. */
export const Selected: Story = { args: { selected: true, description: 'Open in this window' } }

/** Disabled entries explain their availability. */
export const Disabled: Story = { args: { disabled: true, description: 'Folder is offline' } }

/** Move focus and selection together using arrow keys. */
export const RadioGroup: Story = {
  render: () => ({
    components: { UiOption },
    setup: () => ({ selected: ref<string>('local') }),
    template: `<div role="radiogroup" aria-label="Location" class="w-64">
      <UiOption role="radio" :selected="selected === 'local'" label="Local" @click="selected = 'local'" />
      <UiOption role="radio" disabled label="Unavailable" />
      <UiOption role="radio" :selected="selected === 'remote'" label="Remote" @click="selected = 'remote'" />
    </div>`
  })
}
