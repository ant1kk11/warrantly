// Облако Warrantly на Supabase: аккаунты и синхронизация чеков.
// Если в config.js нет ключей, приложение работает без аккаунтов.
window.Cloud = (() => {
  const C = window.WARRANTLY_CONFIG || {};
  const enabled = !!(C.supabaseUrl && C.supabaseKey);
  let client = null, loading = null;

  function load() {
    if (!enabled) return Promise.resolve(null);
    if (client) return Promise.resolve(client);
    if (!loading) loading = new Promise(res => {
      const make = () => {
        try {
          client = window.supabase.createClient(C.supabaseUrl, C.supabaseKey, {
            auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: 'warrantly-auth', flowType: 'implicit' }
          });
          res(client);
        } catch (e) { res(null); }
      };
      if (window.supabase && window.supabase.createClient) return make();
      const tryS = (src, next) => { const s = document.createElement('script'); s.src = src; s.onload = () => (window.supabase ? make() : next()); s.onerror = next; document.head.append(s); };
      tryS('vendor/supabase.js', () => tryS('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js', () => res(null)));
    });
    return loading;
  }
  const need = async () => { const c = await load(); if (!c) throw new Error('offline'); return c; };
  const ok = r => { if (r.error) throw r.error; return r.data; };
  const timeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);

  return {
    enabled,
    load,
    async session() {
      const c = await timeout(load(), 6000); if (!c) return null;
      try { const { data } = await timeout(c.auth.getSession(), 6000) || { data: {} }; return data && data.session || null; } catch { return null; }
    },
    async onAuth(cb) { const c = await load(); if (c) c.auth.onAuthStateChange((ev, s) => cb(ev, s)); },
    async signUp(email, password, name) { const c = await need(); return ok(await c.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo: C.appUrl } })); },
    async sendCode(email, name, create) { const c = await need(); return ok(await c.auth.signInWithOtp({ email, options: { shouldCreateUser: !!create, data: name ? { name } : undefined, emailRedirectTo: C.appUrl } })); },
    async verifyCode(email, token) { const c = await need(); return ok(await c.auth.verifyOtp({ email, token, type: 'email' })); },
    async signIn(email, password) { const c = await need(); return ok(await c.auth.signInWithPassword({ email, password })); },
    async signOut() { const c = await load(); if (c) { try { await c.auth.signOut(); } catch {} } },
    async reset(email) { const c = await need(); return ok(await c.auth.resetPasswordForEmail(email, { redirectTo: C.appUrl })); },
    async setPassword(password) { const c = await need(); return ok(await c.auth.updateUser({ password })); },
    async setEmail(email) { const c = await need(); return ok(await c.auth.updateUser({ email }, { emailRedirectTo: C.appUrl })); },
    async setName(name) { const c = await need(); return ok(await c.auth.updateUser({ data: { name } })); },
    async pull(since) {
      const c = await need();
      let q = c.from('items').select('id,data,deleted,updated_at').order('updated_at', { ascending: true }).limit(1000);
      if (since) q = q.gt('updated_at', since);
      return ok(await q);
    },
    async push(rows) { const c = await need(); return ok(await c.from('items').upsert(rows, { onConflict: 'user_id,id' })); },
    async getProfile() { const c = await need(); const d = ok(await c.from('profiles').select('data,updated_at').maybeSingle()); return d; },
    async setProfile(user_id, data) { const c = await need(); return ok(await c.from('profiles').upsert({ user_id, data }, { onConflict: 'user_id' })); },
    async deleteAccount() { const c = await need(); ok(await c.rpc('delete_my_account')); try { await c.auth.signOut(); } catch {} }
  };
})();
