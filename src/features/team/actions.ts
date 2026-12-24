'use server';

import { revalidatePath } from 'next/cache';

import type { CreateTeamInviteInput, UpdateTeamMemberInput } from '@/schemas/team';
import { actionError, actionSuccess, type ActionResult } from '@/server/errors';
import {
  cancelTeamInvite,
  createMemberPinLink,
  createTeamInvite,
  resendTeamInvite,
  type TeamPinLink,
} from '@/server/services/team-invite.service';
import { removeTeamMember, updateTeamMember } from '@/server/services/team.service';

// As mesmas ações servem ao painel do dono e ao Super Admin; o serviço decide
// o que cada um pode fazer e atualiza os dois lados.

function revalidateTeam(tenantId: string) {
  revalidatePath('/admin/tenants');
  revalidatePath(`/admin/tenants/${tenantId}`);
  revalidatePath('/dashboard', 'layout');
}

export async function updateTeamMemberAction(
  tenantId: string,
  memberId: string,
  input: UpdateTeamMemberInput,
): Promise<ActionResult> {
  try {
    await updateTeamMember(tenantId, memberId, input);
    revalidateTeam(tenantId);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

export async function removeTeamMemberAction(
  tenantId: string,
  memberId: string,
): Promise<ActionResult> {
  try {
    await removeTeamMember(tenantId, memberId);
    revalidateTeam(tenantId);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

export async function createTeamInviteAction(
  tenantId: string,
  input: CreateTeamInviteInput,
): Promise<ActionResult<TeamPinLink>> {
  try {
    const link = await createTeamInvite(tenantId, input);
    revalidateTeam(tenantId);
    return actionSuccess(link);
  } catch (error) {
    return actionError(error);
  }
}

export async function resendTeamInviteAction(
  tenantId: string,
  inviteId: string,
): Promise<ActionResult<TeamPinLink>> {
  try {
    const link = await resendTeamInvite(tenantId, inviteId);
    revalidateTeam(tenantId);
    return actionSuccess(link);
  } catch (error) {
    return actionError(error);
  }
}

export async function cancelTeamInviteAction(
  tenantId: string,
  inviteId: string,
): Promise<ActionResult> {
  try {
    await cancelTeamInvite(tenantId, inviteId);
    revalidateTeam(tenantId);
    return actionSuccess(undefined);
  } catch (error) {
    return actionError(error);
  }
}

export async function createMemberPinLinkAction(
  tenantId: string,
  memberId: string,
): Promise<ActionResult<TeamPinLink>> {
  try {
    return actionSuccess(await createMemberPinLink(tenantId, memberId));
  } catch (error) {
    return actionError(error);
  }
}
