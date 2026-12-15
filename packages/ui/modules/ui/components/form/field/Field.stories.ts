import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiField from './Field.vue'

const meta = {
  title: 'Form/Field',
  component: UiField,
  args: { label: 'Display name', modelValue: '' },
  render: args => ({
    components: { UiField },
    setup: () => ({ args, value: ref<string>(args.modelValue ?? '') }),
    template: '<UiField v-bind="args" v-model="value" />'
  })
} satisfies Meta<typeof UiField>

export default meta
type Story = StoryObj<typeof meta>

/** Edit one value under a visible caption. */
export const Default: Story = {}

/** Keep the accessible name when a surrounding row already displays the caption. */
export const Compact: Story = {
  args: { compact: true, modelValue: 'Taylor' },
  render: args => ({
    components: { UiField },
    setup: () => ({ args, value: ref<string>(args.modelValue ?? '') }),
    template: '<div class="flex items-center gap-2"><span>{{ args.label }}</span><UiField v-bind="args" v-model="value" /></div>'
  })
}

/** Edit one entry per line with the same labeling and model contract. */
export const Multiline: Story = {
  args: { label: 'Allowed domains', multiline: true, modelValue: 'example.org\nexample.net' }
}
