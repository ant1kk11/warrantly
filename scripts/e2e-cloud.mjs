// Сквозная проверка облака на настоящем Supabase. Создаёт временный аккаунт,
// проверяет запись, чтение, изоляцию данных и удаляет аккаунт за собой.
import fs from 'node:fs';
import { createClient } from '@supabase/supabase-js';
const cfg = fs.readFileSync(new URL('../app/config.js', import.meta.url), 'utf8');
const url = cfg.match(/supabaseUrl:\s*'([^']*)'/)[1], key = cfg.match(/supabaseKey:\s*'([^']*)'/)[1];
const mk = () => createClient(url, key, { auth: { persistSession: false } });
const ok = (c, m) => { console.log((c ? '✓ ' : '✗ ') + m); if (!c) process.exitCode = 1; };
const rnd = Math.random().toString(36).slice(2, 8);
const A = mk(), B = mk();
const ea = `warrantly.test.${rnd}a@gmail.com`, eb = `warrantly.test.${rnd}b@gmail.com`, pw = 'Test-' + rnd + '-pass';
let r = await A.auth.signUp({ email: ea, password: pw, options: { data: { name: 'Тест А' } } });
ok(!r.error && r.data.session, 'регистрация А' + (r.error ? ': ' + r.error.message : ''));
const ua = r.data.user;
r = await B.auth.signUp({ email: eb, password: pw });
ok(!r.error && r.data.session, 'регистрация Б' + (r.error ? ': ' + r.error.message : ''));
const ub = r.data.user;
const item = { id: 'e2e1', name: 'Тестовый чек', price: 100, currency: 'RUB', purchaseDate: '2026-11-30', warrantyMonths: 12, updatedAt: Date.now() };
r = await A.from('items').upsert({ user_id: ua.id, id: 'e2e1', data: item, deleted: false }, { onConflict: 'user_id,id' });
ok(!r.error, 'А сохраняет чек' + (r.error ? ': ' + r.error.message : ''));
r = await A.from('items').select('id,data,updated_at');
ok(!r.error && r.data.length === 1 && r.data[0].data.name === 'Тестовый чек', 'А читает свой чек');
r = await B.from('items').select('id');
ok(!r.error && r.data.length === 0, 'Б не видит чужие чеки');
r = await B.from('items').upsert({ user_id: ua.id, id: 'hack', data: {}, deleted: false }, { onConflict: 'user_id,id' });
ok(!!r.error, 'Б не может записать в чужой аккаунт');
r = await A.from('profiles').upsert({ user_id: ua.id, data: { name: 'Тест А', profileAt: Date.now() } }, { onConflict: 'user_id' });
ok(!r.error, 'А сохраняет профиль' + (r.error ? ': ' + r.error.message : ''));
r = await A.from('profiles').select('data').maybeSingle();
ok(!r.error && r.data && r.data.data.name === 'Тест А', 'А читает профиль');
const A2 = mk(); r = await A2.auth.signInWithPassword({ email: ea, password: pw });
ok(!r.error, 'вход А со второго устройства');
r = await A2.from('items').select('id'); ok(!r.error && r.data.length === 1, 'второе устройство видит чек');
for (const [c, n] of [[A, 'А'], [B, 'Б']]) { r = await c.rpc('delete_my_account'); ok(!r.error, `удаление аккаунта ${n}` + (r.error ? ': ' + r.error.message : '')); }
r = await mk().auth.signInWithPassword({ email: ea, password: pw }); ok(!!r.error, 'удалённый аккаунт больше не входит');
