import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { validateCircleResearch } from './generate-circle-import-sql.mjs';
import { circleAccountEmail } from '../lib/circleAccount.mjs';

export function circleProvisionConfig(env) {
  const rawUrl = String(env.SUPABASE_URL ?? '').trim();
  let parsed;
  try { parsed = new URL(rawUrl); } catch {
    throw new Error('SUPABASE_URLに実際のProject URL（https://...supabase.co）を設定してください。');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if ((!local && parsed.protocol !== 'https:') || (local && !['http:', 'https:'].includes(parsed.protocol))
    || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash
    || /your[_-]?project|project-ref|example/i.test(parsed.hostname)
    || (!local && !/^[a-z0-9.-]+$/i.test(parsed.hostname))) {
    throw new Error('SUPABASE_URLを確認してください。YOUR_PROJECT等の例示文字列、Dashboard URL、DB接続文字列は使用できません。実際のProject URLを指定してください。');
  }
  const secretKey = String(env.SUPABASE_SECRET_KEY ?? '').trim();
  const keyVariable = secretKey ? 'SUPABASE_SECRET_KEY' : 'SUPABASE_SERVICE_ROLE_KEY';
  const key = String(env[keyVariable] ?? '').trim();
  if (!key || /YOUR_|REPLACE_|placeholder/i.test(key) || key.startsWith('sb_publishable_')) {
    throw new Error('SUPABASE_SECRET_KEYまたはSUPABASE_SERVICE_ROLE_KEYにサーバー用のsecret/service_roleキーを設定してください。キーは共有しないでください。');
  }
  if (!key.startsWith('sb_secret_')) {
    let claims;
    try { claims = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')); } catch {
      throw new Error('サーバー用キーの形式を確認してください。secretキーまたはservice_roleキーが必要です。');
    }
    if (claims.role !== 'service_role') throw new Error('anonキーやログインユーザーのJWTでは発行できません。サーバー用キーを指定してください。');
    if (/^[a-z0-9]+\.supabase\.co$/.test(parsed.hostname) && claims.ref
      && claims.ref !== parsed.hostname.split('.')[0]) {
      throw new Error('SUPABASE_URLとservice_roleキーのプロジェクトが一致しません。同じプロジェクトの値を指定してください。');
    }
  }
  return { url: parsed.origin, key, keyVariable };
}

export function provisionFetch(fetcher = globalThis.fetch) {
  return async (input, init = {}) => {
    try {
      const existingSignal = init.signal ?? (input instanceof Request ? input.signal : undefined);
      const timeout = AbortSignal.timeout(20_000);
      return await fetcher(input, { ...init,
        signal: existingSignal ? AbortSignal.any([existingSignal, timeout]) : timeout });
    } catch (error) {
      const rawCode = error.cause?.code ?? error.cause?.errors?.[0]?.code ?? error.code ?? error.name;
      const code = /^[A-Z0-9_]+$/i.test(String(rawCode)) ? String(rawCode) : 'NETWORK_ERROR';
      let hint = 'Project URL、ネットワーク、VPN・プロキシ設定を確認してください。';
      if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) hint = 'ホスト名を解決できません。Project URLの入力とDNS・VPN設定を確認してください。';
      if (/CERT|SELF_SIGNED|VERIFY|ISSUER/.test(code)) hint = 'TLS証明書の検証に失敗しました。社内プロキシや端末の証明書設定を確認してください。';
      if (/TIMEOUT|TimeoutError|ETIMEDOUT|ECONNREFUSED/.test(code)) hint = '接続がタイムアウト、または拒否されました。通信経路とSupabaseの稼働状況を確認してください。';
      // Never print request headers, bodies, service keys or the original error object.
      throw new Error(`Supabase接続失敗 [${code}]: ${hint} 設定後に --check-connection で確認できます。`);
    }
  };
}

export function planCircleAccounts(input) {
  const file = validateCircleResearch(input);
  const plan = file.circles.map(circle => {
    const key = circle.research_key.toLowerCase();
    const prefixed = key.startsWith(`${file.university_slug}-`) ? key : `${file.university_slug}-${key}`;
    const accountName = /^[a-z0-9][a-z0-9_-]{2,31}$/.test(prefixed) ? prefixed
      : `circle-${createHash('sha256').update(`${file.university_slug}:${circle.research_key}`).digest('hex').slice(0, 24)}`;
    return {
    research_key: circle.research_key,
    name: circle.name,
    university_slug: file.university_slug,
    account_name: accountName,
    email: circleAccountEmail(accountName),
  }; });
  if (new Set(plan.map(item => item.account_name)).size !== plan.length) {
    throw new Error('Account names collide after normalization. Review the research keys before issuing.');
  }
  return plan;
}

export async function issueCircleAccounts({ plan, client, projectUrl, outputFile }) {
  const destination = resolve(outputFile);
  mkdirSync(dirname(destination), { recursive: true });
  const lock = `${destination}.lock`;
  writeFileSync(lock, '', { flag: 'wx', mode: 0o600 });
  try {
    const saved = existsSync(destination) ? JSON.parse(readFileSync(destination, 'utf8'))
      : { project_url: projectUrl, accounts: [] };
    if (saved.project_url !== projectUrl || !Array.isArray(saved.accounts)) {
      throw new Error('Credentials file belongs to a different project or has an invalid format.');
    }
    const persist = () => {
      writeFileSync(`${destination}.tmp`, JSON.stringify(saved, null, 2) + '\n', { mode: 0o600 });
      renameSync(`${destination}.tmp`, destination);
    };
    let created = 0;
    let reused = 0;
    let unavailable = 0;
    for (const item of plan) {
      const { data: reservation, error: reserveError } = await client.rpc('prepare_circle_account', {
        target_university_slug: item.university_slug, target_research_key: item.research_key,
        target_account_name: item.account_name, target_name: item.name,
      });
      if (reserveError || !reservation?.id) throw new Error(`Reservation failed for ${item.research_key}: ${reserveError?.message ?? 'missing result'}`);
      let entry = saved.accounts.find(a => a.research_key === item.research_key && a.university_slug === item.university_slug);
      if (entry && entry.email !== item.email) throw new Error(`Email mismatch for ${item.research_key}.`);
      if (reservation.user_id) {
        const { data, error } = await client.auth.admin.getUserById(reservation.user_id);
        if (error || !data?.user || data.user.app_metadata?.account_type !== 'circle'
          || data.user.app_metadata?.circle_account_key !== item.research_key) {
          throw new Error(`Existing account metadata mismatch for ${item.research_key}.`);
        }
        const credentialsKnown = entry?.password && entry.provision_nonce === data.user.app_metadata?.provision_nonce;
        const recovered = { ...item, user_id: reservation.user_id,
          status: credentialsKnown ? 'created' : 'existing_credentials_unavailable',
          ...(credentialsKnown ? { password: entry.password, provision_nonce: entry.provision_nonce } : {}) };
        if (entry) Object.assign(entry, recovered);
        else { entry = recovered; saved.accounts.push(entry); }
        if (!credentialsKnown) { delete entry.password; delete entry.provision_nonce; unavailable++; }
        persist();
        reused++;
        continue;
      }
      if (!entry) {
        entry = { ...item, password: randomBytes(32).toString('base64url') + '!Aa1',
          provision_nonce: randomUUID(), status: 'pending' };
        saved.accounts.push(entry);
      }
      if (!entry.password || !entry.provision_nonce) throw new Error(`Missing pending credentials for ${item.research_key}.`);
      // Persist before Auth creation, so a lost network response can be recovered by nonce.
      persist();
      const { data, error } = await client.auth.admin.createUser({
        email: item.email, password: entry.password, email_confirm: true,
        user_metadata: { university_slug: item.university_slug, name: item.name },
        app_metadata: { account_type: 'circle', circle_account_key: item.research_key,
          provision_nonce: entry.provision_nonce },
      });
      if (error || !data?.user) throw new Error(`Auth creation failed for ${item.research_key}: ${error?.message ?? 'missing user'}`);
      entry.user_id = data.user.id;
      entry.status = 'created';
      persist();
      created++;
    }
    return { created, reused, credentials_unavailable: unavailable, output_file: destination };
  } finally { unlinkSync(lock); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
  const args = process.argv.slice(2);
  const value = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const source = value('--source');
  if (args.includes('--check-connection')) {
    const { url, key, keyVariable } = circleProvisionConfig(process.env);
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: provisionFetch() } });
    // Read-only GET preserves the gateway error body, which HEAD omits.
    const { error, status } = await client.from('circle_account_provisions').select('id').limit(1);
    if (status === 401) {
      throw new Error(`Supabaseが ${keyVariable} のキーを拒否しました（HTTP 401）。追加マイグレーションを適用したプロジェクトのProject URLと、有効なサーバー用キーを設定してください。`);
    }
    if (error) throw new Error(`接続確認に失敗しました: ${error.message}`);
    console.log(JSON.stringify({ connection: 'ok', provisioning_table: 'ok', key_variable: keyVariable, accounts_created: 0 }));
  } else {
  if (!source) throw new Error('Usage: node src/script/provision-circle-accounts.mjs --source <research.json> [--apply] [--out <private-file.json>]');
  const plan = planCircleAccounts(JSON.parse(readFileSync(source, 'utf8').replace(/^\uFEFF/, '')));
  if (!args.includes('--apply')) {
    console.log(JSON.stringify({ mode: 'preview_only', accounts: plan }, null, 2));
  } else {
    const { url, key } = circleProvisionConfig(process.env);
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: provisionFetch() } });
    const result = await issueCircleAccounts({ plan, client, projectUrl: url,
      outputFile: value('--out') ?? '.tmp/circle-account-credentials.json' });
    console.log(JSON.stringify(result)); // Passwords and service keys are never logged.
  }
  }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
