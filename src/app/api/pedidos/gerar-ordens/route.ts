import { NextResponse } from "next/server";
import { z } from "zod";
import { apiRoute, readJson } from "@/lib/api";
import { gerarOrdensDePedidos } from "@/lib/db";
import { MAX_PEDIDOS_POR_GERACAO } from "@/lib/limits";

const schema = z.object({
  pedidoIds: z
    .array(z.coerce.number().int().positive())
    .min(1, "Selecione pelo menos um pedido")
    .max(MAX_PEDIDOS_POR_GERACAO, "Pedidos demais de uma vez"),
  dataPrevista: z.string().max(40).optional(),
});

/** Soma os itens sem ordem dos pedidos escolhidos e cria as ordens de produção. */
export const POST = apiRoute({}, async (request) => {
  const data = await readJson(request, schema);
  return NextResponse.json(await gerarOrdensDePedidos(data), { status: 201 });
});
