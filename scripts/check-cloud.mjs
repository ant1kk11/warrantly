// Проверка облака: доступна ли база, созданы ли таблицы, нужно ли подтверждение почты.
// Ничего не создаёт и не меняет. Запуск: node scripts/check-cloud.mjs
import fs from 'node:fs';
const cfg = fs.readFileSync(new URL('../app/config.js', import.meta.url), 'utf8');
const url = (cfg.match(/supabaseUrl:\s*'([^']*)'/) || [])[1];
const key = (cfg.match(/supabaseKey:\s*'([^']*)'/) || [])[1];
if (!url || !key) { console.log('Облако не настроено в app/config.js'); process.exit(0); }
const h = { apikey: key, Authorization: `Bearer ${key}` };
const s = await fetch(`${url}/auth/v1/settings`, { headers: h }).then(r => r.json()).catch(e => ({ error: String(e) }));
console.log('Auth:', s.error ? 'ОШИБКА ' + s.error : `email=${s.external && s.external.email}, подтверждение почты ${s.mailer_autoconfirm ? 'ВЫКЛЮЧЕНО' : 'ВКЛЮЧЕНО'}`);
for (const table of ['items', 'profiles']) {
  const r = await fetch(`${url}/rest/v1/${table}?select=*&limit=1`, { headers: h });
  const body = await r.text();
  let verdict;
  if (r.status === 200) verdict = 'есть, но открыта для анонимов (проверьте RLS!) ' + body.slice(0, 80);
  else if (/42501|permission denied/i.test(body)) verdict = 'есть, закрыта для анонимов — ОК';
  else if (/PGRST205|42P01|does not exist|Could not find the table/i.test(body)) verdict = 'НЕ НАЙДЕНА — выполните supabase/schema.sql';
  else verdict = `HTTP ${r.status} ${body.slice(0, 160)}`;
  console.log(`Таблица ${table}:`, verdict);
}
const rpc = await fetch(`${url}/rest/v1/rpc/delete_my_account`, { method: 'POST', headers: { ...h, 'content-type': 'application/json' }, body: '{}' });
const rb = await rpc.text();
console.log('Функция delete_my_account:', /PGRST202|Could not find the function/i.test(rb) ? 'НЕ НАЙДЕНА' : `есть (ответ для анонима: HTTP ${rpc.status})`);
