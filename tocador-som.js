'use strict';
// ============================================================
// 🎵 Tocador do som capturado (roda no AudioWorklet, a "linha de áudio" do Chromium).
// Recebe pedaços de PCM 16 bits estéreo 48 kHz (do módulo de captura, pelo MessagePort) e
// devolve um fluxo contínuo de áudio, que vira uma faixa da chamada.
// - Guarda uma folga (~120 ms) pra não picotar quando o PC engasga.
// - O módulo NÃO manda nada no silêncio: sem dados, toca silêncio e, quando volta o som,
//   junta a folga de novo antes de tocar.
// - Se a folga crescer demais (relógios andando um tiquinho diferente), pula pra frente
//   pra não acumular atraso.
// ============================================================

const TAXA = 48000;
const FOLGA_ALVO = Math.round(TAXA * 0.12);   // 120 ms
const FOLGA_MAXIMA = Math.round(TAXA * 0.4);  // acima de 400 ms: corta o atraso
const CAPACIDADE = TAXA * 2;                   // 2 s no total (nunca cresce além disso)

class AnelPcm {
    constructor(capacidade = CAPACIDADE, alvo = FOLGA_ALVO, maximo = FOLGA_MAXIMA) {
        this.cap = capacidade;
        this.alvo = alvo;
        this.maximo = maximo;
        this.esq = new Float32Array(capacidade);
        this.dir = new Float32Array(capacidade);
        this.ler = 0;      // posição de leitura
        this.qtd = 0;      // quadros guardados
        this.tocando = false;
        this.cortes = 0;   // vezes que cortou atraso (diagnóstico)
        this.faltas = 0;   // vezes que faltou som no meio (diagnóstico)
    }
    // bytes: Uint8Array com PCM 16 bits little-endian, estéreo intercalado (4 bytes por quadro).
    empurrar(bytes) {
        if (!bytes || !bytes.byteLength) return;
        const quadros = Math.floor(bytes.byteLength / 4);
        if (!quadros) return;
        const dv = new DataView(bytes.buffer, bytes.byteOffset, quadros * 4);
        let inicio = 0;
        if (quadros >= this.cap) { inicio = quadros - this.cap + 1; } // pedaço absurdo: fica só com o fim
        for (let q = inicio; q < quadros; q++) {
            if (this.qtd === this.cap) { this.ler = (this.ler + 1) % this.cap; this.qtd--; } // cheio: descarta o mais velho
            const pos = (this.ler + this.qtd) % this.cap;
            this.esq[pos] = dv.getInt16(q * 4, true) / 32768;
            this.dir[pos] = dv.getInt16(q * 4 + 2, true) / 32768;
            this.qtd++;
        }
        if (this.qtd > this.maximo) { // atraso acumulado: pula pra perto do "agora"
            const pular = this.qtd - this.alvo;
            this.ler = (this.ler + pular) % this.cap;
            this.qtd -= pular;
            this.cortes++;
        }
    }
    // Preenche saidaEsq/saidaDir (Float32Array do mesmo tamanho). Devolve quantos quadros eram som de verdade.
    tirar(saidaEsq, saidaDir) {
        const n = saidaEsq.length;
        if (!this.tocando) {
            if (this.qtd < this.alvo) { saidaEsq.fill(0); saidaDir.fill(0); return 0; }
            this.tocando = true;
        }
        const usar = Math.min(n, this.qtd);
        for (let i = 0; i < usar; i++) {
            saidaEsq[i] = this.esq[this.ler];
            saidaDir[i] = this.dir[this.ler];
            this.ler = (this.ler + 1) % this.cap;
        }
        this.qtd -= usar;
        if (usar < n) {
            saidaEsq.fill(0, usar); saidaDir.fill(0, usar);
            this.tocando = false; // acabou a folga (ou o som parou): junta de novo antes de voltar
            if (usar > 0) this.faltas++;
        }
        return usar;
    }
}

if (typeof registerProcessor === 'function') {
    class TocadorSom extends AudioWorkletProcessor {
        constructor() {
            super();
            this.anel = new AnelPcm();
            this.fonte = null;
            this.port.onmessage = (e) => {
                const d = e.data || {};
                if (d.tipo === 'porta' && e.ports && e.ports[0]) {
                    if (this.fonte) { try { this.fonte.close(); } catch (x) { /* já fechou */ } }
                    this.fonte = e.ports[0];
                    this.fonte.onmessage = (m) => {
                        const v = m.data;
                        if (v instanceof Uint8Array) this.anel.empurrar(v);
                        else if (v instanceof ArrayBuffer) this.anel.empurrar(new Uint8Array(v));
                    };
                } else if (d.tipo === 'parar') {
                    if (this.fonte) { try { this.fonte.close(); } catch (x) { /* já fechou */ } }
                    this.fonte = null;
                    this.parado = true;
                }
            };
        }
        process(_entradas, saidas) {
            const saida = saidas[0];
            if (!saida || !saida[0]) return !this.parado;
            const esq = saida[0], dir = saida[1] || saida[0];
            this.anel.tirar(esq, dir);
            return !this.parado;
        }
    }
    registerProcessor('tocador-som', TocadorSom);
}

if (typeof module !== 'undefined' && module.exports) module.exports = { AnelPcm, TAXA, FOLGA_ALVO, FOLGA_MAXIMA, CAPACIDADE };
