import type { Meta, StoryObj } from '@storybook-vue/nuxt'
import UiOption from '../../form/option/Option.vue'
import UiPicker from './Picker.vue'

const meta = {
  title: 'Overlay/Picker',
  component: UiPicker,
  args: { label: 'Choose language', value: 'English', detail: 'Preview' },
  render: args => ({
    components: { UiPicker, UiOption },
    setup: () => ({ args }),
    data: () => ({ open: false, choice: args.value }),
    template: `<UiPicker v-bind="args" v-model:open="open" :value="choice">
      <UiOption v-for="item in ['English', 'Spanish']" :key="item" :label="item" :selected="choice === item" @click="choice = item; open = false" />
    </UiPicker>`
  })
} satisfies Meta<typeof UiPicker>

export default meta
type Story = StoryObj<typeof meta>

/** Value trigger and list of options. */
export const Default: Story = {}

/** Show details inline on a narrow trigger. */
export const Compact: Story = { args: { compact: true, layout: 'wide' } }

/** Slotted controls supply their own semantics. */
export const Custom: Story = { args: { layout: 'custom', label: 'Volume', value: '50%' }, render: args => ({
  components: { UiPicker },
  setup: () => ({ args }),
  template: '<UiPicker v-bind="args"><input type="range" aria-label="Volume" /></UiPicker>'
}) }
