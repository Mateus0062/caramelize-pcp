import { z } from "zod";
import { MAX_ITENS_PEDIDO, MAX_UNIDADES, MAX_VALOR } from "./limits";

/** Validação dos dados de um pedido (criação e edição). */

export const pedidoItemSchema = z.object({
  receitaId: z.coerce.number().int().positive("Selecione a receita de cada item"),
  formaId: z.coerce.number().int().positive("Selecione a forma de cada item"),
  quantidade: z.coerce
    .number()
    .int("Quantidade deve ser um número inteiro")
    .positive("Quantidade deve ser maior que zero")
    .max(MAX_UNIDADES, "Quantidade muito alta"),
  precoUnitario: z.coerce.number().min(0, "Preço não pode ser negativo").max(MAX_VALOR, "Preço muito alto"),
});

const base = {
  clienteNome: z.string().trim().min(1, "Informe o nome do cliente").max(100, "Nome muito longo"),
  clienteTelefone: z.string().trim().max(30, "Telefone muito longo").nullable().optional(),
  dataEntrega: z.string().min(1, "Informe a data de entrega").max(40),
  valorPago: z.coerce.number().min(0, "Valor pago não pode ser negativo").max(MAX_VALOR, "Valor muito alto").default(0),
  observacao: z.string().max(255, "Observação muito longa").nullable().optional(),
};

const itens = z
  .array(pedidoItemSchema)
  .min(1, "Adicione pelo menos um item ao pedido")
  .max(MAX_ITENS_PEDIDO, "Itens demais no pedido");

export const pedidoCreateSchema = z.object({ ...base, itens });

/** Na edição os itens são opcionais: sem eles, só os dados do pedido mudam. */
export const pedidoUpdateSchema = z.object({ ...base, itens: itens.optional() });
