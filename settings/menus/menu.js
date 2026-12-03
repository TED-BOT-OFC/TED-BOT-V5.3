const config = require("../config.json");

function getCurrentDateTime() {
    const now = new Date();
    const date = now.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
    const time = now.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo" });
    return { date, time };
}

function generateMenu() {
    const { date, time } = getCurrentDateTime();
    return `┏╾═╼❋╾═╼⟡╾═╼❋╾═╼┓
┣┄┄┅┄┅┄┅┄┅┄┅┄┄┫
┃ ⟡ 𝐓𝐄𝐃 𝐁𝐎𝐓 ⟡ 
┃ 𖦹 ${date} 
┃ 𖦹 ${time} 
┃ 𖦹 Dono: ${config.NickDono} 
┣┄┄┅┄┅┄┅┄┅┄┅┄┄┫
┃ ❖ 𝐏𝐑𝐈𝐍𝐂𝐈𝐏𝐀𝐋 ❖ 
┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫
┃ ⌁ ${config.prefix}menuadm
┃ ⌁ ${config.prefix}brincadeiras
┃ ⌁ ${config.prefix}menurpg
┃ ⌁ ${config.prefix}menulogos
┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫
┃ ❖ 𝐒𝐈𝐒𝐓𝐄𝐌𝐀 ❖ 
┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫
┃ ⌁ ${config.prefix}ping
┃ ⌁ ${config.prefix}status
┃ ⌁ ${config.prefix}stats
┃ ⌁ ${config.prefix}roubar
┃ ⌁ ${config.prefix}revelar
┃ ⌁ ${config.prefix}sticker
┃ ⌁ ${config.prefix}stickeraudio — Figurinha animada com áudio
┃ ⌁ ${config.prefix}marcaraudio — Marcar áudio e aplicar em figurinha
┃ ⌁ ${config.prefix}pack
┃ ⌁ ${config.prefix}legenda
┃ ⌁ ${config.prefix}nsfw on/off — Detecção automática de conteúdo +18
┃ ⌁ ${config.prefix}toimg
┃ ⌁ ${config.prefix}jeff
┃ ⌁ ${config.prefix}faber
┃ ⌁ ${config.prefix}norian
┃ ⌁ ${config.prefix}fdc
┃ ⌁ ${config.prefix}wf
┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫
┃ ❖ 𝐂𝐎𝐍𝐕𝐄𝐑𝐒𝐀𝐎 ❖ 
┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫
┃ ⌁ ${config.prefix}totext
┃ ⌁ ${config.prefix}ptvmsg
┃ ⌁ ${config.prefix}attp
┃ ⌁ ${config.prefix}attp2
┃ ⌁ ${config.prefix}attp3
┃ ⌁ ${config.prefix}attp4
┃ ⌁ ${config.prefix}attp5
┃ ⌁ ${config.prefix}attp6
┃ ⌁ ${config.prefix}ttp
┃ ⌁ ${config.prefix}brat
┃ ⌁ ${config.prefix}gerarlink
┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫
┃ ❖ 𝐃𝐎𝐖𝐍𝐋𝐎𝐀𝐃𝐒 ❖ 
┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫
┃ ⌁ ${config.prefix}tomp3
┃ ⌁ ${config.prefix}8d
┃ ⌁ ${config.prefix}shazam
┃ ⌁ ${config.prefix}play
┃ ⌁ ${config.prefix}sc
┃ ⌁ ${config.prefix}ttk
┃ ⌁ ${config.prefix}ttk2
┃ ⌁ ${config.prefix}tiktok
┃ ⌁ ${config.prefix}tiktok2
┃ ⌁ ${config.prefix}instamp3
┃ ⌁ ${config.prefix}instamp4
┃ ⌁ ${config.prefix}myinstants
┃ ⌁ ${config.prefix}Pintemp3
┃ ⌁ ${config.prefix}Pinterest
┃ ⌁ ${config.prefix}Pinterest2
┃ ⌁ ${config.prefix}gif
┃ ⌁ ${config.prefix}robloxcodes
┃ ⌁ ${config.prefix}apk
┃ ⌁ ${config.prefix}an1
┃ ⌁ ${config.prefix}dafont
┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫
┃ ❖ 𝐂𝐎𝐍𝐒𝐔𝐋𝐓𝐀𝐒 ❖
┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫
┃ ⌁ ${config.prefix}nome
┃ ⌁ ${config.prefix}sinonimo
┃ ⌁ ${config.prefix}wiki
┃ ⌁ ${config.prefix}horoscopo
┃ ⌁ ${config.prefix}freefire
┃ ⌁ ${config.prefix}letra
┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫
┃ ❖ 𝐄𝐍𝐓𝐑𝐄𝐓𝐄𝐍𝐈𝐌𝐄𝐍𝐓𝐎 ❖
┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫
┃ ⌁ ${config.prefix}cinema
┃ ⌁ ${config.prefix}brasileirao
┃ ⌁ ${config.prefix}bbb
┃ ⌁ ${config.prefix}kwai
┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫
┃ ❖ 𝐏𝐄𝐑𝐅𝐈𝐋 ❖ 
┣┄┄┄┄┄┄┄┄┄┄┄┄┄┫
┃ ⌁ ${config.prefix}perfil
┃ ⌁ ${config.prefix}perfilff
┣┄┄┅┄┅┄┅┄┅┄┅┄┄┫
┗╾═╼❋╾═╼⟡╾═╼❋╾═╼┛`;
}

module.exports = generateMenu;
