<img src="https://readme-typing-svg.herokuapp.com/?font=mono&size=30&duration=4000&color=00008b&center=falso&vCenter=falso&lines=🜛+𝐓𝐄𝐃-𝐁𝐎𝐓-𝐕5.3+🜛;۞+𝙑𝙀𝙍𝙎𝘼𝙊+𝙁𝙍𝙀𝙀+۞;@𝙏𝙚𝙙𝙯𝙞𝙣𝙝𝙤">

<h1 align="center">
<p>
<img src= "https://xatimg.com/image/Cnax4EXEVRg5.jpg" alt="𝐓𝐄𝐃 𝐁𝐎𝐓 𝐕5.3" width="1080">
</p>

<p align="center">
<a href="#"><img title="BOT-MULTI-DEVICE" src="https://img.shields.io/badge/BOT•MULTI•DEVICE-blue?&style=for-the-badge"></a>
<a href="#"><img title="Versão FREE" src="https://img.shields.io/badge/Versão-FREE-00C853?style=for-the-badge"></a>
</p>

<p align="center">
<img title="Autor" src="https://img.shields.io/badge/Autor-@tedzinho_-orange.svg?style=for-the-badge&logo=github">
<img title="Versão" src="https://img.shields.io/badge/Versão-5.3-orange.svg?style=for-the-badge&logo=github">
</p>

<p align="center">
🤖 <b>Bot de WhatsApp completo, grátis e fácil de instalar no Termux.</b><br>
Downloads, figurinhas, consultas, brincadeiras, RPG e moderação de grupos em um só bot.
</p>

---

## ✨ NOVIDADES DA V5.3

- 🔎 **Consultas**: significado de nomes, sinônimos, Wikipédia, horóscopo, perfil do Free Fire e letras de música.
- 🎬 **Entretenimento**: filmes em cartaz, tabela do Brasileirão, BBB e vídeos do Kwai.
- 📥 **Downloads novos**: APKs, AN1 e fontes do DaFont.
- 🔊 **Figurinhas com áudio de até 9 segundos**.
- ⚡ Mais rápido, mais estável e com reconexão automática.

## 🔥 O QUE O BOT FAZ

| Categoria | Destaques |
|---|---|
| 📥 Downloads | Músicas, vídeos, TikTok, Instagram, Pinterest, SoundCloud, APKs |
| 🖼️ Figurinhas | Sticker, figurinha animada com áudio, ATTP, TTP, Brat, roubar figurinha |
| 🔎 Consultas | Nomes, sinônimos, Wikipédia, horóscopo, Free Fire, letras |
| 🎬 Entretenimento | Cinema, Brasileirão, BBB, Kwai, Shazam |
| 🎮 Diversão | Brincadeiras, rankings, jokenpô, jogo da velha, bingo, RPG com economia |
| 🛡️ Moderação | Antilink, anti-PV, advertências, boas-vindas, agendar abrir/fechar grupo |
| 🎨 Logos | Dezenas de estilos de logos personalizadas |

---

## 📲 COMEÇANDO DO ZERO (NÃO TENHO TERMUX)

O bot roda no **Termux**, um aplicativo grátis que abre um terminal no celular Android. Siga com calma, é rapidinho:

### 1. Baixar o Termux
> ⚠️ **Não baixe o Termux da Play Store.** Aquela versão é antiga e não funciona mais.

Baixe por um destes links oficiais:

| Opção | Link | Qual baixar |
|---|---|---|
| ✅ **GitHub** (recomendado) | [github.com/termux/termux-app/releases](https://github.com/termux/termux-app/releases) | Abra a versão mais nova e baixe o arquivo que termina em **`arm64-v8a.apk`** (serve para quase todo celular). Se não instalar, use o **`universal.apk`**. |
| ✅ **F-Droid** | [f-droid.org/packages/com.termux](https://f-droid.org/packages/com.termux/) | Toque em **Baixar APK** na versão mais recente. |

### 2. Instalar o Termux
1.  Abra o arquivo `.apk` que você baixou.
2.  Se o celular avisar **"Instalação de fontes desconhecidas"**, toque em **Configurações** e ative **Permitir desta fonte**. Depois volte e toque em **Instalar**.
3.  Abra o **Termux** e espere aparecer o símbolo **`$`** (na primeira vez ele prepara tudo sozinho).

### 3. Deixar o celular pronto
-   🔋 **Bateria:** vá em *Configurações › Apps › Termux › Bateria* e escolha **Sem restrições**. Assim o Android não fecha o bot.
-   📋 **Copiar e colar no Termux:** copie o comando aqui na página, **segure o dedo na tela do Termux** e toque em **Colar** (*Paste*). Depois toque em **Enter** no teclado.
-   📶 Use uma internet estável (de preferência Wi-Fi) durante a instalação.

> ✅ Feito isso, siga a **Instalação** abaixo, um comando de cada vez.

---

## 🚀 INSTALAÇÃO E START

Escolha **uma** das opções. Copie e cole **um bloco de cada vez** no Termux (segure o dedo na tela › **Colar** › **Enter**).

| Opção | Quando usar |
|---|---|
| ⚡ **Opção 1 — Rápida** | Normal. O bot **já vem com os módulos baixados**, é só instalar o Termux e ligar. |
| 🧱 **Opção 2 — Do zero** | Se a Opção 1 deu erro (`Cannot find module`, `Error: ...node_modules...`) ou se os módulos **não vieram**. Baixa todos os módulos de novo. |

### ⚡ OPÇÃO 1 — RÁPIDA (módulos já baixados)

```bash
# =====================================================
#  TED BOT V5.3 (FREE) — OPÇÃO 1: módulos já baixados
#  (Termux do F-Droid ou GitHub; o da Play Store é antigo)
# =====================================================

# 1) Dar acesso à memória do celular (toque em "Permitir")
termux-setup-storage

# 2) Atualizar o Termux sem perguntas
pkg update -y -o Dpkg::Options::=--force-confnew
pkg upgrade -y -o Dpkg::Options::=--force-confnew

# 3) Programas que o bot usa
#    nodejs  = roda o bot (use só este; NÃO instale nodejs-lts junto, eles brigam)
#    ffmpeg  = áudio, vídeo e figurinhas
#    git, wget = baixar e atualizar o bot
pkg install -y nodejs ffmpeg git wget

# 4) Conferir as versões (Node 20 ou mais novo)
node -v && npm -v && ffmpeg -version | head -1

# 5) Baixar o bot do GitHub (fica em /sdcard/Download/TED-BOT-V5.3)
cd /sdcard/Download && git clone https://github.com/TED-BOT-OFC/TED-BOT-V5.3 && cd TED-BOT-V5.3

# 6) Não deixar o Android pausar o bot com a tela apagada
termux-wake-lock

# 7) Ligar o bot (reinicia sozinho se cair)
sh start.sh
```

> ✅ Ligou e pediu o número? Pule para **📱 Conectar no WhatsApp**.<br>
> ❌ Deu erro de módulo? Faça a **Opção 2** abaixo.

### 🧱 OPÇÃO 2 — DO ZERO (baixar os módulos)

Use esta se a Opção 1 deu erro ou se os módulos não vieram. **Se você já fez a Opção 1, comece direto pelo passo 5.**

```bash
# =====================================================
#  TED BOT V5.3 (FREE) — OPÇÃO 2: instalar tudo do zero
#  Baixa os módulos de novo (precisa de internet; demora alguns minutos)
# =====================================================

# 1) Dar acesso à memória do celular (toque em "Permitir")
termux-setup-storage

# 2) Atualizar o Termux sem perguntas
pkg update -y -o Dpkg::Options::=--force-confnew
pkg upgrade -y -o Dpkg::Options::=--force-confnew

# 3) Programas que o bot usa (NÃO instale nodejs-lts junto)
pkg install -y nodejs ffmpeg git wget

# 4) Baixar o bot do GitHub (se a pasta já existir, ele só entra nela)
cd /sdcard/Download && (git clone https://github.com/TED-BOT-OFC/TED-BOT-V5.3 || true) && cd TED-BOT-V5.3

# 5) Apagar os módulos antigos/quebrados DESTA pasta do bot
rm -rf node_modules package-lock.json

# 6) Baixar todos os módulos do zero
npm install --no-audit --no-fund

# 7) Não deixar o Android pausar o bot com a tela apagada
termux-wake-lock

# 8) Ligar o bot (reinicia sozinho se cair)
sh start.sh
```

> ⚠️ Rode o passo 5 **somente dentro da pasta do bot** (`TED-BOT-V5.3`). Ele apaga só os módulos; suas configurações e a conexão do WhatsApp continuam.<br>
> ⚡ **Atalho:** dentro da pasta do bot, `bash termuxcmd` faz tudo sozinho e escolhe a opção certa. Para forçar a Opção 2, use `bash termuxcmd zero`.

### 🔁 Desligar e ligar de novo

> 💡 **Para desligar:** toque em **CTRL** (barra de teclas extras do Termux) e depois na letra **C**.<br>
> 💡 **Para ligar de novo depois** (ao abrir o Termux outra vez):
> ```bash
> cd /sdcard/Download/TED-BOT-V5.3 && termux-wake-lock && sh start.sh
> ```

---

## 📱 CONECTAR NO WHATSAPP

Ao ligar o bot pela primeira vez:
1.  Digite o **número do WhatsApp que vai virar bot**, com DDI (ex: `5511999999999`).
2.  O bot gera um **código de 8 dígitos** no terminal.
3.  No WhatsApp desse número, vá em **Dispositivos conectados › Conectar dispositivo › Conectar com número de telefone** e digite o código.
4.  Pronto! Aparece **"CONECTADO COM SUCESSO! Bot Online."** 🎉

## 👑 VIRAR DONO DO BOT

Abra o arquivo `settings/config.json` e coloque o **seu número** em `numerodono`:

```json
{
  "prefix": "!",
  "NomeDoBot": "TED-BOT",
  "NickDono": "Seu apelido",
  "numerodono": "5511999999999"
}
```

-   **`prefix`**: o símbolo antes dos comandos (ex: `!menu`).
-   **`NomeDoBot`**: o nome do seu bot.
-   **`NickDono`**: seu nome ou apelido.
-   **`numerodono`**: seu número (DDI + DDD + número, só dígitos). Libera o `!menudono`.

Salve o arquivo e ligue o bot de novo.

## 📋 MENUS
-   **`!menu`**: menu principal com todas as categorias.
-   **`!menuadm`**: comandos para administradores de grupo.
-   **`!menudono`**: comandos exclusivos do dono do bot.
-   **`!brincadeiras`**: rankings e ações divertidas entre membros.
-   **`!menulogos`**: criação de logos personalizadas.
-   **`!menurpg`**: economia, banco e RPG.

## 🛠️ PROBLEMAS COMUNS

| Problema | Solução |
|---|---|
| Erro `Cannot find module` | Faça a **Opção 2 — Do zero** (baixa os módulos de novo). |
| O bot não liga depois de instalar o `nodejs-lts` | Rode `pkg uninstall nodejs-lts -y && pkg install nodejs -y`. |
| "Connection Closed" ao conectar | Apague a pasta `database/qr` e conecte de novo. |
| O bot para com a tela apagada | Rode `termux-wake-lock` antes de ligar. |
| Quero o bot ligado 24h sem o celular | Hospede na **Ted Host** (links abaixo). |

---

## 💎 QUER MAIS?

<div align="center">

🚀 **Bot online 24 horas, sem depender do celular?** Hospede na **Ted Host**.<br>
🔑 **Crie suas próprias integrações** com a **TED API**: downloads, consultas e muito mais.

| Plataforma | Link |
|---|---|
| 🔑 TED API | [api.tedhost.com.br](https://api.tedhost.com.br) |
| 🛒 Loja | [loja.tedhost.com.br](https://loja.tedhost.com.br) |
| 📢 Canal | [Canal WhatsApp](https://whatsapp.com/channel/0029VajvIUnLikgCdbIzSm2h) |
| 👥 Grupo | [Grupo WhatsApp](https://chat.whatsapp.com/I4EpMkbeaxCI4z4gQ3Pdif?mode=gi_t) |

⭐ **Gostou? Deixe uma estrela no repositório e chame os amigos para o grupo!**

</div>

---

## 📢 Aviso

Este projeto é distribuído **gratuitamente** para estudo, automação e uso pessoal. É proibido vender esta versão free. Use com responsabilidade e respeite as regras do WhatsApp e dos grupos onde o bot for utilizado.

---

<div align="center">

<img src="https://readme-typing-svg.herokuapp.com?font=JetBrains+Mono&weight=700&size=28&duration=3500&pause=700&color=0066FF&center=true&vCenter=true&width=850&lines=%E2%95%B0%E2%80%A2%E2%98%85+TED-BOT-V5.3+%E2%98%85%E2%80%A2%E2%95%AF;%F0%9F%9A%80+Obrigado+por+usar+o+projeto;%F0%9F%91%91+Criado+por+%40tedzinho" alt="Footer Typing SVG" />

<br>

### 👑 Autor

**@tedzinho**

<br>

<img src="https://img.shields.io/badge/Status-Online-00C853?style=for-the-badge&logo=whatsapp&logoColor=white" />
<img src="https://img.shields.io/badge/Feito%20com-Node.js-339933?style=for-the-badge&logo=node.js&logoColor=white" />
<img src="https://img.shields.io/badge/Projeto-TED--BOT-0066FF?style=for-the-badge&logo=github&logoColor=white" />

</div>
