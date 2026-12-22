#!/bin/bash
# Prepara uma VPS nova (Ubuntu) para o LiveKit do Estrivisor.
# Rode como root, UMA vez, na VPS nova:
#   bash preparar-vps-nova.sh "ssh-ed25519 AAAA... mateus@estrivisor"
# O argumento (opcional) é a CHAVE PÚBLICA do backup do notebook (o conteúdo de ~/.ssh/backup_vps.pub).
# Ela é pública: pode ser colada aqui. Nunca use este script com chave privada ou com o livekit.env.
set -e

if [ "$(id -u)" != "0" ]; then
  echo "Rode como root (entre na VPS com ssh root@IP)." >&2
  exit 1
fi

echo "==> 1/5 Atualizando o sistema"
apt update && apt upgrade -y

echo "==> 2/5 Instalando Docker"
apt install -y docker.io docker-compose-v2
systemctl enable --now docker

echo "==> 3/5 Abrindo o firewall (SSH primeiro, para não se trancar para fora)"
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 7881/tcp
ufw allow 7882/udp
ufw --force enable

echo "==> 4/5 Criando a pasta do LiveKit"
mkdir -p /root/livekit

echo "==> 5/5 Usuário do backup (estbackup)"
if ! id estbackup >/dev/null 2>&1; then
  adduser --disabled-password --gecos "" estbackup
fi
mkdir -p /home/estbackup/.ssh /home/estbackup/backups
CHAVE="$1"
if [ -n "$CHAVE" ]; then
  case "$CHAVE" in
    ssh-ed25519\ *|ssh-rsa\ *|ecdsa-sha2-*)
      grep -qxF "$CHAVE" /home/estbackup/.ssh/authorized_keys 2>/dev/null || echo "$CHAVE" >> /home/estbackup/.ssh/authorized_keys
      echo "Chave pública do backup cadastrada."
      ;;
    *)
      echo "A chave pública não parece válida (deve começar com ssh-ed25519 ou ssh-rsa). Pulei este passo." >&2
      ;;
  esac
else
  echo "Nenhuma chave pública informada: cadastre depois em /home/estbackup/.ssh/authorized_keys."
fi
chown -R estbackup:estbackup /home/estbackup/.ssh /home/estbackup/backups
chmod 700 /home/estbackup/.ssh
[ -f /home/estbackup/.ssh/authorized_keys ] && chmod 600 /home/estbackup/.ssh/authorized_keys

echo
echo "Pronto. Próximos passos (no seu PC):"
echo "  1) Mande a pasta do backup:  scp -r C:\\Users\\mateu\\Documents\\backup-estrivisor\\livekit-vps\\* root@IP_NOVO:~/livekit/"
echo "  2) Na VPS: cd ~/livekit && chmod 600 livekit.env && docker compose up -d"
echo "  3) No Cloudflare, aponte o registro A 'livekit' para o IP desta VPS (nuvem cinza)."
echo "  4) Teste https://livekit.estrivisor.com.br e uma call."
