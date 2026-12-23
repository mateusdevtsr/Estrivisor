const fs = require('fs');
const path = require('path');

// Tamanho e lugar da janela principal, lembrados entre uma abertura e outra (janela.json na pasta de dados do app).
const NOME_ARQUIVO = 'janela.json';
const PADRAO = { width: 1400, height: 750 };
const MINIMO = { width: 480, height: 400 };

function lerJanela(pasta) {
  try { return JSON.parse(fs.readFileSync(path.join(pasta, NOME_ARQUIVO), 'utf8')); } catch (e) { return null; }
}
function gravarJanela(pasta, estado) {
  try {
    fs.mkdirSync(pasta, { recursive: true });
    const destino = path.join(pasta, NOME_ARQUIVO);
    fs.writeFileSync(destino + '.tmp', JSON.stringify(estado));
    fs.renameSync(destino + '.tmp', destino);
  } catch (e) { console.warn('[janela] não consegui guardar o tamanho:', e.message); }
}

// Onde abrir: o lugar guardado, se ele ainda existe (o segundo monitor pode ter sido desligado); senão, no meio da
// tela principal. Nunca maior que o monitor. "areas" = área útil de cada monitor, a principal primeiro.
function ondeAbrir(salvo, areas) {
  const lista = (Array.isArray(areas) ? areas : []).filter((a) => a && a.width > 0 && a.height > 0);
  const n = (v) => (Number.isFinite(v) ? Math.round(v) : null);
  const s = salvo && typeof salvo === 'object' ? { x: n(salvo.x), y: n(salvo.y), width: n(salvo.width), height: n(salvo.height) } : {};
  const temTamanho = s.width >= MINIMO.width && s.height >= MINIMO.height;
  const tamanho = temTamanho ? { width: s.width, height: s.height } : { ...PADRAO };
  const maximizada = Boolean(salvo && salvo.maximizada === true);
  // A barra de título (o meio dela) precisa estar visível em algum monitor, senão não dá para arrastar a janela.
  const cx = s.x + Math.round(tamanho.width / 2); const cy = s.y + 15;
  const area = temTamanho && s.x !== null && s.y !== null && lista.find((a) => cx >= a.x && cx < a.x + a.width && cy >= a.y && cy < a.y + a.height);
  const caber = (a) => ({ width: Math.min(tamanho.width, a.width), height: Math.min(tamanho.height, a.height) });
  if (area) return { x: s.x, y: s.y, ...caber(area), maximizada };
  return { ...(lista[0] ? caber(lista[0]) : tamanho), maximizada };
}

// Tela travada: recarrega sozinha, mas se cair 3 vezes em 1 minuto para e avisa (senão ficaria piscando para sempre).
function criarFreioDeQueda({ maximo = 3, janelaMs = 60000, agora = () => Date.now() } = {}) {
  let quedas = [];
  return { podeRecarregar() { const t = agora(); quedas = quedas.filter((x) => t - x < janelaMs); quedas.push(t); return quedas.length < maximo; }, zerar() { quedas = []; } };
}

module.exports = { lerJanela, gravarJanela, ondeAbrir, criarFreioDeQueda, MINIMO };
