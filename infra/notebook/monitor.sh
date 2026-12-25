#!/bin/bash
# Monitor das máquinas: mede o notebook e a VPS e escreve dois arquivos de texto que o painel lê
# (backups/monitor/notebook.txt e vps.txt). Só mede: não muda nenhuma configuração.
#
#   sudo bash monitor.sh instalar   liga a medição a cada 2 minutos (em /etc/cron.d/estrivisor-monitor)
#   ./monitor.sh                    mede agora e mostra se deu certo
#   ./monitor.sh avisos             liga os avisos no Discord (pergunta o webhook, sem mostrar na tela)
#   sudo ./monitor.sh remover       desliga a medição
#
# A VPS é medida com a mesma conta e a mesma chave SSH do backup (estbackup), que não tem poder de administrador.
# Nada precisa ser instalado lá: este arquivo vai pela conexão e roda uma vez, só com a parte "coleta".
PATH="$PATH:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" # o cron começa com um PATH curto

# ---------- o que é medido (roda igual no notebook e na VPS) ----------
coleta() {
  export LC_ALL=C; set -o pipefail
  echo "quando=$(date +%s)"
  echo "ligado=$(cut -d' ' -f1 /proc/uptime)"
  echo "cpu=$(awk '/^cpu /{print $2,$3,$4,$5,$6,$7,$8,$9; exit}' /proc/stat)"
  echo "nucleos=$(grep -c '^processor' /proc/cpuinfo)"
  echo "mem=$(awk '/^MemTotal:/{t=$2} /^MemAvailable:/{a=$2} END{print t, a}' /proc/meminfo)"
  echo "disco=$(df -kP "${1:-/}" | awk 'NR==2{print $2, $4}')"
  echo "kernel=$(uname -r)"
  if [ -e /var/run/reboot-required ]; then echo "reinicio=1"; else echo "reinicio=0"; fi
  # Tráfego da placa que sai para a internet.
  local placa; placa="$(ip route show default 2>/dev/null | awk '{for (i = 1; i < NF; i++) if ($i == "dev") { print $(i + 1); exit }}')"
  if [ -n "$placa" ] && [ -r "/sys/class/net/$placa/statistics/rx_bytes" ]; then
    echo "rede=$(cat "/sys/class/net/$placa/statistics/rx_bytes") $(cat "/sys/class/net/$placa/statistics/tx_bytes")"
  fi
  # Atualizações do Ubuntu esperando (total e de segurança). A conta é mais pesada: refaz uma vez por hora, sem pressa.
  local guardado="$HOME/.estrivisor-atualizacoes"
  if [ -z "$(find "$guardado" -mmin -60 2>/dev/null)" ] && command -v apt-get >/dev/null; then
    nice -n 19 apt-get -s upgrade 2>/dev/null | awk '/^Inst /{t++; if ($0 ~ /-security/) s++} END{print t+0, s+0}' > "$guardado.novo" 2>/dev/null && mv "$guardado.novo" "$guardado" 2>/dev/null
  fi
  [ -s "$guardado" ] && echo "atualizacoes=$(head -c 40 "$guardado")"
  # Bateria (só notebook): carga e se está na tomada. Na bateria = descarregando e nenhum carregador ligado.
  local b x carregador=0
  for x in /sys/class/power_supply/*; do [ "$(cat "$x/type" 2>/dev/null)" = Mains ] && [ "$(cat "$x/online" 2>/dev/null)" = 1 ] && carregador=1; done
  for b in /sys/class/power_supply/BAT*; do
    [ -r "$b/capacity" ] || continue
    if [ "$carregador" = 0 ] && [ "$(cat "$b/status" 2>/dev/null)" = Discharging ]; then x=0; else x=1; fi
    echo "bateria=$(cat "$b/capacity") $x"; break
  done
  # O que a vigia anotou (só existe na VPS).
  if [ -r /var/lib/estrivisor-vigia/batida ]; then
    echo "vigia=$(stat -c %Y /var/lib/estrivisor-vigia/batida)"
    tail -n 60 /var/lib/estrivisor-vigia/quedas.txt 2>/dev/null | sed 's/^/queda=/'
    [ -r /var/lib/estrivisor-vigia/aberta ] && echo "queda=$(head -c 11 /var/lib/estrivisor-vigia/aberta) -"
  fi
  return 0
}
if [ "${1:-}" = coleta ]; then coleta; exit 0; fi

# ---------- daqui para baixo, só no notebook ----------
PASTA="${PASTA:-$(cd "$(dirname "$(readlink -f "$0")")" && pwd)}"
CRON="${CRON:-/etc/cron.d/estrivisor-monitor}"
DONO="$(stat -c %U "$PASTA")"
SAIDA="backups/monitor"
cd "$PASTA" || exit 1

case "${1:-}" in
  instalar|remover)
    if [ "$(id -u)" != 0 ]; then echo "Rode com sudo: sudo bash monitor.sh $1"; exit 1; fi
    if [ "$1" = remover ]; then rm -f "$CRON"; echo "Monitor desligado."; exit 0; fi
    mkdir -p "$SAIDA" && chown "$DONO:" "$SAIDA" && chmod 755 "$PASTA/monitor.sh" || exit 1
    printf '# Mede o notebook e a VPS para o painel do Estrivisor.\n*/2 * * * * %s %s/monitor.sh >/dev/null 2>&1\n' "$DONO" "$PASTA" > "$CRON" && chmod 644 "$CRON" || exit 1
    echo "Monitor ligado: mede a cada 2 minutos." ;;
  avisos)
    [ -f server.env ] || { echo "Não achei o server.env em $PASTA."; exit 1; }
    [ -r server.env ] || { echo "Não consigo ler o server.env. Rode com sudo: sudo bash monitor.sh avisos"; exit 1; }
    printf 'Cole o endereço do webhook e aperte Enter (não aparece na tela): '; read -rs W; echo
    W="${W//[$'\r\n\t ']/}"
    if ! [[ "$W" =~ ^https://(discord\.com|discordapp\.com|canary\.discord\.com|ptb\.discord\.com)/api/webhooks/[0-9]{5,25}/[A-Za-z0-9_-]{20,200}$ ]]; then echo "Isso não parece o endereço de um webhook do Discord. Nada foi mudado."; exit 1; fi
    # Monta o arquivo novo ao lado, confere que as outras linhas ficaram iguais e só então troca.
    NOVO="$(umask 077; mktemp ./server.env.XXXXXX)" || exit 1
    trap 'rm -f "$NOVO"' EXIT
    outras() { grep -v '^AVISOS_DISCORD_WEBHOOK=' "$1" | awk 1; }
    outras server.env > "$NOVO" && [ -s "$NOVO" ] || { echo "Não consegui copiar o server.env. Nada foi mudado."; exit 1; }
    printf 'AVISOS_DISCORD_WEBHOOK=%s\n' "$W" >> "$NOVO"; unset W
    if ! cmp -s <(outras server.env) <(outras "$NOVO") || [ "$(grep -c '^AVISOS_DISCORD_WEBHOOK=' "$NOVO")" != 1 ]; then echo "Não consegui gravar. Nada foi mudado."; exit 1; fi
    chmod --reference=server.env "$NOVO" && { [ "$(id -u)" != 0 ] || chown --reference=server.env "$NOVO"; } && mv "$NOVO" server.env || { echo "Não consegui gravar. Nada foi mudado."; exit 1; }
    echo "Webhook guardado no server.env. Reiniciando o servidor do app..."
    if docker compose up -d token-server; then echo; echo "Pronto. No painel, abra Quedas e aperte Mandar um teste."; else echo "Não consegui reiniciar. Rode: sudo docker compose up -d token-server"; exit 1; fi
    exit 0 ;;
  "") ;;
  *) echo "Uso: ./monitor.sh [instalar|avisos|remover]"; exit 1 ;;
esac
# A medição é sempre feita pela conta dona da pasta: é ela que tem a chave do backup, e os arquivos ficam sendo dela.
if [ "$(id -u)" = 0 ] && [ "$DONO" != root ]; then exec runuser -u "$DONO" -- "$PASTA/monitor.sh"; fi
HOME="${CASA:-$(getent passwd "$(id -u)" | cut -d: -f6)}"; export HOME

if ! mkdir -p "$SAIDA" 2>/dev/null || [ ! -w "$SAIDA" ]; then echo "Não consigo escrever em $PASTA/$SAIDA. Rode: sudo bash monitor.sh instalar" >&2; exit 1; fi
# Se a medição anterior ainda não terminou (rede lenta), esta não começa.
exec 9> "$SAIDA/.trava"; flock -n 9 || { echo "Já tem uma medição em andamento."; exit 0; }

# Escreve num arquivo temporário e troca: o painel nunca lê um arquivo pela metade.
{ coleta .; docker ps -a --filter 'name=^estrivisor-' --format 'container={{.Names}}|{{.State}}|{{.Status}}' 2>/dev/null; } > "$SAIDA/notebook.tmp"
grep -q '^quando=' "$SAIDA/notebook.tmp" && mv "$SAIDA/notebook.tmp" "$SAIDA/notebook.txt" || { echo "Notebook: não deu para medir." >&2; exit 1; }
echo "Notebook: medido."

DESTINO="${DESTINO_VPS:-estbackup@livekit.estrivisor.com.br}"
CHAVE="${CHAVE:-$HOME/.ssh/backup_vps}"
set -o pipefail
if timeout 40 ssh -i "$CHAVE" -o BatchMode=yes -o ConnectTimeout=10 -o ServerAliveInterval=10 -o ServerAliveCountMax=2 "$DESTINO" 'bash -s coleta' < "$PASTA/monitor.sh" 2> "$SAIDA/vps.erro" | head -c 60000 > "$SAIDA/vps.tmp" && grep -q '^quando=' "$SAIDA/vps.tmp"; then
  mv "$SAIDA/vps.tmp" "$SAIDA/vps.txt"; rm -f "$SAIDA/vps.erro"
  echo "VPS: medida."
else
  rm -f "$SAIDA/vps.tmp"
  echo "VPS: não deu para medir. $(head -n 1 "$SAIDA/vps.erro" 2>/dev/null)" >&2
  exit 1
fi
