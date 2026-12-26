import type { Prisma, PrismaClient } from '@prisma/client';
import type { Request } from '@/features/deliveries/commands';
import {
  assignStop,
  currentShift,
  event,
  fail,
  lockStore,
  program,
  requireLink,
  type Scope,
} from './courier-ledger';
import { clearPending, validateCollection } from './courier-completion';
import { payCourierInTransaction } from './store-day.service';
import {
  transitionOrderInTransaction,
  type OrderStatusMutationResult,
} from './order-workflow.service';
export const returning = 'Voltando para a loja';
export async function operate(db: PrismaClient, c: Scope, name: string, request: Request) {
  const { body: b, id } = request;
  const { tenantId, storeId, userId } = c;
  const store = { tenantId, storeId };
  return db.$transaction(
    async (tx) => {
      const results: OrderStatusMutationResult[] = [];
      await lockStore(tx, c);
      const seen = await tx.courierEvent.findUnique({ where: { id } });
      if (seen) {
        if (
          seen.actor !== userId ||
          seen.storeId !== storeId ||
          seen.kind !== b.kind ||
          ('orderId' in b && seen.orderId !== b.orderId)
        )
          fail('Operação inválida.');
        return results;
      }
      const config = await program(tx, c);
      if (b.kind !== 'configure' && !config) fail('Operação desativada nesta loja.');
      await event(tx, c, b.kind, b, 'orderId' in b ? b.orderId : undefined, id);
      if (b.kind === 'configure') {
        const count = await tx.tenantMember.count({
          where: {
            tenantId,
            userId: { in: b.members },
            role: 'COURIER',
            isActive: true,
            removedAt: null,
            user: { isActive: true },
          },
        });
        if (count !== b.members.length || (b.enabled && !count))
          fail('Selecione entregadores ativos desta equipe.');
        if (
          await tx.courierShift.count({
            where: {
              ...store,
              closedAt: null,
              ...(b.enabled ? { userId: { notIn: b.members } } : {}),
            },
          })
        )
          fail('Acerte os turnos antes de desativar.');
        if (
          !config &&
          b.enabled &&
          (await tx.order.count({
            where: { ...store, status: 'OUT_FOR_DELIVERY', courierId: { not: null } },
          }))
        )
          fail('Conclua as entregas anteriores antes de ativar.');
        if (b.enabled) {
          const enabledStores = await tx.courierProgram.findMany({
            where: { tenantId, enabled: true },
            select: { storeId: true },
          });
          const legacy = await tx.order.count({
            where: {
              tenantId,
              storeId: { notIn: enabledStores.map((s) => s.storeId) },
              courierId: { in: b.members },
              modality: 'DELIVERY',
              status: 'OUT_FOR_DELIVERY',
            },
          });
          if (legacy)
            fail('Conclua as entregas do fluxo anterior antes de vincular esses entregadores.');
        }
        const settings = { enabled: b.enabled, fee: b.fee };
        await tx.courierProgram.upsert({
          where: { storeId },
          create: { ...store, ...settings },
          update: settings,
        });
        await tx.courierLink.deleteMany({ where: { storeId } });
        await tx.courierLink.createMany({ data: b.members.map((userId) => ({ storeId, userId })) });
      } else if (b.kind === 'open' || b.kind === 'openFor') {
        const who = b.kind === 'open' ? userId : b.userId;
        await requireLink(tx, { ...store, userId: who });
        if (await tx.courierShift.count({ where: { userId: who, closedAt: null } }))
          fail('Já existe um turno aberto. Confira o acerto anterior.');
        await tx.courierShift.create({
          data: { ...store, userId: who, openedBy: userId, initial: b.initial },
        });
      } else if (b.kind === 'settle' || b.kind === 'adjust') {
        const shift = await tx.courierShift.findFirst({
          where: { ...store, id: b.shiftId },
          include: { receipts: true, stops: true },
        });
        if (!shift || shift.stops.length || Boolean(shift.closedAt) !== (b.kind === 'adjust'))
          fail('O turno não está disponível para este acerto.');
        const expected =
          b.kind === 'settle' ? shift.receipts.reduce((s, r) => s + r.cash, shift.initial) : null;
        if (b.kind === 'settle' && b.expected !== undefined && b.expected !== expected)
          fail('Os valores do turno mudaram. Confira os números atualizados.');
        // Sem os números na tela, só acerta quem já pediu para encerrar.
        if (b.kind === 'settle' && b.expected === undefined && !shift.requestedAt)
          fail('O turno não está disponível para este acerto.');
        if (expected !== b.amount && !b.note) fail('Explique a diferença antes de confirmar.');
        await tx.courierSettlement.create({
          data: { shiftId: shift.id, expected, amount: b.amount, actor: userId, note: b.note },
        });
        if (b.kind === 'settle') {
          const now = new Date();
          await tx.courierShift.update({
            where: { id: shift.id },
            // O entregador esqueceu de encerrar: a loja encerra ao acertar.
            data: { closedAt: now, requestedAt: shift.requestedAt ?? now },
          });
          if (b.payFromDrawer) await payCourierInTransaction(tx, c, { id, shiftId: shift.id }, now);
        }
      } else if (b.kind === 'resolve') {
        const stop = await tx.courierStop.findFirst({
          where: { orderId: b.orderId, shift: store },
        });
        if (!stop?.issue || stop.assignedAt.toISOString() !== b.assignedAt)
          fail('A ocorrência já mudou.');
        if (b.choice === 'received') {
          if (stop.issue !== returning) fail('Solicite o retorno primeiro.');
          await tx.order.update({
            where: { id: b.orderId, ...store, status: 'OUT_FOR_DELIVERY' },
            data: { courierId: null, version: { increment: 1 } },
          });
          await assignStop(tx, c, b.orderId, null);
        } else
          await tx.courierStop.update({
            where: { orderId: b.orderId },
            data: {
              issue: b.choice === 'retry' ? null : returning,
              arrivedAt: null,
              note: null,
              assignedAt: new Date(),
            },
          });
      } else {
        const shift = await currentShift(tx, c);
        const shiftId = shift.id;
        if (b.kind === 'take') {
          for (const { id: orderId, version } of b.orders) {
            const ready = await tx.order.findFirst({
              where: {
                ...store,
                id: orderId,
                status: 'READY',
                modality: 'DELIVERY',
                version,
                courierId: null,
              },
            });
            if (!ready) fail('Outro entregador já pegou. Confira a lista atualizada.');
            results.push(
              await transitionOrderInTransaction(
                tx,
                { ...c, userName: name, canConfirmPayment: false, canRefundPayment: false },
                { orderId, expectedVersion: version },
                'OUT_FOR_DELIVERY',
                userId,
              ),
            );
          }
        } else if (b.kind === 'sort') {
          if (new Set(b.orders).size !== b.orders.length) fail('Confira a sequência.');
          for (const [position, orderId] of b.orders.entries()) {
            if (
              !(
                await tx.courierStop.updateMany({ where: { shiftId, orderId }, data: { position } })
              ).count
            )
              fail('A rota mudou.');
          }
        } else if (b.kind === 'close') {
          if (shiftId !== b.shiftId || (await tx.courierStop.count({ where: { shiftId } })))
            fail('Conclua as entregas em andamento antes de encerrar.');
          await tx.courierShift.update({
            where: { id: shiftId },
            data: { requestedAt: new Date() },
          });
        } else {
          const orderId = b.orderId;
          const stop = await tx.courierStop.findFirst({ where: { shiftId, orderId } });
          if (!stop) fail('A loja cancelou ou retirou esta entrega da sua rota.');
          if (b.kind === 'undo') {
            if (!stop.dueAt || stop.pendingId !== b.pendingId || stop.dueAt.getTime() <= Date.now())
              fail('O prazo para desfazer terminou.');
            await tx.courierStop.update({ where: { orderId }, data: clearPending });
          } else {
            const o = await tx.order.findFirst({
              where: {
                ...store,
                id: orderId,
                modality: 'DELIVERY',
                courierId: userId,
                status: 'OUT_FOR_DELIVERY',
                version: b.version,
              },
              include: { payment: true },
            });
            if (
              !o ||
              stop.assignedAt.toISOString() !== b.assignedAt ||
              stop.issue ||
              stop.pendingId
            )
              fail('A entrega mudou. Confira os dados antes de continuar.');
            let data: Prisma.CourierStopUpdateInput;
            if (b.kind === 'deliver') {
              if (o.total !== b.total) fail('O total mudou. Confira a cobrança.');
              validateCollection(o, b.method, b.tendered);
              data = {
                pendingId: id,
                dueAt: new Date(Date.now() + 10000),
                method: b.method,
                tendered: b.tendered,
                expectedVersion: o.version,
                fee: config?.fee,
              };
            } else if (b.kind === 'issue') data = { issue: b.reason, note: b.note };
            else data = { arrivedAt: new Date() };
            await tx.courierStop.update({ where: { orderId }, data });
          }
        }
      }
      return results;
    },
    { timeout: 20000 },
  );
}
