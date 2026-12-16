# Crossfade for YouTube Music

<img src="icons/icon-128.png" width="64" align="right" alt="">

Extensão do Chrome (Manifest V3) que faz **crossfade real** entre músicas no YouTube Music:
a música que está acabando e a próxima tocam sobrepostas, **numa única aba**.

*Real crossfade between songs on YouTube Music, in a single tab. UI in 19 languages, picked automatically from your browser language.*

![Crossfade for YouTube Music](store/screenshot-1.png)

## Como instalar (modo desenvolvedor)

1. Abra `chrome://extensions`.
2. Ative **Modo do desenvolvedor** (canto superior direito).
3. Clique em **Carregar sem compactação** e escolha esta pasta.
4. Abra (ou recarregue) `https://music.youtube.com`.
5. Clique em qualquer lugar da página (o Chrome só libera a Web Audio depois de uma interação).

## Configurações (ícone da extensão)

| Opção | Padrão | O que faz |
|---|---|---|
| Ativado | ligado | Liga/desliga tudo. |
| Fim da música → Duração | 6 s | 1–30 s. Em faixas curtas fica limitada a 1/3 da duração da faixa. |
| Pular silêncio no fim da música | ligado | Detecta até 15 s de silêncio (abaixo de ~-50 dB) no fim da faixa e termina a transição onde o som acaba. |
| Crossfade ao trocar manualmente | ligado | Faz o crossfade também quando você pula de música. |
| Troca manual → Duração | 6 s | 1–30 s, separada da duração do fim da música. |
| Curva | Potência constante | Potência constante, Linear, Curva S ou Exponencial (dB), com prévia no popup. |
| Log no console (debug) | desligado | Mensagens com o prefixo `[YTM Crossfade]` no console da página. |

## Como funciona

O YouTube Music usa um único `<video>` alimentado por Media Source Extensions (MSE).
Um player só não toca duas músicas ao mesmo tempo, então:

1. **`src/page.js`** roda no *MAIN world* em `document_start`, antes dos scripts do site, e
   intercepta `MediaSource.addSourceBuffer` e `SourceBuffer.appendBuffer`. Assim ele guarda
   uma cópia dos pedaços de **áudio** que o player baixa, com o intervalo de tempo que cada um
   cobre (calculado pela diferença do `buffered` antes e depois de cada append).
2. Uns segundos antes do ponto de crossfade, ele junta o *init segment* com os últimos
   pedaços e decodifica com `decodeAudioData`. O resultado é o final da música atual
   num `AudioBuffer`, alinhado pelo fim da faixa.
3. No ponto de crossfade:
   - o final decodificado começa a tocar pela Web Audio, exatamente da posição atual;
   - o áudio do player (ligado à Web Audio por `createMediaElementSource` → `GainNode`) é silenciado;
   - a extensão clica em **próxima** (ou usa `movie_player.nextVideo()`).
4. Quando a próxima música realmente começa a tocar, as duas fazem um fade de
   **potência constante**: o final antigo sai e a nova entra, no tempo que ainda sobra do final antigo.

O YouTube Music toca sem pausa entre faixas (gapless): a próxima faixa é colada no mesmo
`SourceBuffer` com outro `timestampOffset`. Por isso o tempo da faixa vem da API do player
(`movie_player.getCurrentTime()/getDuration()`), e os pedaços capturados são separados por faixa
pelo par *init segment* + `timestampOffset`.

### Troca manual (opcional)

Quando você pula de música, a antiga é cortada na hora. Para fazer crossfade nesse caso:

- enquanto a música toca, a extensão mantém **decodificados os próximos segundos** a partir da posição atual;
- ela intercepta a troca de fonte do `<video>` (setter de `src`, `load()`, `removeAttribute('src')`,
  com o evento `emptied` como plano B) **antes do corte**, quando `currentTime` ainda é a posição exata;
- o trecho decodificado continua tocando pela Web Audio com fade out, e a nova faixa entra com fade in.

O `src/bridge.js` só repassa as configurações do `chrome.storage` para o `page.js`.

## Quando o crossfade não acontece (de propósito)

- Antes do primeiro clique/tecla na página (o AudioContext ainda não pode tocar).
- Durante anúncios.
- Em faixas curtas (menores que `2 × duração + 5 s`).
- Quando o final da faixa ainda não foi baixado ou não decodificou: a música termina normalmente.
- Na troca manual, se a opção **"Crossfade ao trocar de música manualmente"** estiver desligada,
  ou se o trecho à frente ainda não estiver decodificado (logo depois de abrir a faixa ou de pular para outro ponto dela).
- No modo **repetir uma**, ele volta ao início da mesma música (também com crossfade).

## Limitações conhecidas

- Testado no Chrome com áudio AAC (`audio/mp4`), que é o formato que o YouTube Music entrega hoje.
  O caminho WebM/Opus é suportado no código, mas não foi testado.
- Se o YouTube passar a rodar o MSE dentro de um Web Worker, os ganchos na página deixam de
  ver os dados e o crossfade simplesmente não acontece (a música toca normal).
- Se o próprio YouTube Music usar `createMediaElementSource` no mesmo `<video>`, só um dos dois
  consegue; nesse caso a extensão desiste sem quebrar a reprodução.
- Seletores do player (`.next-button`, `ytmusic-player-bar`, `#movie_player`) podem mudar com
  atualizações do site.
- Durante a transição a próxima música é baixada normalmente; a sobreposição não usa banda extra.

## Privacy

**English:** this extension does not collect, store or transmit any personal data. It runs only on
`music.youtube.com`, processes audio locally in the browser, and saves its settings with
`chrome.storage.sync`. No analytics, no remote code, no network requests of its own.

**Português:** a extensão não coleta, não guarda e não envia nenhum dado pessoal. Ela roda só em
`music.youtube.com`, processa o áudio localmente no navegador e salva as configurações com
`chrome.storage.sync`. Sem analytics, sem código remoto e sem requisições de rede próprias.

## Gerar o pacote para a Chrome Web Store

```
python scripts/build_zip.py
```

Gera `dist/ytmusic-crossfade-<versão>.zip` só com os arquivos da extensão. Os textos da página da
loja, a justificativa das permissões e as capturas de tela estão em [`store/`](store/STORE.md).

## Apoie o projeto / Support

Se a extensão te ajudou, você pode apoiar com Bitcoin. *If you enjoy the extension, you can support it with Bitcoin.*

**Bitcoin (on-chain):**

```
bc1qdtg5e37r3wyte8q0naxfn0v6sap8cnv9d8m7fh
```

## Licença

[MIT](LICENSE). Projeto independente, sem afiliação com o YouTube ou o Google.
