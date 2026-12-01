#!/usr/bin/env python3
"""Prepara a fala do Nino para um Reel.

Uso:
  python3 modelos/fala.py --duracao 12.0 --saida build/ \
      --fala voz/audios/<nome>/f1.wav:0.3:"Ei, você aí. Prova amanhã?" \
      --fala voz/audios/<nome>/f2.wav:3.2:"Tudo numa noite não cabe." ...

Gera em --saida:
  voz.js     → window.VOZ (abertura da boca 0..1 por quadro, 30 fps) e window.LEG (legendas)
  voz.wav    → trilha só com a voz, posicionada no tempo, 48 kHz estéreo
  mix.wav    → voz + música calma (acorde + sinos) com a música abaixando quando o Nino fala
Os tempos de início são em segundos. A fala não pode passar da duração.
"""
import argparse, json, os, subprocess, wave, array, math

FPS, SR = 30, 48000

def ler_wav(caminho):
    """Lê WAV PCM 16 bits (mono ou estéreo) e devolve amostras mono em 48 kHz via ffmpeg."""
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', caminho, '-f', 's16le', '-ac', '1', '-ar', str(SR), '-'],
                         check=True, capture_output=True).stdout
    return array.array('h', raw)

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--duracao', type=float, required=True)
    ap.add_argument('--saida', required=True)
    ap.add_argument('--fala', action='append', required=True, help='arquivo.wav:inicio:texto da legenda')
    ap.add_argument('--musica', default='', help='expressão aevalsrc alternativa (opcional)')
    a = ap.parse_args()
    os.makedirs(a.saida, exist_ok=True)
    n = int(round(a.duracao * SR))
    voz = array.array('h', bytes(2 * n))
    leg = []
    for item in a.fala:
        arq, ini, texto = item.split(':', 2)
        ini = float(ini)
        s = ler_wav(arq)
        o = int(ini * SR)
        if o + len(s) > n:
            raise SystemExit(f'A fala "{texto}" termina em {ini + len(s)/SR:.2f}s, depois da duração {a.duracao}s.')
        for i, v in enumerate(s):
            voz[o + i] = v
        leg.append({'ini': round(ini, 3), 'fim': round(ini + len(s) / SR, 3), 'texto': texto})

    # Abertura da boca por quadro: RMS em janela de 1 quadro, normalizado e suavizado.
    passo = SR // FPS
    rms = []
    for q in range(int(math.ceil(a.duracao * FPS))):
        bloco = voz[q * passo:(q + 1) * passo]
        rms.append(math.sqrt(sum(x * x for x in bloco) / max(1, len(bloco))) if bloco else 0.0)
    topo = sorted(rms)[int(len(rms) * 0.95)] or 1.0
    boca, ant = [], 0.0
    for r in rms:
        alvo = min(1.0, r / topo)
        alvo = 0.0 if alvo < 0.08 else alvo
        ant = ant + (alvo - ant) * (0.7 if alvo > ant else 0.45)  # abre rápido, fecha um pouco mais devagar
        boca.append(round(ant, 3))
    with open(os.path.join(a.saida, 'voz.js'), 'w', encoding='utf-8') as f:
        f.write(f'window.DUR={a.duracao};\n' + 'window.VOZ=' + json.dumps(boca) + ';\nwindow.LEG=' + json.dumps(leg, ensure_ascii=False) + ';\n')

    with wave.open(os.path.join(a.saida, 'voz-mono.wav'), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes(voz.tobytes())

    T = a.duracao
    musica = a.musica or (
        f"0.07*min(t/0.08,1)*min(({T}-t)/0.3,1)*(sin(2*PI*220*t)+0.7*sin(2*PI*277.18*t)+0.6*sin(2*PI*329.63*t))*(0.8+0.2*sin(2*PI*t/({T}/3)))")
    # Música mais baixa enquanto o Nino fala (sidechain simples), voz em primeiro plano.
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y',
                    '-f', 'lavfi', '-i', f"aevalsrc='{musica}':s={SR}:d={T}",
                    '-i', os.path.join(a.saida, 'voz-mono.wav'),
                    '-filter_complex',
                    '[1:a]aformat=channel_layouts=stereo,asplit=2[v][sc];'
                    '[0:a]aformat=channel_layouts=stereo[m];'
                    '[m][sc]sidechaincompress=threshold=0.02:ratio=6:attack=20:release=400[md];'
                    '[v]volume=1.6,highpass=f=90[vv];'
                    '[md][vv]amix=inputs=2:normalize=0,alimiter=limit=0.95[out]',
                    '-map', '[out]', '-ar', str(SR), '-ac', '2', os.path.join(a.saida, 'mix.wav')], check=True)
    print(json.dumps({'quadros': len(boca), 'legendas': leg}, ensure_ascii=False))

if __name__ == '__main__':
    main()
