# LiveKit do Estrivisor na VPS (passo a passo)

Tudo aqui é só o LiveKit. O token-server continua no notebook.

## 1. DNS (Cloudflare)
Crie um registro **A**: nome `livekit` → IP da VPS, com a nuvem **cinza (DNS only)**.
Se ficar laranja (proxy), a mídia (UDP) não passa.

## 2. Na VPS (Ubuntu), por SSH
    sudo apt update && sudo apt install -y docker.io docker-compose-v2
    sudo ufw allow 22/tcp && sudo ufw allow 80/tcp && sudo ufw allow 443/tcp
    sudo ufw allow 7881/tcp && sudo ufw allow 7882/udp && sudo ufw enable
    mkdir -p ~/livekit && cd ~/livekit     # copie para cá: docker-compose.yml, livekit.yaml, Caddyfile

## 3. Chaves novas (nunca as antigas do GitHub)
    docker run --rm livekit/livekit-server generate-keys
    cp livekit.env.example livekit.env && chmod 600 livekit.env
    nano livekit.env      # cole a chave e o segredo gerados

## 4. Subir
    docker compose up -d
    docker compose logs -f livekit

## 5. No notebook (server.env)
    LIVEKIT_URL=wss://livekit.estrivisor.com.br
    LIVEKIT_API_KEY=<a mesma API key gerada>
    LIVEKIT_API_SECRET=<o mesmo secret gerado>
Depois: `docker compose up -d` (no notebook). Teste voz e tela.

## 6. A vigia (avisa no Discord se o notebook cair)
Uma vez por minuto a VPS confere se o servidor do notebook responde. No PC, mande o arquivo:

    scp infra/vps/vigia.sh root@IP-DA-VPS:/usr/local/bin/estrivisor-vigia

Na VPS, como root (ela pergunta o webhook sem mostrar na tela e manda uma mensagem de teste):

    chmod 755 /usr/local/bin/estrivisor-vigia
    estrivisor-vigia instalar https://api.SEU-DOMINIO

`estrivisor-vigia` sozinho confere na hora; `estrivisor-vigia remover` desliga. O webhook fica em
`/etc/estrivisor-vigia.conf`, que só a conta da vigia lê, e as quedas vistas de fora aparecem no painel.

## Depois, para trazer para o notebook
Mesma pasta e mesmos arquivos; troque `use_external_ip: true` por `node_ip: <IP público de casa>`,
abra 7881/TCP e 7882/UDP no roteador e repita o passo 5 apontando para o domínio (que passa a apontar
para o IP de casa, ou use o túnel do Cloudflare só para o sinal).
