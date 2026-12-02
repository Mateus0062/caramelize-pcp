import { NextResponse } from "next/server";
import { apiRoute, readJson } from "@/lib/api";
import { createPedido, listPedidos } from "@/lib/db";
import { pedidoCreateSchema } from "@/lib/pedido-schema";

export const GET = apiRoute({}, async () => NextResponse.json(await listPedidos()));

export const POST = apiRoute({}, async (request) => {
  const data = await readJson(request, pedidoCreateSchema);
  return NextResponse.json(await createPedido(data), { status: 201 });
});
