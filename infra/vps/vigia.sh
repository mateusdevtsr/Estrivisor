#!/bin/bash
# Vigia do Estrivisor: roda na VPS e confere, uma vez por minuto, se o servidor do notebook responde de fora.
# Três minutos sem resposta: avisa no Discord. Quando volta, avisa de novo e diz quanto tempo ficou fora.
# É o único jeito de saber que o notebook caiu: caído, ele não consegue avisar ninguém.
#
#   estrivisor-vigia instalar https://api.SEU-DOMINIO   liga a vigia (pergunta o webhook, sem mostrar na tela)
#   estrivisor-vigia                                    confere agora e mostra o resultado
#   estrivisor-vigia teste                              manda uma mensagem de teste no Discord
#   estrivisor-vigia remover                            desliga
#
# O webhook fica só em /etc/estrivisor-vigia.conf, que apenas a conta da vigia consegue ler.
set -u
export LC_ALL=C
PATH="$PATH:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" # o cron começa com um PATH curto
CONF="${CONF:-/etc/estrivisor-vigia.conf}"
ESTADO="${ESTADO:-/var/lib/estrivisor-vigia}"
CRON="${CRON:-/etc/cron.d/estrivisor-vigia}"
EU="${EU:-/usr/local/bin/estrivisor-vigia}"
CONTA="${CONTA:-estvigia}"
FALHAS_PARA_AVISAR=3
API=""; WEBHOOK=""; DISCORD_ID=""
webhook_ok() { [[ "$1" =~ ^https://(discord\.com|discordapp\.com|canary\.discord\.com|ptb\.discord\.com)/api/webhooks/[0-9]{5,25}/[A-Za-z0-9_-]{20,200}$ ]]; }
api_ok() { [[ "$1" =~ ^https://[A-Za-z0-9.-]+$ ]]; }
# O servidor responde? 0 = sim, 1 = não, 2 = alguém no caminho barrou a pergunta (não dá para saber).
conferir() {
  CODIGO="$(curl -s -m 10 -o /dev/null -w '%{http_code}' "$API/saude" 2>/dev/null)"
  case "$CODIGO" in 200) return 0 ;; [34]??) return 2 ;; *) return 1 ;; esac
}
# A própria VPS tem internet? Três endereços que não caem juntos.
tem_internet() { local x; for x in https://www.cloudflare.com/cdn-cgi/trace https://discord.com https://www.google.com/generate_204; do curl -s -m 8 -o /dev/null "$x" 2>/dev/null && return 0; done; return 1; }

case "${1:-}" in ""|instalar|teste|remover) ;; *) echo "Uso: estrivisor-vigia [instalar https://api.SEU-DOMINIO|teste|remover]"; exit 1 ;; esac
if [ "${1:-}" = instalar ]; then
  [ "$(id -u)" = 0 ] || { echo "Rode como root."; exit 1; }
  command -v curl >/dev/null || { echo "Falta o curl. Rode: apt install -y curl"; exit 1; }
  command -v cron >/dev/null || { echo "Falta o cron. Rode: apt install -y cron"; exit 1; }
  API="${2:-}"; API="${API%/}"
  api_ok "$API" || { echo "Diga o endereço do servidor: estrivisor-vigia instalar https://api.SEU-DOMINIO"; exit 1; }
  conferir; case $? in
    1) echo "O servidor não respondeu em $API (código $CODIGO). Nada foi ligado."; exit 1 ;;
    2) echo "A pergunta foi barrada no caminho (código $CODIGO). Nada foi ligado: assim a vigia não consegue saber se ele caiu."; exit 1 ;;
  esac
  echo "Servidor: respondendo."
  printf 'Cole o endereço do webhook e aperte Enter (não aparece na tela): '; read -rs WEBHOOK; echo; WEBHOOK="${WEBHOOK//[$'\r\n\t ']/}"
  webhook_ok "$WEBHOOK" || { echo "Isso não parece o endereço de um webhook do Discord. Nada foi mudado."; exit 1; }
  printf 'Seu ID do Discord, para o aviso marcar você (só números; Enter pula): '; read -r DISCORD_ID; DISCORD_ID="${DISCORD_ID//[$'\r\n\t ']/}"
  [[ -z "$DISCORD_ID" || "$DISCORD_ID" =~ ^[0-9]{5,25}$ ]] || { echo "O ID tem só números. Continuei sem ele."; DISCORD_ID=""; }
  mkdir -p "$ESTADO" || exit 1
  id "$CONTA" >/dev/null 2>&1 || useradd --system --user-group --home-dir "$ESTADO" --no-create-home --shell /usr/sbin/nologin "$CONTA" || exit 1
  chown "$CONTA:" "$ESTADO" && chmod 755 "$ESTADO" || exit 1
  rm -f "$CONF"; ( umask 077; printf 'API=%s\nWEBHOOK=%s\nDISCORD_ID=%s\n' "$API" "$WEBHOOK" "$DISCORD_ID" > "$CONF" ) && chown "$CONTA:" "$CONF" && chmod 600 "$CONF" || exit 1
  printf '# Confere se o servidor do Estrivisor responde.\n* * * * * %s %s >/dev/null 2>&1\n' "$CONTA" "$EU" > "$CRON" && chmod 644 "$CRON" || exit 1
  echo "Vigia ligada: confere a cada minuto."
  runuser -u "$CONTA" -- "$EU" >/dev/null; exec runuser -u "$CONTA" -- "$EU" teste
fi
if [ "${1:-}" = remover ]; then [ "$(id -u)" = 0 ] || { echo "Rode como root."; exit 1; }; rm -f "$CRON" "$CONF"; echo "Vigia desligada."; exit 0; fi

# Rodando como root (na mão), troca para a conta da vigia: os arquivos dela continuam sendo dela.
if [ "$(id -u)" = 0 ] && [ -z "${SEM_TROCAR:-}" ] && id "$CONTA" >/dev/null 2>&1; then exec runuser -u "$CONTA" -- "$EU" "$@"; fi
[ -r "$CONF" ] || { echo "A vigia ainda não foi ligada. Rode: estrivisor-vigia instalar https://api.SEU-DOMINIO"; exit 1; }
# Lê só as linhas conhecidas, sem executar o arquivo.
while IFS='=' read -r k v; do case "$k" in API) API="$v" ;; WEBHOOK) WEBHOOK="$v" ;; DISCORD_ID) DISCORD_ID="$v" ;; esac; done < "$CONF"
api_ok "$API" || { echo "O endereço do servidor em $CONF está errado. Rode de novo: estrivisor-vigia instalar https://api.SEU-DOMINIO"; exit 1; }
[[ "$DISCORD_ID" =~ ^[0-9]{5,25}$ ]] || DISCORD_ID=""

hora() { TZ=BRT3 date -d "@$1" +%H:%M; } # horário de Brasília
duracao() {
  local m=$(( ($1 + 30) / 60 )); [ "$m" -lt 1 ] && m=1
  if [ "$m" -lt 60 ]; then echo "$m min"; elif [ $((m % 60)) = 0 ]; then echo "$((m / 60)) h"; else echo "$((m / 60)) h $((m % 60)) min"; fi
}
# Título, texto, cor, "marcar" (opcional). O endereço vai pela entrada do curl, e não na linha de comando, onde outras
# contas da VPS poderiam ver.
avisar() {
  webhook_ok "$WEBHOOK" || return 1
  local marca='"allowed_mentions":{"parse":[]}'
  [ "${4:-}" = marcar ] && [ -n "$DISCORD_ID" ] && marca="\"content\":\"<@$DISCORD_ID>\",\"allowed_mentions\":{\"users\":[\"$DISCORD_ID\"]}"
  printf 'url = "%s"\n' "$WEBHOOK" | curl -fsS -m 15 --retry 2 -K - -o /dev/null -H 'Content-Type: application/json' \
    --data "{\"username\":\"Estrivisor\",$marca,\"embeds\":[{\"title\":\"$1\",\"description\":\"$2\",\"color\":$3,\"footer\":{\"text\":\"Aviso da VPS\"}}]}" 2>/dev/null
}
if [ "${1:-}" = teste ]; then
  if avisar "🟢 Teste da vigia" "A VPS está de olho no servidor do notebook. Se ele cair, o aviso chega aqui." 3129183 marcar; then echo "Teste: chegou no Discord."; exit 0; fi
  echo "Teste: não chegou. Confira o webhook e rode de novo: estrivisor-vigia instalar $API"; exit 1
fi

cd "$ESTADO" || exit 1
exec 9> .trava; flock -n 9 || { echo "Já tem uma conferência em andamento."; exit 0; }
AGORA="$(date +%s)"
ler() { local v; v="$(head -c 20 "$1" 2>/dev/null)"; if [[ "$v" =~ ^[0-9]+$ ]]; then echo "$v"; else echo "$2"; fi; }
FALHAS="$(ler falhas 0)"

conferir; RESPOSTA=$?
if [ "$RESPOSTA" = 0 ]; then
  if [ -e aberta ]; then
    INICIO="$(ler aberta "$AGORA")"; echo "$INICIO $AGORA" >> quedas.txt
    [ "$(wc -l < quedas.txt)" -gt 500 ] && tail -n 400 quedas.txt > quedas.tmp && mv quedas.tmp quedas.txt
    [ -e avisado ] && echo "$INICIO $AGORA" > voltou # só avisa que voltou se o aviso de que caiu tiver saído
    rm -f aberta avisado
  fi
  echo 0 > falhas; echo "Servidor: respondendo."
elif [ "$RESPOSTA" = 2 ]; then
  echo "A pergunta foi barrada no caminho (código $CODIGO). Nada anotado."
elif tem_internet; then
  FALHAS=$((FALHAS + 1)); echo "$FALHAS" > falhas; [ "$FALHAS" = 1 ] && echo "$AGORA" > primeira
  INICIO="$(ler primeira "$AGORA")"
  [ "$FALHAS" -ge 2 ] && [ ! -e aberta ] && echo "$INICIO" > aberta # uma falha solta costuma ser só um soluço da rede
  if [ "$FALHAS" -ge "$FALHAS_PARA_AVISAR" ] && [ ! -e avisado ]; then
    rm -f voltou
    avisar "🔴 O app está fora do ar" "O servidor do notebook não responde desde as $(hora "$INICIO"). Ninguém consegue entrar no Estrivisor.\n\n**O que fazer:** veja se o notebook está ligado e com internet." 16731469 marcar && echo "$AGORA" > avisado
  fi
  echo "Servidor: sem resposta ($FALHAS seguidas, código $CODIGO)."
else
  echo "A própria VPS está sem internet. Nada anotado."
fi
# Se o Discord não responder, tenta de novo no próximo minuto.
if [ -e voltou ]; then
  read -r A B < voltou
  if ! [[ "$A $B" =~ ^[0-9]+\ [0-9]+$ ]] || avisar "🟢 O app voltou" "Ficou fora por $(duracao $((B - A))), das $(hora "$A") às $(hora "$B")." 3129183; then rm -f voltou; fi
fi
touch batida
