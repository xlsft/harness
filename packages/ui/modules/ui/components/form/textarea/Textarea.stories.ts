import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiTextarea from './Textarea.vue'

const meta = {
  title: 'Form/Textarea',
  component: UiTextarea,
  render: args => ({
    components: { UiTextarea },
    setup: () => ({ args, text: ref<string>('example.com\nexample.org') }),
    template: '<label class="flex flex-col gap-1">Domains, one per line<UiTextarea v-model="text" v-bind="args" spellcheck="false" /></label>'
  })
} satisfies Meta<typeof UiTextarea>

export default meta
type Story = StoryObj<typeof meta>

/** Edit a multiline list. */
export const Default: Story = {}

/** Fit a shorter field into a compact form. */
export const Small: Story = { args: { size: 'sm' } }

/** Keep an unavailable field visible without allowing edits. */
export const Disabled: Story = {
  render: () => ({
    components: { UiTextarea },
    template: '<UiTextarea model-value="example.org" aria-label="Domains" disabled />'
  })
}

/** Set the height of a plain description with the native row count. */
export const Plain: Story = {
  render: () => ({
    components: { UiTextarea },
    setup: () => ({ text: ref<string>('') }),
    template: '<label class="flex flex-col gap-1">Description<UiTextarea v-model="text" variant="plain" rows="2" /></label>'
  })
}
