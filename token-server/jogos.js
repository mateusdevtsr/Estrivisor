'use strict';
// ============================================================
// "Jogando agora". Fica só na memória: nada é gravado, e some um minuto depois de o app parar de avisar.
//
// Da Steam o app manda só o número do jogo; o nome e a arte quem busca é o servidor, na loja. Assim ninguém escreve o que
// quiser com cara de jogo oficial. Programa que não é jogo e jogo só para adultos não aparecem.
// ============================================================
const ARTE_OK = /^https:\/\/[a-z0-9.-]+\.steamstatic\.com\/[\w./-]{1,200}\.(?:jpg|png|webp)(?:\?t=\d{1,12})?$/;
const CENAS = new Set(['neon', 'gelo', 'deserto', 'floresta', 'espaco']);
const TIPOS = new Set(['game', 'demo', 'mod']);
const GUARDAR_MS = 7 * 24 * 60 * 60 * 1000;
const FALHA_MS = 10 * 60 * 1000;
const MAX_JOGOS = 1000;
const MAX_POR_MINUTO = 20; // consultas à loja, somando todo mundo

function criarJogos({ buscar = (...a) => fetch(...a), agora = () => Date.now(), limparTexto, ttlMs = 60000, log = console } = {}) {
  const pessoas = new Map(); // usuario -> { chave, steam?, nome?, cena?, desde, ultimo }
  const loja = new Map();    // número -> { ate, dados: { nome, artes } | null, buscando }
  let minuto = { inicio: 0, n: 0 };

  function lerLoja(id, j) {
    const d = j && j[id] && j[id].success === true ? j[id].data : null; if (!d || !TIPOS.has(d.type)) return null;
    const nome = limparTexto(d.name, 60); const avisos = (d.content_descriptors && d.content_descriptors.ids) || [];
    if (!nome || (Array.isArray(avisos) && avisos.includes(3))) return null; // 3 = conteúdo sexual só para adultos
    // A arte larga sem o título primeiro; a capa da loja fica de reserva (jogo novo nem sempre tem a primeira nesse endereço).
    return { nome, artes: [`https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_hero.jpg`, String(d.header_image || '')].filter((u) => ARTE_OK.test(u)) };
  }
  async function procurar(id) {
    const c = loja.get(id); if (c && (c.buscando || c.ate > agora())) return;
    if (agora() - minuto.inicio > 60000) minuto = { inicio: agora(), n: 0 };
    if (++minuto.n > MAX_POR_MINUTO) return;
    const x = { ate: 0, dados: c ? c.dados : null, buscando: true }; loja.set(id, x);
    try {
      const r = await buscar(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=basic,content_descriptors&l=english`, { headers: { Accept: 'application/json' }, redirect: 'error', signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error('a loja respondeu ' + r.status);
      x.dados = lerLoja(id, await r.json()); x.ate = agora() + GUARDAR_MS;
    } catch (e) { x.ate = agora() + FALHA_MS; log.error('[jogos] não consegui ver o jogo', id, 'na Steam:', e.message); }
    x.buscando = false;
    while (loja.size > MAX_JOGOS) loja.delete(loja.keys().next().value);
  }

  // undefined = o aparelho não sabe (celular, app antigo): não mexe. null = parou de jogar.
  function avisar(usuario, j) {
    if (j === undefined) return;
    const steam = j && Number.isInteger(j.steam) && j.steam > 0 && j.steam < 100000000 ? j.steam : 0;
    const nome = !steam && j ? limparTexto(j.nome, 40) : '';
    if (!steam && !nome) { pessoas.delete(usuario); return; }
    const t = agora(); const chave = steam ? 's' + steam : 'n' + nome; const antes = pessoas.get(usuario);
    pessoas.set(usuario, { chave, steam, nome, cena: j && CENAS.has(j.cena) ? j.cena : '', desde: antes && antes.chave === chave && t - antes.ultimo < ttlMs * 3 ? antes.desde : t, ultimo: t });
    if (steam) procurar(steam);
  }
  function de(usuario) {
    const p = pessoas.get(usuario); if (!p) return undefined;
    if (agora() - p.ultimo > ttlMs) { if (agora() - p.ultimo > ttlMs * 3) pessoas.delete(usuario); return undefined; }
    if (!p.steam) return { nome: p.nome, cena: p.cena || undefined, desde: p.desde };
    const l = loja.get(p.steam); return l && l.dados ? { nome: l.dados.nome, artes: l.dados.artes, desde: p.desde } : undefined;
  }
  return { avisar, de, tirar: (u) => pessoas.delete(u) };
}
module.exports = { criarJogos };
