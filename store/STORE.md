# Página na Chrome Web Store: textos para copiar e colar

Tudo aqui é para o [Developer Dashboard](https://chrome.google.com/webstore/devconsole).
O idioma padrão da extensão é inglês (`default_locale: en`). A interface, o nome e a descrição curta
estão traduzidos para 19 idiomas: en, pt_BR, pt_PT, es, fr, de, it, nl, pl, ru, uk, tr, ja, ko,
zh_CN, zh_TW, id, vi e hi. O Chrome escolhe sozinho pelo idioma do navegador.
No painel, preencha a página em **English** e adicione **Português (Brasil)** como segundo idioma
(os outros idiomas podem ficar só com a descrição em inglês; o nome e o resumo já vêm traduzidos do zip).

## Arquivos

| O quê | Arquivo |
|---|---|
| Pacote | `dist/ytmusic-crossfade-<versão>.zip` (gerar com `python scripts/build_zip.py`) |
| Ícone da loja (128×128) | `icons/icon-128.png` |
| Captura de tela 1280×800 (inglês) | `store/screenshot-1.png` |
| Captura de tela 1280×800 (português) | `store/screenshot-2.png` |

As capturas são geradas por `store/promo.html` + `store/promo.js` (ver comentário no arquivo).

## Aba "Store listing"

**Name:** Crossfade for YouTube Music *(vem do manifest)*

**Category:** Entertainment *(ou "Tools")*

### Summary (até 132 caracteres; vem do manifest)

- en: `Real, smooth crossfade between songs on YouTube Music, in a single tab. Works at the end of a track and when you skip.`
- pt-BR: `Crossfade real e suave entre músicas no YouTube Music, numa única aba. Funciona no fim da faixa e ao pular de música.`

### Description: English

```
Crossfade for YouTube Music makes one song blend into the next, with both songs actually playing at the same time, all in a single tab.

FEATURES
• True crossfade: the end of the current song and the start of the next one overlap
• Also works when you skip, go back or pick another song (can be turned off)
• Separate durations for end-of-track and manual skips, up to 30 seconds
• Four fade curves: equal power, linear, S-curve and exponential, with a live preview
• Skips the silence at the end of tracks, so the transition starts where the music ends
• No second tab, no account, no setup: just play music

HOW IT WORKS
YouTube Music plays everything through a single player, which normally can't play two songs at once. The extension keeps a copy of the audio the player has already downloaded, decodes the last seconds of the current song and plays them through the Web Audio API while the player moves on to the next song.

PRIVACY
The extension does not collect, store or send any data. It only runs on music.youtube.com, and your settings are saved in Chrome's own sync storage.

Open source (MIT): https://github.com/walkerfelipe/ytmusic-crossfade

This is an independent project. It is not affiliated with, endorsed by or sponsored by YouTube or Google.
```

### Description: Português (Brasil)

```
O Crossfade for YouTube Music faz uma música se misturar com a próxima, com as duas tocando ao mesmo tempo de verdade, numa única aba.

RECURSOS
• Crossfade real: o fim da música atual e o começo da próxima tocam sobrepostos
• Também funciona quando você pula, volta ou escolhe outra música (pode ser desligado)
• Durações separadas para o fim da música e para a troca manual, até 30 segundos
• Quatro curvas de fade: potência constante, linear, curva S e exponencial, com prévia
• Pula o silêncio no fim das faixas, para a transição começar onde a música acaba
• Sem segunda aba, sem conta e sem configuração: é só ouvir música

COMO FUNCIONA
O YouTube Music toca tudo por um único player, que normalmente não consegue tocar duas músicas ao mesmo tempo. A extensão guarda uma cópia do áudio que o player já baixou, decodifica os últimos segundos da música atual e toca esse trecho pela Web Audio API enquanto o player passa para a próxima música.

PRIVACIDADE
A extensão não coleta, não guarda e não envia nenhum dado. Ela só roda em music.youtube.com, e as configurações ficam salvas no armazenamento do próprio Chrome.

Código aberto (MIT): https://github.com/walkerfelipe/ytmusic-crossfade

Projeto independente, sem afiliação, endosso ou patrocínio do YouTube ou do Google.
```

## Aba "Privacy practices"

**Single purpose description:**
```
Adds a real crossfade between songs on YouTube Music (music.youtube.com): the end of the current song overlaps with the start of the next one.
```

**Permission justification: `storage`:**
```
Saves the user's settings (on/off, crossfade durations, fade curve, skip-silence option) with chrome.storage.sync. Nothing else is stored.
```

**Host permission justification: `https://music.youtube.com/*`** (content scripts):
```
The extension only works on YouTube Music. Its content script needs access to the YouTube Music page to read the audio the player has already downloaded and to control the player's volume during the crossfade. It does not run on any other site.
```

**Remote code:** No, I am not using remote code. *(todo o código vai dentro do .zip)*

**Data usage:** não marque nenhuma categoria de dado. Marque as três declarações:
- I do not sell or transfer user data to third parties, outside of the approved use cases
- I do not use or transfer user data for purposes that are unrelated to my item's single purpose
- I do not use or transfer user data to determine creditworthiness or for lending purposes

**Privacy policy URL:** pode ficar em branco, porque a extensão não coleta dados. Se o painel exigir, use
`https://github.com/walkerfelipe/ytmusic-crossfade#privacy`.

## Aba "Distribution"

- **Visibility:** Public
- **Regions:** All regions
- **Pricing:** Free
