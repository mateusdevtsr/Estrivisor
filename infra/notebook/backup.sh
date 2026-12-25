#!/bin/bash
# Backup semanal dos dados do Estrivisor: cópia local (4 últimas) + cópia na VPS (8 últimas).
# As IMAGENS do chat vão à parte, só para a VPS e numa cópia só (elas não mudam e podem passar de vários GB:
# dentro do pacote, cada semana guardava todas de novo e enchia os discos).
# Rodado todo domingo às 4h pelo /etc/cron.d/estrivisor-backup (como root).
# Também escreve backups/status.txt (data, local=ok|erro, vps=ok|erro, imagens=ok|erro), que o painel mostra.
set -e
cd "${PASTA:-/home/mateus/estrivisor}"
mkdir -p backups
ARQ="backups/dados-$(date +%F).tar.gz"
DONO="${DONO:-mateus}"

# Situação do último backup, pro painel (escreve num arquivo temporário e troca, pra nunca ficar pela metade).
# Se não conseguir escrever o status, o backup segue mesmo assim (o status é só informativo).
INICIO="$(date '+%F %T')"
status() {
  {
    printf 'data=%s\nlocal=%s\nvps=%s\nimagens=%s\n' "$INICIO" "$1" "$2" "$3" > backups/status.tmp &&
      mv backups/status.tmp backups/status.txt &&
      chown "$DONO:$DONO" backups/status.txt
  } 2>/dev/null || true
}
# Qualquer parada no meio deixa "erro" no painel (antes ele continuava mostrando o ok da semana passada).
status erro erro erro

# O servidor grava enquanto o tar lê: "o arquivo mudou" (código 1) é só um aviso, o pacote sai bom. Código 2 é erro de verdade.
# O pacote só ganha o nome final depois de conferido.
CODIGO=0
tar czf "$ARQ.parcial" --exclude='dados/imagens' --exclude='*.tmp' dados || CODIGO=$?
if [ "$CODIGO" -gt 1 ] || ! gzip -t "$ARQ.parcial"; then
  rm -f "$ARQ.parcial"
  echo "$(date '+%F %T') ERRO: não consegui criar a cópia local" >&2
  exit 1
fi
mv "$ARQ.parcial" "$ARQ"
chown -R "$DONO:$DONO" backups
ls -1t backups/dados-*.tar.gz | tail -n +5 | xargs -r rm --
echo "$(date '+%F %T') cópia local ok: $ARQ"
status ok pendente pendente

# Cópia para fora do notebook. Se falhar, a cópia local continua valendo e o erro vai pro log.
DESTINO="${DESTINO_VPS:-estbackup@livekit.estrivisor.com.br}"
CHAVE="${CHAVE:-/home/mateus/.ssh/backup_vps}"
OPCOES="-i $CHAVE -o BatchMode=yes -o ConnectTimeout=20 -o UserKnownHostsFile=${CONHECIDOS:-/home/mateus/.ssh/known_hosts}"
# Como root (cron), usa a conta mateus, dona da chave. Como mateus, roda direto.
if [ "$(id -u)" = "0" ] && [ "$DONO" != "root" ]; then COMO="runuser -u $DONO --"; else COMO=""; fi

enviar() {
  $COMO scp -q $OPCOES "$ARQ" "$DESTINO:backups/" \
    && $COMO ssh $OPCOES "$DESTINO" 'ls -1t backups/dados-*.tar.gz | tail -n +9 | xargs -r rm --'
}
# Imagens: o pacote substitui o anterior só depois de chegar inteiro. Sem imagens, não há o que mandar.
enviar_imagens() {
  [ -d dados/imagens ] || return 0
  local r=0
  $COMO bash -c "set -o pipefail; { tar cf - -C dados imagens || [ \$? -eq 1 ]; } | ssh $OPCOES '$DESTINO' 'cat > backups/imagens.parcial && tar tf backups/imagens.parcial > /dev/null && mv backups/imagens.parcial backups/imagens.tar'" || r=1
  return $r
}
# A rede oscila de vez em quando: tenta até 3 vezes antes de desistir.
tentar() {
  for tentativa in 1 2 3; do
    if "$1"; then return 0; fi
    echo "$(date '+%F %T') $1: tentativa $tentativa de 3 falhou" >&2
    [ "$tentativa" -lt 3 ] && sleep "${ESPERA:-30}"
  done
  return 1
}
VPS=erro; IMAGENS=erro
if tentar enviar; then VPS=ok; echo "$(date '+%F %T') cópia na VPS ok"; fi
if tentar enviar_imagens; then IMAGENS=ok; echo "$(date '+%F %T') imagens na VPS ok"; fi
status ok "$VPS" "$IMAGENS"
if [ "$VPS" != ok ] || [ "$IMAGENS" != ok ]; then
  echo "$(date '+%F %T') ERRO: nem tudo foi copiado para a VPS (dados: $VPS, imagens: $IMAGENS)" >&2
  exit 1
fi
