'use strict';
// ============================================================
// "Jogando agora": confere o que vem do servidor e escolhe a imagem de fundo. Sem tocar na tela, para dar para testar com
// "node --test". Quem descobre o jogo é app/principal/jogos.js; quem desenha é estrivisor-app.js.
// ============================================================
(function (raiz) {
  const PERIGOSOS = /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
  const texto = (v, max) => (typeof v === 'string' ? v.replace(PERIGOSOS, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
  // Só imagem da própria Steam. O endereço vai para dentro de um url("...") do CSS: aspas e parênteses não passam.
  const ARTE_OK = /^https:\/\/[a-z0-9.-]+\.steamstatic\.com\/[\w./-]{1,200}\.(?:jpg|png|webp)(?:\?t=\d{1,12})?$/;
  const vista = (gradiente, corpo) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 160" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="c" x1="0" y1="0" x2="0" y2="1">${gradiente.map((c, i) => `<stop offset="${i / (gradiente.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient></defs><rect width="480" height="160" fill="url(#c)"/>${corpo}</svg>`;
  const predios = (cor, base, passo) => { let s = ''; for (let x = -8, k = 3; x < 480; k = (k * 7 + 5) % 31) { const l = 16 + (k % 5) * 6, h = base + (k % 7) * passo; s += `<rect x="${x}" y="${160 - h}" width="${l}" height="${h}" fill="${cor}"/><path d="M${x + 5} ${170 - h}h5M${x + 9} ${182 - h}h4" stroke="${['#ffe14d', '#ff3d9a', '#3df0ff'][k % 3]}" stroke-width="2"/>`; x += l + 1; } return s; };
  // Fundos para jogos sem arte da Steam.
  const CENAS = {
    neon: vista(['#1a0a3c', '#a1206e', '#ffb03a'], '<circle cx="345" cy="66" r="36" fill="#ffd95a"/>' + predios('#3a1457', 50, 8) + predios('#120828', 22, 6)),
    gelo: vista(['#0b1e3d', '#6fb7d9'], '<path d="M130 40Q240 0 470 36Q300 26 130 60z" fill="#4df0b0" opacity=".5"/><path d="M80 160L230 40L300 100L360 30L500 160z" fill="#35648c"/><path d="M230 40L200 72L226 66L240 80L262 70zM360 30L330 66L356 58L372 74L396 64z" fill="#eef8ff"/><path d="M0 160Q120 100 260 135T480 118V160z" fill="#d9eefa"/>'),
    deserto: vista(['#3b1b16', '#ef8a34'], '<circle cx="390" cy="58" r="26" fill="#ffe2a0"/><path d="M0 120Q130 70 270 112T480 96V160H0z" fill="#a34d1f"/><path d="M0 142Q160 104 320 138T480 128V160H0z" fill="#51230f"/>'),
    floresta: vista(['#0d2b2a', '#3f8f6a', '#d9e58a'], '<circle cx="360" cy="70" r="24" fill="#fff3b0"/><path d="M0 120Q140 80 260 108T480 92V160H0z" fill="#1f5a44"/>' + [20, 70, 130, 210, 270, 330, 400, 450].map((x, i) => `<path d="M${x} ${78 + (i % 3) * 12}l-20 ${82}h40z" fill="${i % 2 ? '#0f3a2e' : '#16493a'}"/>`).join('')),
    espaco: vista(['#05060f', '#241a4a', '#5a2f6e'], [[30, 20], [90, 60], [150, 30], [200, 96], [250, 24], [300, 70], [440, 30], [420, 110], [120, 120]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${1 + (i % 3) * 0.6}" fill="#fff"/>`).join('') + '<circle cx="365" cy="82" r="40" fill="#d98a5b"/><ellipse cx="365" cy="82" rx="70" ry="11" fill="none" stroke="#f1d3a8" stroke-width="4"/>'),
  };
  const comoImagem = (svg) => 'data:image/svg+xml,' + encodeURIComponent(svg).replace(/'/g, '%27').replace(/\(/g, '%28').replace(/\)/g, '%29');
  function validar(j) {
    if (!j || typeof j !== 'object') return null;
    const nome = texto(j.nome, 60); const desde = Number(j.desde); if (!nome) return null;
    return { nome, desde: Number.isFinite(desde) && desde > 0 ? desde : 0, artes: (Array.isArray(j.artes) ? j.artes : []).filter((u) => typeof u === 'string' && ARTE_OK.test(u)).slice(0, 3), cena: Object.hasOwn(CENAS, j.cena) ? j.cena : '' };
  }
  // As imagens a tentar, da melhor para a reserva. Vazio = fundo escuro simples.
  const imagens = (j) => [...j.artes, ...(j.cena ? [comoImagem(CENAS[j.cena])] : [])];
  function haQuanto(desde, agora = Date.now()) {
    if (!desde) return ''; const min = Math.floor((agora - desde) / 60000); if (min < 1) return 'começou agora'; if (min < 60) return `há ${min} min`;
    const h = Math.floor(min / 60); return `há ${h} h${min % 60 ? ` ${min % 60} min` : ''}`;
  }
  const Jogos = { validar, imagens, haQuanto, CENAS, ARTE_OK };
  if (typeof module !== 'undefined' && module.exports) module.exports = Jogos; else raiz.Jogos = Jogos;
}(typeof window !== 'undefined' ? window : globalThis));
