# Expedição — Noite Encanto · GUT Gestão

App web próprio (HTML + JavaScript puro, sem build) para o cronograma de capacidade produtiva da
**Expedição / Suporte Embalagem** da Noite Encanto. Banco no Supabase (projeto **PROJETOS**, esquema `noite_encanto`, tabelas `exp_*`).
É separado do app noiteencanto.gutgestao.com.br: tem link e acessos próprios, só usa o mesmo projeto Supabase.

## Telas
| Menu | Quem vê | O que faz |
|---|---|---|
| Painel | gerência | % produtivo do dia por operador × meta, por horário, últimos dias, pendências e pausas (atualiza a cada minuto) |
| Cronograma do dia / Meu dia | gerência e operador | O operador marca Realizada/Pendente, a quantidade (lotes, peças, fardos) e as pausas. A gerência vê qualquer operador e data |
| Montar cronograma | gerência | Horários do dia, atividades de cada horário e quais operadores fazem cada uma |
| Histórico | gerência | Um registro por dia (finalizado ou aberto) com o % e o detalhe de cada operador; exportação CSV |
| Cadastros e acessos | gerência | Operadores e metas, atividades e tempo padrão, jornada/almoço e quem entra no app |

O operador entra direto no "Meu dia", sem menu.

**Finalizar o dia** (final da tela "Cronograma do dia", gerência): guarda o dia em `noite_encanto.exp_dias` e trava novos lançamentos
(reabrir pelo mesmo lugar). Se o cronograma foi alterado no dia, pergunta se a alteração vira o novo padrão
(`exp_cronograma_padrao`) ou se amanhã volta o cronograma anterior. No dia seguinte o formulário vem zerado.

**% produtivo** = tempo padrão produzido (quantidade × tempo padrão, ou o tempo da tarefa fixa realizada) ÷ (minutos dos horários trabalhados − pausas).

## Armazém (substitui o AppSheet "EXPEDIÇÃO NOITE ENCANTO")
| Menu | O que faz |
|---|---|
| Armazém | Saldo de cada box (entradas − saídas, por P/M/G/GG), boxes vazios e ocupados; botões de entrada e saída já preenchidos |
| Logística | O mesmo saldo agrupado pelo destino do cliente — base para montar o envio |
| Pedidos a separar | Pedidos da planilha principal (`noite_encanto.lancamentos`) ainda não liberados (liberado = COMPLETO + embalado + entregue) |
| Movimentos | Todas as entradas e saídas, com busca e CSV |

- Tabelas: `exp_movimentos` (histórico importado da aba Lançamento, `origem = planilha`), `exp_espacos`, `exp_clientes`.
- Enquanto `exp_setores.movimentos_origem = 'planilha'`, os lançamentos continuam no AppSheet e o script
  `ferramentas/apps-script-sincronizar.gs` (instalado na planilha, Extensões > Apps Script) espelha a cada 5 min
  e faz a carga completa todo dia às 3h. O token fica em `noite_encanto.exp_import_tokens` — nunca no repositório.
- Em Cadastros a gerência troca para `app`: o lançamento passa a ser feito aqui e o script é ignorado.
- O "Buscar, contar e lançar mercadoria" do Meu dia é automático: soma das ENTRADAS do operador em cada horário.

### Registro e pedidos
- Toda entrada/saída criada, alterada ou apagada fica em `noite_encanto.exp_movimentos_log` (quem registrou, quando, antes/depois),
  por gatilho na tabela; o "📜 Histórico" do pedido mostra isso. O responsável pela movimentação é obrigatório.
- Ao bater a quantidade do pedido numa entrada, o app pergunta se quer marcar como COMPLETO.
- Botão "Atualizar pedidos agora" (Pedidos a separar) chama a função `exp-atualizar-pedidos` do Supabase, que aciona o
  app da web do script da planilha principal ("Controle Noite Encanto Final", função doPost). Segredos da função:
  `NE_WEBAPP_URL` (URL /exec) e `NE_WEBAPP_TOKEN` (igual à propriedade WEBAPP_TOKEN do script).

## Dados
- Tabelas `noite_encanto.exp_*`: setores, operadores, atividades, horarios, horario_itens, item_operadores, lancamentos, pausas, acessos. Tudo separado por `setor_id`.
- O lançamento guarda hora, janela e tempo padrão da época, para o histórico não mudar quando o cronograma mudar.
- O site só usa as funções `public.noite_encanto_exp_*`. O operador só lança as próprias tarefas e só no dia de hoje; cronograma e cadastros só a gerência.
- Migrações no Supabase: `noite_encanto_expedicao_tabelas` e `noite_encanto_expedicao_funcoes`.

## Liberar uma pessoa
1. A gerência abre **Cadastros e acessos** → "Quem tem acesso", informa e-mail, perfil (Operador ou Gerência) e, se for operador, qual operador ele é.
2. A pessoa abre o app, toca em **Criar conta** com o mesmo e-mail e confirma pelo link.
Os administradores de `noite_encanto.acessos` já entram como gerência.

## Segurança
No site existe **apenas a chave publicável** do Supabase. Nunca colocar a chave secreta/service_role no repositório.

## Publicar uma alteração
Rodar `python3 ferramentas/versao.py` antes de cada commit que mude `js/` ou `css/` (carimba a versão no `index.html`).

## Modo "os dois" (AppSheet + app ao mesmo tempo)

Em Cadastros > Armazém a gerência escolhe: **Só no AppSheet**, **Nos dois** ou **Só neste app**.

- Nos dois: o que é lançado, alterado ou apagado no app entra na fila `noite_encanto.exp_export_fila` e o script da
  planilha da Expedição (`exportarDoApp`, roda a cada 5 minutos junto com `sincronizarRecentes`) escreve na aba Lançamento.
- Mão dupla: o app pode alterar/apagar qualquer lançamento (vai para a planilha na hora, em segundo plano, logo depois de salvar);
  o que é alterado/apagado no AppSheet também vale no app, menos o que ainda está na fila para ir à planilha.
- O script roda a cada 1 minuto (seg–sex 6h–19h; fora disso a cada 15 min) e só envia quando algo mudou.
- Saída maior que o saldo do box/pedido é recusada (evita lançar a mesma saída nos dois lugares).
- Botão **🔄 Puxar do AppSheet agora** (Armazém e Movimentos): função `exp-atualizar-pedidos` com `{acao:'appsheet'}`
  chama o App da Web do script (doPost com o token), que envia a fila e traz os lançamentos recentes.
  O endereço fica em `exp_config_privada` (chave `EXP_WEBAPP_URL`).
