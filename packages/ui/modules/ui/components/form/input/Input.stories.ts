import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiInput from './Input.vue'

const meta = {
  title: 'Form/Input',
  component: UiInput,
  render: args => ({
    components: { UiInput },
    setup: () => ({ args, text: ref<string>('') }),
    template: '<label class="flex flex-col gap-2">Name<UiInput v-bind="args" v-model="text" /></label>'
  })
} satisfies Meta<typeof UiInput>

export default meta
type Story = StoryObj<typeof meta>

/** Edit a short text field with a visible label. */
export const Default: Story = {}

/** Align the field with a 32px select in a form. */
export const Regular: Story = { args: { size: 'regular' } }

/** Filter with a leading icon. */
export const Search: Story = {
  args: { type: 'search', icon: 'search' },
  render: args => ({
    components: { UiInput },
    setup: () => ({ args, query: ref<string>('') }),
    template: '<UiInput v-model="query" v-bind="args" aria-label="Search" placeholder="Search" />'
  })
}

/** Place a larger, borderless field inside a toolbar. */
export const Plain: Story = { args: { variant: 'plain', size: 'md' } }

/** Show a disabled native input. */
export const Disabled: Story = {
  render: () => ({
    components: { UiInput },
    template: '<UiInput model-value="Workspace" aria-label="Name" disabled />'
  })
}

/** Search within a menu without drawing a second outer border. */
export const MenuFilter: Story = {
  ...Search,
  args: { ...Search.args, variant: 'menu', size: 'regular' }
}

/** Allow empty numeric drafts and forward native range and step constraints. */
export const Numeric: Story = {
  args: { type: 'number', size: 'regular' },
  render: args => ({
    components: { UiInput },
    setup: () => ({ args, amount: ref<string>('') }),
    template: '<label class="flex flex-col gap-2">Capacity<UiInput v-bind="args" v-model="amount" min="0" step="0.5" placeholder="2" /></label>'
  })
}
