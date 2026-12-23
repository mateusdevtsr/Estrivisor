// ============================================================
// Emojis do campo de mensagem: a lista por grupo, com palavras em português para a busca.
// Só dados e regras (dá para testar com "node --test"); quem desenha a janelinha é o estrivisor-app.js.
// ============================================================
(function (raiz) {
  // "emoji palavras" separados por vírgula
  const L = (t) => t.split(',').map((x) => { const p = x.trim().split(' '); return { e: p[0], n: p.slice(1).join(' ') }; });
  const GRUPOS = [
    { id: 'rostos', titulo: 'Rostos', i: '😀', lista: L('😀 feliz sorriso,😁 feliz sorrindo,😂 rindo chorando kkk risada,🤣 rolando rindo kkk risada,😅 suor alívio nervoso,😊 fofo feliz,🙂 sorriso,🙃 ironia cabeça baixo,😉 piscada,😍 apaixonado amor,🥰 amor carinho,😘 beijo,😋 gostoso fome,😜 língua zoeira,🤪 doido maluco,😎 óculos estiloso,🤓 nerd,🧐 monóculo analisando,🤩 estrela uau,🥳 festa parabéns,😏 malandro safado,😒 sem paciência,🙄 revirando olhos tédio,😬 constrangido eita,🤥 mentira nariz,😌 aliviado paz,😔 triste,😪 sono,🤤 babando,😴 dormindo sono,😷 máscara doente,🤒 febre doente,🤢 nojo enjoo,🤮 vômito nojo,🤧 espirro gripe,🥵 calor quente,🥶 frio gelado,😵 tonto,🤯 cabeça explodindo chocado,🤠 cowboy,😕 confuso,😟 preocupado,🙁 triste,😮 surpreso boca aberta,😲 chocado,😳 vergonha corado,🥺 pidão por favor,😨 medo,😰 ansioso suor,😥 triste suor,😢 choro lágrima triste,😭 chorando choro,😱 grito medo susto,😖 aflito,😩 cansado,😫 exausto cansado,🥱 bocejo sono tédio,😤 bufando bravo,😡 raiva bravo,😠 bravo,🤬 palavrão xingando raiva,😈 diabo malvado,👿 diabo bravo,💀 caveira morri,☠️ caveira ossos perigo,💩 cocô,🤡 palhaço,👻 fantasma,👽 alien et,🤖 robô,😺 gato feliz,🙈 macaco não vi vergonha,🙉 macaco não ouvi,🙊 macaco não falo,🤔 pensando hmm,🤨 sobrancelha desconfiado,😐 neutro sério,😑 sem expressão,😶 mudo sem boca,🫠 derretendo,🫡 continência sim senhor,🤫 silêncio segredo,🤭 rindo boca,🥲 sorriso lágrima,🫣 espiando,🥸 disfarce') },
    { id: 'gestos', titulo: 'Gestos', i: '👍', lista: L('👍 joinha sim boa ok,👎 não ruim,👌 ok perfeito,🤌 italiano que isso,✌️ paz dois,🤞 dedos cruzados sorte,🤟 amor,🤘 rock,🤙 hang loose beleza liga,👈 esquerda,👉 direita você,👆 cima,👇 baixo,☝️ um dedo,👋 tchau oi aceno,🖐️ mão cinco,✋ pare mão,🖖 vulcano,👏 palmas parabéns,🙌 aleluia mãos,🫶 coração mãos amor,🤝 acordo aperto mão,🙏 obrigado por favor reza,💪 força braço,🦾 braço mecânico,✍️ escrevendo,🤳 selfie,💅 unha,👀 olhos vendo,🧠 cérebro,🗣️ falando,🤦 facepalm vergonha,🤷 sei lá dúvida,🙋 eu mão levantada,🙅 não proibido,🙆 ok,💃 dança,🕺 dança,🏃 correndo,🧍 parado') },
    { id: 'jogos', titulo: 'Jogos e festa', i: '🎮', lista: L('🎮 jogo controle game,🕹️ joystick arcade,🎯 alvo mira,🎲 dado sorte,🃏 coringa carta,♟️ xadrez,🧩 quebra-cabeça,🏆 troféu campeão,🥇 ouro primeiro medalha,🥈 prata segundo medalha,🥉 bronze terceiro medalha,🏅 medalha,⚔️ espadas luta,🛡️ escudo defesa,🔫 pistola água,💣 bomba,🧨 dinamite,🏹 arco flecha,🗡️ faca adaga,🪖 capacete,🚗 carro,🏎️ corrida fórmula,🏍️ moto,🚀 foguete,✈️ avião,⚽ futebol bola gol,🏀 basquete,🏐 vôlei,🥊 boxe luta,🎳 boliche,🎱 sinuca,🎤 microfone karaokê,🎧 fone música,🎵 nota música,🎶 música,🎸 guitarra,🥁 bateria,🎬 cinema claquete,🍿 pipoca cinema,📺 tv televisão,🎉 festa comemoração,🎊 festa confete,🎂 bolo aniversário,🎁 presente,🎄 natal árvore,🎅 papai noel natal,🎆 fogos ano novo,✨ brilho,🎃 halloween abóbora') },
    { id: 'coisas', titulo: 'Coisas', i: '💻', lista: L('💻 notebook pc,🖥️ pc computador monitor,⌨️ teclado,🖱️ mouse,📱 celular,🔋 bateria,🔌 tomada,💾 disquete salvar,📷 foto câmera,🔦 lanterna,💡 ideia lâmpada,🔥 fogo quente,💧 gota água,⚡ raio energia,🌈 arco-íris,☀️ sol,🌙 lua noite,⭐ estrela,☁️ nuvem,🌧️ chuva,❄️ neve frio,🌊 onda mar,💰 dinheiro saco,💸 dinheiro voando,💵 dinheiro nota,💎 diamante,🔑 chave,🔒 cadeado,🔨 martelo ban,🧰 ferramenta,🧲 ímã,🧪 teste ciência,💊 remédio,🧻 papel higiênico,🛏️ cama dormir,🚿 banho chuveiro,⏰ alarme despertador,⏳ ampulheta esperando,📅 calendário,📌 fixar alfinete,📎 clipe,✏️ lápis,📚 livros estudo,📦 caixa pacote,🏠 casa,🏢 trabalho prédio,🏖️ praia,🚬 cigarro,🪑 cadeira,🪦 lápide rip morreu') },
    { id: 'comida', titulo: 'Comida e bicho', i: '🍕', lista: L('🍕 pizza,🍔 hambúrguer lanche,🍟 batata frita,🌭 cachorro-quente,🌮 taco,🍗 frango coxa,🥩 carne churrasco,🍖 carne osso churrasco,🍣 sushi,🍜 miojo macarrão,🍝 macarrão,🍚 arroz,🍳 ovo,🥚 ovo,🍞 pão,🧀 queijo,🥓 bacon,🍩 rosquinha donut,🍪 biscoito bolacha,🍫 chocolate,🍦 sorvete,🍌 banana,🍎 maçã,🍉 melancia,🍇 uva,🥑 abacate,🍆 berinjela,🍑 pêssego,🌶️ pimenta,☕ café,🧉 chimarrão mate,🥤 refrigerante suco,🍺 cerveja,🍻 brinde cerveja,🥂 brinde champanhe,🍷 vinho,🥃 uísque,🐶 cachorro,🐱 gato,🐭 rato,🦊 raposa,🐻 urso,🐼 panda,🐸 sapo,🐵 macaco,🐔 galinha,🐧 pinguim,🐴 cavalo,🦄 unicórnio,🐝 abelha,🐢 tartaruga,🐍 cobra,🦖 dinossauro,🐙 polvo,🐟 peixe,🦈 tubarão,🐊 jacaré,🐐 cabra goat melhor,🐂 touro boi,🐷 porco,🦆 pato,🦜 papagaio,🕷️ aranha,🪳 barata') },
    { id: 'sinais', titulo: 'Corações e sinais', i: '❤️', lista: L('❤️ coração amor vermelho,🧡 coração laranja,💛 coração amarelo,💚 coração verde,💙 coração azul,💜 coração roxo,🖤 coração preto,🤍 coração branco,💔 coração partido,❤️‍🔥 coração fogo,💕 corações,💯 cem perfeito,✅ certo feito sim,☑️ certo,❌ errado não x,❓ dúvida pergunta,❗ atenção,‼️ atenção,⚠️ aviso cuidado,🚫 proibido,⛔ pare,🆗 ok,🆘 socorro ajuda,🔴 vermelho,🟠 laranja,🟡 amarelo,🟢 verde online,🔵 azul,🟣 roxo,⚫ preto,⚪ branco,💤 sono zzz,💢 raiva,💥 explosão,💨 vento rápido,💬 fala balão,👑 coroa rei,🎖️ medalha,🔔 sino aviso,🔇 mudo,🔊 som alto,➡️ direita,⬅️ esquerda,⬆️ cima,⬇️ baixo,🔄 atualizar de novo,♻️ reciclar,🏁 chegada fim,🇧🇷 brasil bandeira') },
  ];
  const TODOS = GRUPOS.flatMap((g) => g.lista);
  const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  // Busca por começo de palavra: "cora" acha todos os corações; todas as palavras digitadas precisam bater.
  function buscar(texto, max = 60) {
    const q = semAcento(texto).split(/\s+/).filter(Boolean);
    if (!q.length) return [];
    return TODOS.filter((x) => { const p = semAcento(x.n).split(/[\s-]+/); return q.every((t) => p.some((w) => w.startsWith(t))); }).slice(0, max);
  }
  const EXISTE = new Set(TODOS.map((x) => x.e));
  // Usados por último, o mais recente primeiro. Só entra o que existe na lista (o arquivo pode ter sido mexido).
  function recentes(guardado, novo = null, max = 16) {
    const l = (Array.isArray(guardado) ? guardado : []).filter((e) => EXISTE.has(e));
    return [...new Set([...(novo && EXISTE.has(novo) ? [novo] : []), ...l])].slice(0, max);
  }
  // Mensagem só com emojis (até 3) aparece grande.
  function soEmojis(texto) {
    const t = String(texto || '').trim();
    if (!t || t.length > 40 || !/^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u200d|\ufe0f|\s)+$/u.test(t)) return false;
    const n = [...new Intl.Segmenter('pt-BR', { granularity: 'grapheme' }).segment(t)].filter((s) => s.segment.trim()).length;
    return n >= 1 && n <= 3;
  }
  const Emojis = { GRUPOS, TODOS, buscar, recentes, soEmojis };
  if (typeof module !== 'undefined' && module.exports) module.exports = Emojis;
  else raiz.Emojis = Emojis;
})(typeof window !== 'undefined' ? window : globalThis);
