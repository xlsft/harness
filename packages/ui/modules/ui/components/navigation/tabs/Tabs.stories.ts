import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import { ref } from 'vue'
import UiTabs from './Tabs.vue'

const meta = {
  title: 'Navigation/Tabs',
  component: UiTabs,
  args: { label: 'Documents', tabs: [{ label: 'Notes', value: 1 }, { label: 'Overview', value: 2 }] },
  render: args => ({
    components: { UiTabs },
    setup() {
      const selected = ref(1)
      const tabs = ref([...args.tabs])
      function close(id: number) {
        tabs.value = tabs.value.filter(tab => tab.value !== id)
        if (selected.value === id) selected.value = Number(tabs.value[0]?.value)
      }
      return { args, selected, tabs, close }
    },
    template: '<div class="flex h-11"><UiTabs v-bind="args" v-model="selected" :tabs="tabs" @close="close" /></div>'
  })
} satisfies Meta<typeof UiTabs>

export default meta
type Story = StoryObj<typeof meta>

/** Switch filters with the mouse or arrow keys. */
export const Default: Story = {}
/** Close documents from the keyboard or the close action. */
export const Workspace: Story = { args: { variant: 'workspace' } }

/** Preview and status text stay distinct from long, truncated labels. */
export const Status: Story = {
  args: {
    variant: 'workspace',
    tabs: [
      { value: 1, label: 'Preview of a document with a long title', preview: true },
      { value: 2, label: 'Build', status: { text: 0 } },
      { value: 3, label: 'Sync', status: { text: '●', tone: 'warning', title: 'Reconnecting' } },
      { value: 4, label: 'Checks', status: { text: 3, tone: 'danger', title: '3 errors' } }
    ]
  }
}
