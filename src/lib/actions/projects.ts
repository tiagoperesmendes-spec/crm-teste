"use server";

import { requireRole } from "@/lib/supabase/require-auth";
import { Project, ProjectStatus } from "@/types/pr-crm";
import { revalidatePath } from "next/cache";
import {
  PROJECT_STATUSES,
  cleanOptionalString,
  cleanString,
  isValidEnum,
  isValidIsoDate,
  isValidUuid,
} from "@/lib/validation/schemas";

export async function getProjects(): Promise<Project[]> {
  try {
    const { supabase } = await requireRole(["director", "press_officer", "junior", "viewer"]);
    const { data, error } = await supabase
      .from("projects")
      .select("*")
      .order("created_at", { ascending: false });

    if (error || !data) {
      console.error("[getProjects] Supabase query failed");
      return [];
    }

    return data.map((p: any) => ({
      id: p.id,
      name: p.name,
      client_or_brand: p.client_or_brand,
      status: p.status as ProjectStatus,
      deadline: p.deadline,
      start_date: p.start_date,
      manager_id: p.manager_id,
      description: p.description,
      budget_eur: p.budget_eur,
      target_journalists: p.target_journalists || [],
    }));
  } catch (err) {
    console.error("[getProjects]", err);
    return [];
  }
}

export async function updateProjectAction(projectId: string, updates: Partial<Project>) {
  try {
    if (!isValidUuid(projectId) || !updates || typeof updates !== "object") {
      return { success: false, error: "Dados de projeto inválidos." };
    }

    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (updates.name !== undefined) {
      const name = cleanString(updates.name, 255);
      if (!name) return { success: false, error: "Nome do projeto inválido." };
      payload.name = name;
    }
    if (updates.client_or_brand !== undefined) {
      const client = cleanString(updates.client_or_brand, 255);
      if (!client) return { success: false, error: "Cliente inválido." };
      payload.client_or_brand = client;
    }
    if (updates.status !== undefined) {
      if (!isValidEnum(updates.status, PROJECT_STATUSES)) {
        return { success: false, error: "Estado do projeto inválido." };
      }
      payload.status = updates.status;
    }
    if (updates.deadline !== undefined) {
      if (updates.deadline !== null && !isValidIsoDate(updates.deadline)) {
        return { success: false, error: "Data de entrega inválida." };
      }
      payload.deadline = updates.deadline;
    }
    if (updates.description !== undefined) {
      const desc = cleanOptionalString(updates.description, 5000);
      if (desc === undefined) return { success: false, error: "Descrição demasiado longa." };
      payload.description = desc;
    }
    if (updates.budget_eur !== undefined) {
      if (
        typeof updates.budget_eur !== "number" ||
        !Number.isFinite(updates.budget_eur) ||
        updates.budget_eur < 0 ||
        updates.budget_eur > 100000000
      ) {
        return { success: false, error: "Orçamento inválido." };
      }
      payload.budget_eur = updates.budget_eur;
    }

    const { supabase } = await requireRole(["director", "press_officer"]);
    const { error } = await supabase
      .from("projects")
      .update(payload)
      .eq("id", projectId);

    if (error) throw error;
    revalidatePath("/");
    return { success: true };
  } catch (err) {
    console.error("[updateProjectAction]", err);
    return { success: false, error: "Não foi possível atualizar o projeto." };
  }
}
