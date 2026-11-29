// Publica no Instagram os posts da pasta fila/ que ainda não têm resultado em publicados/.
// Roda na GitHub Action .github/workflows/publicar-instagram.yml.
//
// Cada item da fila é um JSON:
//   { "tipo": "reel" | "foto", "arquivo": "reels/2026-11-30-x.mp4", "legenda": "..." }
// O resultado vai para publicados/<mesmo nome>.json:
//   { "status": "publicado", "media_id": "...", "permalink": "...", "publicado_em": "..." }
//   { "status": "erro", "erro": "..." }
//
// Segredo necessário: IG_ACCESS_TOKEN (nunca é impresso).
// MODO=verificar só confere se o token funciona e mostra o @ da conta.

import fs from 'node:fs';
import path from 'node:path';

const TOKEN = process.env.IG_ACCESS_TOKEN;
const IG_USER_ID = process.env.IG_USER_ID || '17841421077782461';
const VERSAO = process.env.GRAPH_VERSION || 'v27.0';
const MODO = process.env.MODO || 'publicar';
const REPO = process.env.GITHUB_REPOSITORY || 'EduGranzotoAraujo/helptime-posts';
const BRANCH = process.env.BRANCH || 'Production';
const HOSTS = ['https://graph.facebook.com', 'https://graph.instagram.com'];

if (!TOKEN) {
  console.error('Falta o segredo IG_ACCESS_TOKEN no repositório (Settings → Secrets and variables → Actions).');
  process.exit(1);
}

const dormir = ms => new Promise(r => setTimeout(r, ms));
const semToken = s => String(s).split(TOKEN).join('***');

async function api(host, metodo, caminho, params = {}) {
  const url = new URL(`${host}/${VERSAO}/${caminho}`);
  const corpo = new URLSearchParams({ ...params, access_token: TOKEN });
  let resp;
  if (metodo === 'GET') {
    for (const [k, v] of corpo) url.searchParams.set(k, v);
    resp = await fetch(url);
  } else {
    resp = await fetch(url, { method: 'POST', body: corpo });
  }
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || json.error) {
    const e = json.error || {};
    throw new Error(semToken(`${e.message || resp.statusText} (code ${e.code ?? resp.status}${e.error_subcode ? '/' + e.error_subcode : ''})`));
  }
  return json;
}

// Descobre qual servidor aceita o token (login pelo Facebook ou pelo Instagram).
async function descobrirHost() {
  const erros = [];
  for (const host of HOSTS) {
    try {
      const r = await api(host, 'GET', IG_USER_ID, { fields: 'username' });
      return { host, username: r.username };
    } catch (e) { erros.push(`${host}: ${e.message}`); }
  }
  throw new Error('O token não funcionou em nenhum servidor da Meta.\n' + erros.join('\n'));
}

async function esperarContainer(host, id, tipo) {
  const limite = Date.now() + (tipo === 'reel' ? 10 : 3) * 60_000;
  while (Date.now() < limite) {
    const r = await api(host, 'GET', id, { fields: 'status_code,status' });
    if (r.status_code === 'FINISHED') return;
    if (r.status_code === 'ERROR' || r.status_code === 'EXPIRED') throw new Error(`Instagram recusou o arquivo: ${r.status || r.status_code}`);
    await dormir(5000);
  }
  throw new Error('O Instagram demorou demais para processar o arquivo.');
}

async function publicar(host, item) {
  const mediaUrl = `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${item.arquivo}`;
  const params = { caption: item.legenda };
  if (item.tipo === 'reel') Object.assign(params, { media_type: 'REELS', video_url: mediaUrl, share_to_feed: 'true', thumb_offset: '0' });
  else params.image_url = mediaUrl;

  const container = await api(host, 'POST', `${IG_USER_ID}/media`, params);
  await esperarContainer(host, container.id, item.tipo);

  let pub;
  try { pub = await api(host, 'POST', `${IG_USER_ID}/media_publish`, { creation_id: container.id }); }
  catch (e) { // "Media ID is not available": tenta mais uma vez
    console.log('Primeira tentativa de publicar falhou, tentando de novo em 20 s:', e.message);
    await dormir(20000);
    pub = await api(host, 'POST', `${IG_USER_ID}/media_publish`, { creation_id: container.id });
  }
  let permalink = '';
  try { permalink = (await api(host, 'GET', pub.id, { fields: 'permalink' })).permalink || ''; } catch {}
  return { status: 'publicado', media_id: pub.id, permalink, publicado_em: new Date().toISOString() };
}

const { host, username } = await descobrirHost();
console.log(`Token OK: conta @${username} (servidor ${host.replace('https://', '')}).`);
if (MODO === 'verificar') process.exit(0);

fs.mkdirSync('publicados', { recursive: true });
const pendentes = fs.existsSync('fila')
  ? fs.readdirSync('fila').filter(f => f.endsWith('.json') && !fs.existsSync(path.join('publicados', f))).sort()
  : [];
if (!pendentes.length) console.log('Nada na fila para publicar.');

let falhou = false;
for (const nome of pendentes) {
  let resultado;
  try {
    const item = JSON.parse(fs.readFileSync(path.join('fila', nome), 'utf8'));
    if (!['reel', 'foto'].includes(item.tipo) || !item.arquivo || !item.legenda) throw new Error('Item da fila incompleto (tipo, arquivo e legenda são obrigatórios).');
    if (!fs.existsSync(item.arquivo)) throw new Error(`Arquivo ${item.arquivo} não está no repositório.`);
    resultado = await publicar(host, item);
    console.log(`${nome}: publicado (media ${resultado.media_id}) ${resultado.permalink}`);
  } catch (e) {
    falhou = true;
    resultado = { status: 'erro', erro: semToken(e.message), em: new Date().toISOString() };
    console.error(`${nome}: ERRO — ${resultado.erro}`);
  }
  fs.writeFileSync(path.join('publicados', nome), JSON.stringify(resultado, null, 2) + '\n');
}
if (falhou) process.exitCode = 1;
