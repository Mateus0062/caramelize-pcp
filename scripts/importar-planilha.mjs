// Importa o histórico de vendas da planilha Excel como pedidos ENTREGUES.
//
//   npm run importar:planilha -- "C:\caminho\Planilha.xlsx"            só mostra a prévia (não grava nada)
//   npm run importar:planilha -- "C:\caminho\Planilha.xlsx" --aplicar  grava os pedidos
//
// Opções:
//   --ano=2026                       ano das vendas sem data (padrão: 2026)
//   --receita-pudim="Tradicional"    receita usada para os pudins (padrão: a que tiver "tradicional" no nome)
//   --receita-geladinho="Geladinho"  receita usada para os geladinhos (padrão: a que tiver "geladinho" no nome)
//
// Banco: DATABASE_URL do .env.local (Supabase) ou, sem ela, o banco local em
// data/pglite — nesse caso pare o servidor (npm run dev) antes de rodar.
// Rodar de novo não duplica: cada venda importada leva uma marca na observação.
import fs from "node:fs";
import path from "node:path";
import nextEnv from "@next/env";
import { agruparEmPedidos, interpretarLinha, lerEntradas, normalizar } from "./lib/planilha-vendas.mjs";

const raiz = process.cwd();
nextEnv.loadEnvConfig(raiz);

const args = process.argv.slice(2);
const opcao = (nome) => args.find((a) => a.startsWith(`--${nome}=`))?.split("=").slice(1).join("=");
const arquivo = args.find((a) => !a.startsWith("--"));
const aplicar = args.includes("--aplicar");
const ano = Number(opcao("ano") ?? 2026);

if (!arquivo || !fs.existsSync(arquivo)) {
  console.error('Informe o caminho da planilha: npm run importar:planilha -- "C:\\...\\Planilha.xlsx"');
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 1. Ler a planilha
// ---------------------------------------------------------------------------
const linhas = lerEntradas(fs.readFileSync(arquivo));
const vendas = [];
const ignoradas = [];
for (const l of linhas) {
  const r = interpretarLinha(l, ano);
  if (r.venda) vendas.push(r.venda);
  else ignoradas.push({ ...l, motivo: r.ignorada });
}
const pedidos = agruparEmPedidos(vendas);

// ---------------------------------------------------------------------------
// 2. Conectar ao banco (Supabase ou local)
// ---------------------------------------------------------------------------
const url = process.env.DATABASE_URL?.trim();
let db;
let fechar = async () => {};
if (url) {
  const pg = (await import("pg")).default;
  const { buildSslConfig } = await import("../src/lib/pg-ssl.mjs");
  const client = new pg.Client({ connectionString: url, ssl: buildSslConfig(url) });
  await client.connect();
  db = { query: (sql, params) => client.query(sql, params) };
  fechar = () => client.end();
} else {
  const dir = path.join(raiz, "data", "pglite");
  if (!fs.existsSync(dir)) {
    console.error("Banco local não encontrado (data/pglite). Abra o sistema uma vez com npm run dev para criá-lo.");
    process.exit(1);
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const client = new PGlite(dir);
  db = { query: (sql, params) => client.query(sql, params) };
  fechar = () => client.close();
}
const banco = url ? `Supabase (${new URL(url).hostname})` : "banco local (data/pglite)";

try {
  // -------------------------------------------------------------------------
  // 3. Receitas e formas do sistema
  // -------------------------------------------------------------------------
  const receitas = (await db.query("SELECT id, nome FROM receita ORDER BY id")).rows;
  const formas = (await db.query("SELECT id, nome FROM forma ORDER BY id")).rows;
  const acharReceita = (texto) => receitas.find((r) => normalizar(r.nome).includes(normalizar(texto)));
  const receitaPudim = acharReceita(opcao("receita-pudim") ?? "tradicional");
  const receitaGeladinho = acharReceita(opcao("receita-geladinho") ?? "geladinho");
  const palavrasForma = { mini: ["mini"], medio: ["medio", "media"], grande: ["grande"], geladinho: ["geladinho"] };
  const formaDe = Object.fromEntries(
    Object.entries(palavrasForma).map(([tam, palavras]) => [
      tam,
      formas.find((f) => palavras.some((p) => normalizar(f.nome).includes(p)) && (tam === "geladinho" || !normalizar(f.nome).includes("geladinho"))),
    ]),
  );
  const tamanhosUsados = [...new Set(vendas.map((v) => v.tamanho))];
  const faltando = [
    ...tamanhosUsados.filter((t) => !formaDe[t]).map((t) => `forma "${t}"`),
    ...(vendas.some((v) => v.tamanho !== "geladinho") && !receitaPudim ? ["receita dos pudins (use --receita-pudim=...)"] : []),
    ...(vendas.some((v) => v.tamanho === "geladinho") && !receitaGeladinho ? ["receita do geladinho (use --receita-geladinho=...)"] : []),
  ];
  if (faltando.length) {
    console.error(`Não encontrei no ${banco}: ${faltando.join(", ")}.`);
    console.error(`Receitas: ${receitas.map((r) => r.nome).join(" | ") || "(nenhuma)"}`);
    console.error(`Formas: ${formas.map((f) => f.nome).join(" | ") || "(nenhuma)"}`);
    process.exitCode = 1;
  } else {
    const jaImportados = new Set(
      (await db.query("SELECT observacao FROM pedido WHERE observacao LIKE '%[planilha:%'")).rows
        .map((r) => /\[planilha:[^\]]+\]/.exec(r.observacao)?.[0])
        .filter(Boolean),
    );
    const novos = pedidos.filter((p) => !jaImportados.has(p.marca));

    // -----------------------------------------------------------------------
    // 4. Prévia
    // -----------------------------------------------------------------------
    const fmt = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
    const nomeTam = (t) => formaDe[t].nome;
    console.log(`\nPlanilha: ${path.basename(arquivo)}`);
    console.log(`Destino:  ${banco}`);
    console.log(`Pudins → receita "${receitaPudim?.nome ?? "-"}" · Geladinhos → receita "${receitaGeladinho?.nome ?? "-"}"\n`);
    console.log(`${vendas.length} vendas → ${pedidos.length} pedidos (${pedidos.length - novos.length} já importados antes)`);
    console.log(`${ignoradas.length} linhas ignoradas (exemplos 0,01, frete, unha, rodapé)\n`);
    for (const p of novos) {
      const itens = p.vendas
        .map((v) => `${v.quantidade}${v.quantidadeEstimada ? "~" : ""}× ${nomeTam(v.tamanho)}${v.conferir ? " (CONFERIR)" : ""}`)
        .join(" + ");
      console.log(`  ${fmt(p.data)}${p.dataAproximada ? "*" : " "} ${p.cliente.slice(0, 22).padEnd(22)} R$ ${p.valorTotal.toFixed(2).padStart(7)}  ${itens}`);
    }
    const unidades = vendas.reduce((s, v) => s + v.quantidade, 0);
    console.log(`\nTotal: ${unidades} unidades, R$ ${vendas.reduce((s, v) => s + v.valor, 0).toFixed(2)}`);
    console.log("  * data aproximada (a planilha só diz o mês; usei o dia 15)");
    console.log("  ~ quantidade estimada pelo valor (o nome não diz quantos)");
    console.log("  (CONFERIR) o valor por unidade está bem diferente do normal");

    // -----------------------------------------------------------------------
    // 5. Gravar
    // -----------------------------------------------------------------------
    if (!aplicar) {
      console.log("\nNada foi gravado. Para gravar, rode de novo com --aplicar.");
    } else if (!novos.length) {
      console.log("\nNada novo para gravar.");
    } else {
      await db.query("BEGIN");
      try {
        for (const p of novos) {
          const notas = [
            "Importado da planilha",
            p.dataAproximada ? "data aproximada" : null,
            p.vendas.some((v) => v.quantidadeEstimada) ? "quantidade estimada pelo valor" : null,
            p.vendas.some((v) => v.conferir) ? "conferir quantidade" : null,
          ].filter(Boolean);
          const observacao = `${notas.join("; ")} ${p.marca}`.slice(0, 255);
          const quando = `${p.data}T12:00:00.000Z`;
          const { rows } = await db.query(
            `INSERT INTO pedido (cliente_nome, data_entrega, status, valor_pago, observacao, data_criacao, data_atualizacao)
             VALUES ($1, $2, 'ENTREGUE', $3, $4, $2, NOW()) RETURNING id`,
            [p.cliente.slice(0, 100), quando, p.valorTotal, observacao],
          );
          for (const v of p.vendas) {
            await db.query(
              `INSERT INTO pedido_item (pedido_id, receita_id, forma_id, quantidade, preco_unitario)
               VALUES ($1, $2, $3, $4, $5)`,
              [
                rows[0].id,
                (v.tamanho === "geladinho" ? receitaGeladinho : receitaPudim).id,
                formaDe[v.tamanho].id,
                v.quantidade,
                Math.round((v.valor / v.quantidade) * 100) / 100,
              ],
            );
          }
        }
        await db.query("COMMIT");
        console.log(`\n✓ ${novos.length} pedidos gravados como ENTREGUES no ${banco}.`);
      } catch (err) {
        await db.query("ROLLBACK").catch(() => {});
        throw err;
      }
    }
  }
} catch (err) {
  console.error("Falha:", err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await fechar().catch(() => {});
}
