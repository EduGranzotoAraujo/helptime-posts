// Gera a voz do Nino com o Google Cloud Text-to-Speech.
// Roda na GitHub Action .github/workflows/voz-nino.yml.
//
// MODO=amostras → gera a mesma frase em várias vozes pt-BR (voz/amostras/*.mp3) para o dono escolher.
// MODO=pedidos  → para cada voz/pedidos/<nome>.json sem resultado, gera voz/audios/<nome>/<id>.wav
//                 e voz/audios/<nome>/pronto.json.
//
// Pedido: { "falas": [ { "id": "f1", "texto": "Ei, você aí..." }, ... ],
//           "voz": "pt-BR-...", "velocidade": 0.95, "tom": 3 }   (voz/velocidade/tom são opcionais)
// Padrões vêm de voz/nino-voz.json (a voz escolhida pelo dono).
//
// Segredo necessário: GOOGLE_TTS_API_KEY (nunca é impresso).

import fs from 'node:fs';
import path from 'node:path';

const KEY = process.env.GOOGLE_TTS_API_KEY;
const MODO = process.env.MODO || 'pedidos';
const API = 'https://texttospeech.googleapis.com/v1';
if (!KEY) { console.error('Falta o segredo GOOGLE_TTS_API_KEY (Settings → Secrets and variables → Actions).'); process.exit(1); }
const semChave = s => String(s).split(KEY).join('***');

async function chamar(caminho, corpo) {
  const url = `${API}/${caminho}${caminho.includes('?') ? '&' : '?'}key=${encodeURIComponent(KEY)}`;
  const r = await fetch(url, corpo ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(semChave(`${j.error?.message || r.statusText} (HTTP ${r.status})`));
  return j;
}

// Sintetiza; se a voz não aceitar "tom" (ex.: Chirp 3 HD), tenta de novo sem ele.
async function sintetizar(texto, { voz, velocidade = 1, tom = 0, formato = 'LINEAR16' }) {
  const audioConfig = { audioEncoding: formato, sampleRateHertz: 48000, speakingRate: velocidade };
  if (tom) audioConfig.pitch = tom;
  const corpo = { input: { text: texto }, voice: { languageCode: 'pt-BR', name: voz }, audioConfig };
  try { return Buffer.from((await chamar('text:synthesize', corpo)).audioContent, 'base64'); }
  catch (e) {
    if (!tom) throw e;
    console.log(`  ${voz}: sem ajuste de tom (${e.message.slice(0, 80)})`);
    delete corpo.audioConfig.pitch;
    return Buffer.from((await chamar('text:synthesize', corpo)).audioContent, 'base64');
  }
}

// Duração de um WAV PCM (LINEAR16).
function duracaoWav(buf) {
  const taxa = buf.readUInt32LE(24), bytesSeg = buf.readUInt32LE(28);
  let p = 12;
  while (p < buf.length - 8) { const id = buf.toString('ascii', p, p + 4), tam = buf.readUInt32LE(p + 4); if (id === 'data') return tam / bytesSeg; p += 8 + tam; }
  return (buf.length - 44) / (taxa * 2);
}

if (MODO === 'amostras') {
  const FRASE = 'Ei, você aí. Prova chegando? Respira. A gente faz um pouquinho de cada vez, vinte e cinco minutinhos. Eu fico aqui com você.';
  const { voices = [] } = await chamar('voices?languageCode=pt-BR');
  const nomes = voices.map(v => `${v.name} (${v.ssmlGender})`).sort();
  fs.mkdirSync('voz/amostras', { recursive: true });
  fs.writeFileSync('voz/amostras/vozes-disponiveis.txt', nomes.join('\n') + '\n');
  console.log(`${voices.length} vozes pt-BR disponíveis.`);
  // Candidatas para um Nino "fofo e calmo": vozes femininas/neutras, um pouco mais agudas e devagar.
  const femininas = voices.filter(v => v.ssmlGender === 'FEMALE');
  const pega = re => femininas.filter(v => re.test(v.name)).map(v => v.name);
  const candidatas = [
    ...pega(/Chirp3-HD/).slice(0, 3).map(n => ({ voz: n, velocidade: 0.92, tom: 0 })),
    ...pega(/Neural2/).slice(0, 2).map(n => ({ voz: n, velocidade: 0.92, tom: 4 })),
    ...pega(/Wavenet/).slice(0, 2).map(n => ({ voz: n, velocidade: 0.92, tom: 4 })),
  ];
  const lista = [];
  for (const [i, c] of candidatas.entries()) {
    const arq = `voz/amostras/${String(i + 1).padStart(2, '0')}-${c.voz}.mp3`;
    try {
      fs.writeFileSync(arq, await sintetizar(FRASE, { ...c, formato: 'MP3' }));
      lista.push({ arquivo: arq, ...c });
      console.log(`Amostra ${arq}`);
    } catch (e) { console.error(`Falhou ${c.voz}: ${e.message}`); }
  }
  fs.writeFileSync('voz/amostras/amostras.json', JSON.stringify({ frase: FRASE, amostras: lista }, null, 2) + '\n');
  if (!lista.length) process.exit(1);
  process.exit(0);
}

// MODO pedidos
const padrao = fs.existsSync('voz/nino-voz.json') ? JSON.parse(fs.readFileSync('voz/nino-voz.json', 'utf8')) : null;
const pedidos = fs.existsSync('voz/pedidos') ? fs.readdirSync('voz/pedidos').filter(f => f.endsWith('.json')) : [];
let falhou = false;
for (const nomeArq of pedidos) {
  const nome = nomeArq.replace(/\.json$/, '');
  const pasta = path.join('voz/audios', nome);
  if (fs.existsSync(path.join(pasta, 'pronto.json'))) continue;
  fs.mkdirSync(pasta, { recursive: true });
  const resultado = { status: 'pronto', falas: [] };
  try {
    const ped = JSON.parse(fs.readFileSync(path.join('voz/pedidos', nomeArq), 'utf8'));
    const cfg = { voz: ped.voz || padrao?.voz, velocidade: ped.velocidade ?? padrao?.velocidade ?? 0.92, tom: ped.tom ?? padrao?.tom ?? 0 };
    if (!cfg.voz) throw new Error('Nenhuma voz definida (voz/nino-voz.json ainda não existe e o pedido não traz "voz").');
    for (const f of ped.falas || []) {
      const wav = await sintetizar(f.texto, cfg);
      fs.writeFileSync(path.join(pasta, `${f.id}.wav`), wav);
      resultado.falas.push({ id: f.id, texto: f.texto, arquivo: `${pasta}/${f.id}.wav`, duracao: +duracaoWav(wav).toFixed(3) });
      console.log(`${nome}/${f.id}: ${resultado.falas.at(-1).duracao}s`);
    }
    Object.assign(resultado, cfg);
  } catch (e) {
    falhou = true;
    Object.assign(resultado, { status: 'erro', erro: semChave(e.message) });
    console.error(`${nome}: ERRO — ${resultado.erro}`);
  }
  fs.writeFileSync(path.join(pasta, 'pronto.json'), JSON.stringify(resultado, null, 2) + '\n');
}
if (!pedidos.length) console.log('Nenhum pedido de voz.');
if (falhou) process.exitCode = 1;
