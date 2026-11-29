# captura-som (Estrivisor)

Captura o som de **um programa só** (ex.: só o Chrome, só o Spotify) ou do **PC inteiro menos um programa**, no Windows.
Base para o futuro "🎵 Transmitir som" e para o som da transmissão de tela sem eco.

## De onde veio

- Copiado de **WerdoxDev/application-loopback** (pacote npm `loopback-capture` 5.0.0), commit
  `60a1b388ddc9ed4135e0bbd0de3a0feb175af0bd` (19/11/2026), autor Matin Tat.
- Licença **MIT**: pode usar e alterar à vontade. O arquivo `LICENSE` original **tem que ficar nesta pasta**.
- Não recebe atualizações: o código só muda quando a gente mudar aqui.

## O que foi alterado em relação ao original

- Ficou só a parte do **Windows**: `linux.rs` e `process_tree.rs` não foram copiados.
- `src/lib.rs`: tirada a linha `mod linux;` e colocado um aviso que impede compilar fora do Windows.
- Não usa o pacote `bindings` nem os scripts de build do npm: o `.node` é compilado pelo
  GitHub Actions (`.github/workflows/captura-som.yml`) e carregado direto.
- Acrescentado `processoDaJanela(hwnd)` (em `windows.rs` e `addon.rs`, com a opção `Win32_UI_WindowsAndMessaging`
  no `Cargo.toml`): diz qual programa é dono de uma janela, pra capturar só o som da janela transmitida.
- `Cargo.lock` ficou igual ao original (as dependências do Linux continuam listadas,
  mas não são baixadas nem compiladas no Windows). O `Cargo.lock` trava as versões com código de conferência.

## Análise de segurança (28/11/2026)

- A parte do Windows **não** acessa internet, arquivos, registro nem abre programas: só usa as funções de áudio
  do Windows (WASAPI), seguindo o exemplo oficial da Microsoft (ApplicationLoopback).
- Dependências usadas no Windows: `napi`/`napi-derive` (ligação Rust ↔ Node) e `windows`/`windows-core` (oficiais da Microsoft).
- Fila limitada a 64 pedaços de áudio (descarta em vez de acumular memória); erro grave não derruba o app.
- Atenção: quando não há som, o módulo **não entrega nada** (não manda silêncio) — quem usa tem que preencher os buracos.
- Captura por programa: oficialmente Windows 11 (build 20348+); na prática funciona no Windows 10 2004+ atualizado.

## Como usar (por enquanto, só o teste)

1. GitHub > Actions > "Captura de som (compilar)" > Run workflow. Ao terminar, baixe o artefato
   `captura-som-windows-x64` e coloque `captura_som.node` nesta pasta.
2. Abra o Chrome tocando uma música e rode: `node nativo\captura-som\teste-captura.js chrome`

API: `processoDaJanela(hwnd)` → PID; `new LoopbackCapture()` → `.start(pid, (buffer) => {})` (programa + filhos), `.startSystemAudio((buffer) => {}, pidExcluido?)`,
`.stop()`, `.lastError`. Áudio: PCM 16 bits, estéreo, 48 kHz (4 bytes por quadro).
