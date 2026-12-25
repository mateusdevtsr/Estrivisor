'use strict';
// ============================================================
// Que jogo está aberto neste PC? Só no Windows, e só quando a pessoa ligou em Configurações > Privacidade.
//
// Nada disso encosta no jogo: o app lê o que a Steam e a Epic já deixam anotado no PC e os NOMES dos programas abertos.
// Daqui sai só o jogo reconhecido. A lista de programas nunca vai para o servidor.
// ============================================================
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

// Coisas da Steam que ficam abertas o dia todo e não são jogo.
const STEAM_IGNORAR = new Set([431960, 228980, 250820, 1826330, 365670, 1494420, 629520, 993090, 388080]);
// Famosos que não vêm da Steam: programa -> [nome, desenho de fundo].
const CONHECIDOS = {
  'valorant-win64-shipping.exe': ['Valorant', 'neon'], 'league of legends.exe': ['League of Legends', 'floresta'], 'lor.exe': ['Legends of Runeterra', 'floresta'],
  'fortniteclient-win64-shipping.exe': ['Fortnite', 'gelo'], 'robloxplayerbeta.exe': ['Roblox', 'floresta'], 'minecraft.windows.exe': ['Minecraft', 'floresta'],
  'genshinimpact.exe': ['Genshin Impact', 'floresta'], 'starrail.exe': ['Honkai: Star Rail', 'espaco'], 'zenlesszonezero.exe': ['Zenless Zone Zero', 'neon'], 'client-win64-shipping.exe': ['Wuthering Waves', 'gelo'],
  'escapefromtarkov.exe': ['Escape from Tarkov', 'deserto'], 'overwatch.exe': ['Overwatch', 'neon'], 'wow.exe': ['World of Warcraft', 'gelo'], 'hearthstone.exe': ['Hearthstone', 'floresta'], 'diablo iv.exe': ['Diablo IV', 'deserto'], 'sc2_x64.exe': ['StarCraft II', 'espaco'],
  'osu!.exe': ['osu!', 'neon'], 'fivem.exe': ['FiveM', 'neon'], 'gta5.exe': ['GTA V', 'neon'], 'gta5_enhanced.exe': ['GTA V', 'neon'], 'rdr2.exe': ['Red Dead Redemption 2', 'deserto'], 'worldoftanks.exe': ['World of Tanks', 'deserto'], 'wotblitz.exe': ['World of Tanks Blitz', 'deserto'],
  'rocketleague.exe': ['Rocket League', 'neon'],
};
const EXE_OK = /^[^\\/:*?"<>|\u0000-\u001f]{1,80}\.exe$/i;

// "RunningAppID    REG_DWORD    0x10a1ac" -> 1091500
function lerRunningAppID(texto) { const m = /RunningAppID\s+REG_DWORD\s+0x([0-9a-f]{1,8})/i.exec(String(texto || '')); return m ? parseInt(m[1], 16) : 0; }
// Os jogos marcados como abertos em Steam\Apps\<número> (Running = 1).
function lerSteamAbertos(texto) {
  const saida = []; let id = 0;
  for (const linha of String(texto || '').split(/\r?\n/)) {
    const k = /\\Steam\\Apps\\(\d{1,10})\s*$/i.exec(linha); if (k) { id = Number(k[1]); continue; }
    if (/^HKEY_/i.test(linha)) { id = 0; continue; }
    if (id && /^\s+Running\s+REG_DWORD\s+0x1\s*$/i.test(linha)) saida.push(id);
  }
  return saida;
}
// Atalhos de fora da Steam ganham números enormes, que não são de loja nenhuma.
const steamVale = (id) => Number.isInteger(id) && id > 0 && id < 100000000 && !STEAM_IGNORAR.has(id);
// "programa.exe","1234",... (tasklist em CSV) -> nomes em minúsculas
function lerTasklist(texto) { const s = new Set(); for (const l of String(texto || '').split(/\r?\n/)) { const m = /^"([^"]+\.exe)"/i.exec(l); if (m) s.add(m[1].toLowerCase()); } return s; }
// Jogos instalados pela Epic: programa -> nome.
function lerEpic(pasta) {
  const mapa = new Map();
  try {
    for (const f of fs.readdirSync(pasta).filter((n) => n.endsWith('.item')).slice(0, 300)) {
      try {
        const d = JSON.parse(fs.readFileSync(path.join(pasta, f), 'utf8')); const exe = String(d.LaunchExecutable || '').split(/[\\/]/).pop().toLowerCase();
        if (EXE_OK.test(exe) && typeof d.DisplayName === 'string' && d.DisplayName.trim() && d.bIsApplication !== false && !(Array.isArray(d.AppCategories) && !d.AppCategories.includes('games'))) mapa.set(exe, d.DisplayName.trim().slice(0, 40));
      } catch (e) { /* arquivo pela metade: ignora */ }
    }
  } catch (e) { /* sem Epic */ }
  return mapa;
}
// Os jogos que a pessoa adicionou na mão, conferidos.
function limparMeus(lista) {
  return (Array.isArray(lista) ? lista : []).slice(0, 50).filter((x) => x && typeof x.exe === 'string' && EXE_OK.test(x.exe) && typeof x.nome === 'string' && x.nome.trim()).map((x) => ({ exe: x.exe.toLowerCase(), nome: x.nome.trim().slice(0, 40) }));
}
// O que a pessoa adicionou vale primeiro; depois Steam, Epic e os famosos.
function escolher({ programas, steam = [], epic = new Map(), meus = [] }) {
  const meu = meus.find((x) => programas.has(x.exe)); if (meu) return { nome: meu.nome };
  const id = programas.has('steam.exe') ? steam.find(steamVale) : 0; if (id) return { steam: id };
  for (const [exe, [nome, cena]] of Object.entries(CONHECIDOS)) if (programas.has(exe)) return { nome, cena };
  for (const [exe, nome] of epic) if (programas.has(exe)) return { nome };
  if (programas.has('javaw.exe') && programas.has('minecraftlauncher.exe')) return { nome: 'Minecraft', cena: 'floresta' };
  return null;
}

function criarDetector({ rodar, pastaEpic, agora = () => Date.now(), validadeMs = 12000 } = {}) {
  const raiz = process.env.SystemRoot || 'C:\\Windows'; const sys = (n) => path.join(raiz, 'System32', n);
  const chamar = rodar || ((prog, args) => new Promise((ok) => execFile(sys(prog), args, { timeout: 8000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (e, saida) => ok(e ? '' : String(saida)))));
  const epicEm = pastaEpic || path.join(process.env.ProgramData || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  let epic = { em: 0, mapa: new Map() }; let ultimo = { em: 0, meus: '', jogo: null }; let andando = null;
  async function olhar(meus) {
    const programas = lerTasklist(await chamar('tasklist.exe', ['/fo', 'csv', '/nh']));
    let steam = [];
    if (programas.has('steam.exe')) {
      const id = lerRunningAppID(await chamar('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'RunningAppID']));
      steam = steamVale(id) ? [id] : id ? lerSteamAbertos(await chamar('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam\\Apps', '/s', '/v', 'Running'])) : [];
    }
    if (agora() - epic.em > 10 * 60000) epic = { em: agora(), mapa: lerEpic(epicEm) };
    return escolher({ programas, steam, epic: epic.mapa, meus });
  }
  return async (lista) => {
    const meus = limparMeus(lista); const chave = JSON.stringify(meus);
    if (chave === ultimo.meus && agora() - ultimo.em < validadeMs) return ultimo.jogo;
    if (!andando) andando = olhar(meus).then((jogo) => { ultimo = { em: agora(), meus: chave, jogo }; return jogo; }).finally(() => { andando = null; });
    return andando;
  };
}
module.exports = { criarDetector, lerRunningAppID, lerSteamAbertos, lerTasklist, lerEpic, limparMeus, escolher, CONHECIDOS, EXE_OK };
