<template>
  <UiSettingsSection
    :title="tt('Chat apps')"
    :description="tt('People mention the Slack app or write to the Telegram bot, and a session starts on one of their own computers or an always-on machine. The thread or chat gets progress, permission questions and the answer.')"
  >
    <SettingsChatEditor provider="slack" />
    <SettingsChatEditor
      provider="telegram"
      class="mt-6"
    />
  </UiSettingsSection>
</template>
