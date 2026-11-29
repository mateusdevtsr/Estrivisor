'use strict';
// ============================================================
// Teste da captura de som por programa (antes de colocar no Estrivisor).
//
// Uso (PowerShell, na pasta do projeto):
//   node nativo\captura-som\teste-captura.js chrome
//   node nativo\captura-som\teste-captura.js msedge
//   node nativo\captura-som\teste-captura.js spotify
//
// O que faz:
//   1) acha o programa aberto (o processo principal dele);
//   2) captura SÓ o som desse programa por 10 segundos e mede o volume;
//   3) captura o som do PC inteiro MENOS esse programa por 5 segundos (pra comparar).
// Nada é gravado em disco e nada é enviado pra internet: só mostra números na tela.
// Precisa do arquivo captura_som.node nesta mesma pasta (vem do GitHub Actions).
// ============================================================
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const nome = String(process.argv[2] || 'chrome').replace(/\.exe$/i, '');
if (!/^[A-Za-z0-9_.-]{1,60}$/.test(nome)) {
  console.error('Nome de programa inválido. Ex.: chrome, msedge, spotify');
  process.exit(1);
}
if (process.platform !== 'win32') {
  console.error('Este teste é só para Windows.');
  process.exit(1);
}

console.log(`Windows: ${os.release()} (a captura por programa precisa do Windows 10 2004 atualizado ou do Windows 11)`);

let addon;
try {
  addon = require(path.join(__dirname, 'captura_som.node'));
} catch (e) {
  console.error('Não achei ou não consegui abrir captura_som.node nesta pasta:', e.message);
  process.exit(1);
}

// Processo principal: o que tem esse nome e cujo "pai" NÃO tem o mesmo nome
// (o Chrome abre vários processos; capturando o principal, os filhos vêm junto).
function processoPrincipal(nomeProg) {
  const comando = `Get-CimInstance Win32_Process -Filter "Name='${nomeProg}.exe'" | Select-Object ProcessId,ParentProcessId | ConvertTo-Json -Compress`;
  let lista;
  try {
    const saida = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', comando], { encoding: 'utf8', timeout: 15000 }).trim();
    if (!saida) return null;
    lista = JSON.parse(saida);
  } catch (e) {
    console.error('Não consegui listar os programas:', e.message);
    return null;
  }
  if (!Array.isArray(lista)) lista = [lista];
  const ids = new Set(lista.map((p) => p.ProcessId));
  const raiz = lista.find((p) => !ids.has(p.ParentProcessId)) || lista[0];
  return raiz ? { pid: raiz.ProcessId, total: lista.length } : null;
}

// Mede o que chegou: PCM 16 bits, estéreo, 48 kHz (4 bytes por "quadro").
function medidor() {
  let bytes = 0, pedacos = 0, pico = 0, somaQuad = 0, amostras = 0;
  return {
    receber(buf) {
      pedacos++;
      bytes += buf.length;
      for (let i = 0; i + 1 < buf.length; i += 2) {
        const v = buf.readInt16LE(i);
        const a = Math.abs(v);
        if (a > pico) pico = a;
        somaQuad += v * v;
        amostras++;
      }
    },
    resumo(segundos) {
      const segundosDeAudio = bytes / 192000;
      const rms = amostras ? Math.sqrt(somaQuad / amostras) : 0;
      return {
        pedacos,
        segundosDeAudio: segundosDeAudio.toFixed(1),
        cobertura: Math.round((segundosDeAudio / segundos) * 100),
        picoPorcento: Math.round((pico / 32767) * 100),
        volumeMedioDb: rms ? (20 * Math.log10(rms / 32767)).toFixed(1) : '-inf',
      };
    },
  };
}

function capturar(rotulo, segundos, iniciar) {
  return new Promise((resolve) => {
    const cap = new addon.LoopbackCapture();
    const m = medidor();
    try {
      iniciar(cap, (buf) => m.receber(buf));
    } catch (e) {
      console.log(`\n[${rotulo}] NÃO INICIOU: ${e.message}`);
      return resolve(null);
    }
    console.log(`\n[${rotulo}] capturando por ${segundos} s...`);
    setTimeout(() => {
      const erro = cap.lastError;
      try { cap.stop(); } catch (e) { console.log(`[${rotulo}] erro ao parar: ${e.message}`); }
      const r = m.resumo(segundos);
      console.log(`[${rotulo}] ${r.pedacos} pedaços, ${r.segundosDeAudio} s de áudio com som (${r.cobertura}% do tempo), pico ${r.picoPorcento}%, volume médio ${r.volumeMedioDb} dB`);
      if (erro) console.log(`[${rotulo}] aviso do módulo: ${erro}`);
      resolve(r);
    }, segundos * 1000);
  });
}

(async () => {
  const alvo = processoPrincipal(nome);
  if (!alvo) {
    console.error(`\nNão achei o programa "${nome}" aberto. Abra ele, toque algo e rode de novo.`);
    process.exit(1);
  }
  console.log(`Programa: ${nome}.exe — processo principal ${alvo.pid} (${alvo.total} processo(s) no total)`);
  console.log('>>> Deixe uma música/vídeo TOCANDO nele agora. <<<');

  const soPrograma = await capturar(`só o ${nome}`, 10, (cap, cb) => cap.start(alvo.pid, cb));
  const resto = await capturar(`PC inteiro menos o ${nome}`, 5, (cap, cb) => cap.startSystemAudio(cb, alvo.pid));

  console.log('\n===== RESULTADO =====');
  if (!soPrograma) {
    console.log('A captura por programa NÃO funcionou neste Windows. O Estrivisor usaria "Todo o computador" (como hoje).');
  } else if (soPrograma.cobertura >= 50 && soPrograma.picoPorcento > 1) {
    console.log(`FUNCIONOU: chegou o som do ${nome} (${soPrograma.cobertura}% do tempo com som).`);
  } else if (soPrograma.pedacos === 0) {
    console.log(`Iniciou, mas não chegou som nenhum do ${nome}. Ele estava tocando? Tente de novo com o som tocando.`);
  } else {
    console.log(`Chegou pouco som (${soPrograma.cobertura}% do tempo). Se ele estava tocando o tempo todo, me mande este resultado.`);
  }
  if (resto) console.log(`"PC inteiro menos um programa": ${resto.pedacos ? 'funcionou' : 'iniciou, mas sem outros sons tocando'}.`);
  else console.log('"PC inteiro menos um programa": não funcionou neste Windows.');
  process.exit(0);
})();
