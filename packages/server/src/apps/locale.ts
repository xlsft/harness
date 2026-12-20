const messages = {
  returnTitle: ["Continue in Telegram", "Продолжите в Telegram", "在 Telegram 中继续"],
  returnHint: [
    "Confirm the connection in the bot chat. If Telegram didn’t open, use the button below.",
    "Подтвердите подключение в чате с ботом. Если Telegram не открылся, нажмите кнопку ниже.",
    "请在与机器人的聊天中确认连接。如果 Telegram 未打开，请点击下方按钮。",
  ],
  openTelegram: ["Open Telegram", "Открыть Telegram", "打开 Telegram"],
  returnDenied: ["Access denied or link expired", "Нет доступа или ссылка устарела", "无权访问或链接已过期"],
  returnRetry: ["Send /start to the bot to try again.", "Отправьте боту /start, чтобы попробовать снова.", "请向机器人发送 /start 重试。"],
  signInHint: [
    "Link your account to chat here.",
    "Подключите аккаунт, чтобы общаться здесь.",
    "关联账号后即可在这里聊天。",
  ],
  signIn: ["Sign in to Harness", "Войти в Harness", "登录 Harness"],
  ready: ["Connected. Send a message to begin.", "Готово. Напишите сообщение.", "已连接，请发送消息。"],
  denied: ["You do not have access to this bot.", "Нет доступа к этому боту.", "你无权使用此机器人。"],
  failed: ["Could not complete this request. Try again.", "Не удалось выполнить запрос. Попробуйте ещё раз.", "请求失败，请重试。"],
  protectedRetry: [
    "The new answer requires forwarding protection. Please send the question again.",
    "Новый ответ требует защиты от пересылки. Отправьте вопрос ещё раз.",
    "新回答需要禁止转发。请重新发送问题。",
  ],
  stopped: ["Stopped", "Остановлено", "已停止"],
  reset: ["Context cleared", "Контекст очищен", "上下文已清除"],
  logout: ["Signed out", "Вы вышли из аккаунта", "已退出登录"],
  forget: ["Delete all conversations and sign out?", "Удалить все беседы и выйти?", "删除所有对话并退出？"],
  confirm: ["Confirm", "Подтвердить", "确认"],
  personal: ["Create a personal bot", "Создать личного бота", "创建个人机器人"],
  open: ["Open", "Открыть", "打开"],
  new: ["New chat", "Новый чат", "新对话"],
  other: ["Your own answer", "Свой вариант", "自定义回答"],
  progress: ["Working…", "Выполняю…", "处理中…"],
  sent: ["Sent", "Отправлено", "已发送"],
  help: ["Ask a question or attach a file.", "Задайте вопрос или прикрепите файл.", "提问或附加文件。"],
  voice: ["Always read aloud", "Всегда озвучивать", "总是朗读"],
  unavailable: ["Unavailable on this server", "Недоступно на этом сервере", "此服务器不支持"],
  private: ["Continue in private", "Продолжить в личке", "在私聊中继续"],
  schedule: [
    "Use /schedule 60 <question> for hourly checks or /schedule off.",
    "Для ежечасной проверки отправьте /schedule 60 <вопрос>. Отключить — /schedule off.",
    "每小时检查请使用 /schedule 60 <问题>，关闭用 /schedule off。",
  ],
  ping: ["Use /ping username message", "Формат /ping имя_пользователя сообщение", "使用 /ping 用户名 消息"],
  model: ["Choose model", "Выбрать модель", "选择模型"],
  effort: ["Reasoning effort", "Уровень рассуждения", "推理强度"],
  skills: ["Skills", "Навыки", "技能"],
  retry: ["Retry", "Повторить", "重试"],
  fork: ["Fork", "Ответвить", "分支"],
  copy: ["Select the text to copy it.", "Выделите текст для копирования.", "请选择要复制的文本。"],
  account: ["Account", "Аккаунт", "账户"],
  ask: ["Ask privately", "Спросить приватно", "私下提问"],
  empty: ["No results", "Нет результатов", "无结果"],
  image: ["Generate an image", "Создать изображение", "生成图片"],
  search: ["Web search", "Поиск в интернете", "搜索网页"],
  knowledge: ["Knowledge", "Знания", "知识"],
  rename: ["Rename chat", "Переименовать чат", "重命名对话"],
  compact: ["Summarize context", "Сжать контекст", "压缩上下文"],
  resume: ["Continue", "Продолжить", "继续"],
  usage: ["Usage", "Расходы", "用量"],
} as const;

/** Resolve Telegram interface text from the signed-in account locale. */
export function translate(locale?: string) {
  const i = locale?.startsWith("ru") ? 1 : locale?.startsWith("zh") ? 2 : 0;
  return (key: keyof typeof messages) => messages[key][i];
}

/** Localized command registry for Telegram's native menu. */
export function commands(locale: string, managed: boolean) {
  const t = translate(locale);
  const keys = [
    "new",
    "model",
    "effort",
    "skills",
    "image",
    "search",
    "knowledge",
    "voice",
    "retry",
    "fork",
    "rename",
    "compact",
    "usage",
    "schedule",
    "ping",
    "account",
    "logout",
    "forget",
    "ask",
    "help",
  ] as const;
  return [
    { command: "start", description: t("signIn") },
    { command: "stop", description: t("stopped") },
    { command: "reset", description: t("reset") },
    { command: "continue", description: t("resume") },
    ...(managed ? [] : [{ command: "mybot", description: t("personal") }]),
    ...keys.map((command) => ({ command, description: t(command), is_ephemeral: command === "ask" })),
  ];
}
