// Настройки Warrantly. Ключ anon/publishable у Supabase открытый: доступ к данным
// закрывают правила базы (Row Level Security), каждый видит только свои чеки.
window.WARRANTLY_CONFIG = {
  supabaseUrl: 'https://gnqhwandixurnswmgzxj.supabase.co',
  supabaseKey: 'sb_publishable_7H1ZUbZ5K-FisFq763Uf4Q_eqwrtx-7',
  // Вход по коду из письма. Включайте только после настройки своего SMTP в Supabase:
  // встроенная почта Supabase отправляет письма лишь участникам команды проекта.
  emailCodes: false,
  supportTelegram: 'ssstg0',
  site: 'https://ant1kk11.github.io/warrantly/',
  appUrl: 'https://ant1kk11.github.io/warrantly/app/',
  version: '2.3',
  build: 0 // номер сборки подставляет автосборка
};
