# Estatísticas globais

Use `.stats` (dono do bot ou administrador do grupo) para o painel global e `.stats grupo` no contexto de um grupo para os dados individuais. O banco fica em `database/globalStats.json` e é atualizado com gravações atômicas.

Mensagens do próprio bot são excluídas. Mensagens recebidas são eventos de grupo observados com ID Baileys; mensagens processadas são as que entram no pipeline normal do bot. O ID do evento impede duplicação. Comandos são contados quando passam pelas validações iniciais de `handleCommand`, antes da execução do módulo específico; portanto erros internos posteriores não apagam a tentativa válida.

Membros são atualizados quando o grupo é registrado/atualizado pelo bot. Se a plataforma não fornecer a lista naquele momento, o valor aparece como `não disponível`; não há estimativa. “Membros somados” pode contar a mesma pessoa em vários grupos. “Usuários únicos de comandos” usa os JIDs disponíveis na plataforma.

Para validar: execute `node database/tests/test_stats_formatter.js` e inspecione `database/globalStats.json`. O arquivo é recuperado automaticamente após reinicialização. Faça backup desse arquivo junto com a pasta `database`.
