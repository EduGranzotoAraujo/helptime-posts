# Modelos dos Reels do HelpTime

- `nino-reel-modelo.html`: Reel aprovado pelo dono em 20/11/2026 (11 s). Contém as funções de desenho do Nino (`face`, `ninoFoco`, `ninoPausa`, `ninoFesta`) e a estrutura `window.render(t)`. Reaproveite o desenho do Nino a partir daqui; mude cenas, textos e animações conforme o tema do dia.
- `render.js`: gera os quadros JPEG a 30 fps com Playwright (ajuste a duração na linha `n = Math.round(<segundos> * fps)`).
- `nino-reel-modelo.mp4`: o vídeo de referência.
- `mascotes-estudo.png/html`: folha de estudo com as 3 propostas de mascote; o escolhido foi o Nino (cometinha verde-sálvia).

## Nino falando (desde 30/11/2026)

- `modelos/nino-fala-modelo.html`: Reel com o Nino FALANDO (boca sincronizada com a voz + legenda na tela). Lê `voz.js` (na mesma pasta do HTML) com `window.DUR`, `window.VOZ` (abertura da boca por quadro) e `window.LEG` (falas com início/fim). As 4 cenas acompanham as 4 falas (começo, meio, virada, CTA).
- `modelos/fala.py`: junta os WAVs das falas no tempo, gera `voz.js`, `voz-mono.wav` e `mix.wav` (voz + música calma que abaixa quando o Nino fala).
- `modelos/render-fala.js`: igual ao render.js, mas usa a duração de `window.DUR`.
- A voz vem da Action "Voz do Nino" (`scripts/voz-nino.mjs`, Google Cloud TTS, segredo `GOOGLE_TTS_API_KEY`): crie `voz/pedidos/<nome>.json` com `{"falas":[{"id":"f1","texto":"..."}]}`, faça push e espere `voz/audios/<nome>/pronto.json`. A voz oficial fica em `voz/nino-voz.json`.
