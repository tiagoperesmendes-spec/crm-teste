"use server";

import { requireRole } from "@/lib/supabase/require-auth";
import { Task, TaskPriority, TaskStatus } from "@/types/pr-crm";
import { revalidatePath } from "next/cache";
import {
  TASK_PRIORITIES,
  TASK_STATUSES,
  cleanOptionalString,
  cleanString,
  isValidEnum,
  isValidIsoDate,
  isValidTime,
  isValidUuid,
} from "@/lib/validation/schemas";

export async function getTasks(): Promise<Task[]> {
  try {
    const { supabase } = await requireRole(["director", "press_officer", "junior", "viewer"]);
    const { data, error } = await supabase
      .from("tasks")
      .select("*, projects(name, client_or_brand)")
      .order("created_at", { ascending: false });

    if (error || !data) {
      console.error("[getTasks] Supabase query failed");
      return [];
    }

    return data.map((t: any) => ({
      id: t.id,
      title: t.title,
      project_id: t.project_id,
      project_name: t.projects?.name || "Geral",
      client_or_brand: t.projects?.client_or_brand,
      priority: t.priority as TaskPriority,
      due_date: t.due_date,
      due_time: t.due_time,
      status: t.status as TaskStatus,
      description: t.description,
      notes: t.notes,
      subtasks: t.subtasks || [],
      comments: t.comments || [],
    }));
  } catch (err) {
    console.error("[getTasks]", err);
    return [];
  }
}

export async function updateTaskPriorityAction(taskId: string, priority: TaskPriority) {
  try {
    if (!isValidUuid(taskId) || !isValidEnum(priority, TASK_PRIORITIES)) {
      return { success: false, error: "Dados da tarefa inválidos." };
    }

    const { supabase } = await requireRole(["director", "press_officer", "junior"]);
    const { error } = await supabase
      .from("tasks")
      .update({ priority, updated_at: new Date().toISOString() })
      .eq("id", taskId);

    if (error) throw error;
    revalidatePath("/");
    return { success: true };
  } catch (err) {
    console.error("[updateTaskPriorityAction]", err);
    return { success: false, error: "Não foi possível atualizar a prioridade da tarefa." };
  }
}

export async function toggleTaskStatusAction(taskId: string, currentStatus: TaskStatus) {
  try {
    if (!isValidUuid(taskId) || !isValidEnum(currentStatus, TASK_STATUSES)) {
      return { success: false, error: "Dados da tarefa inválidos." };
    }

    const nextStatus: TaskStatus = currentStatus === "completed" ? "pending" : "completed";
    const { supabase } = await requireRole(["director", "press_officer", "junior"]);
    const { error } = await supabase
      .from("tasks")
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq("id", taskId);

    if (error) throw error;
    revalidatePath("/");
    return { success: true, status: nextStatus };
  } catch (err) {
    console.error("[toggleTaskStatusAction]", err);
    return { success: false, error: "Não foi possível alterar o estado da tarefa." };
  }
}

export async function updateTaskDetailAction(taskId: string, updates: Partial<Task>) {
  try {
    if (!isValidUuid(taskId) || !updates || typeof updates !== "object") {
      return { success: false, error: "Dados da tarefa inválidos." };
    }

    const payload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (updates.title !== undefined) {
      const title = cleanString(updates.title, 255);
      if (!title) return { success: false, error: "Título inválido." };
      payload.title = title;
    }
    if (updates.priority !== undefined) {
      if (!isValidEnum(updates.priority, TASK_PRIORITIES)) {
        return { success: false, error: "Prioridade inválida." };
      }
      payload.priority = updates.priority;
    }
    if (updates.status !== undefined) {
      if (!isValidEnum(updates.status, TASK_STATUSES)) {
        return { success: false, error: "Estado inválido." };
      }
      payload.status = updates.status;
    }
    if (updates.due_date !== undefined) {
      if (!isValidIsoDate(updates.due_date)) {
        return { success: false, error: "Data limite inválida." };
      }
      payload.due_date = updates.due_date;
    }
    if (updates.due_time !== undefined) {
      if (!isValidTime(updates.due_time)) {
        return { success: false, error: "Hora limite inválida." };
      }
      payload.due_time = updates.due_time;
    }
    if (updates.description !== undefined) {
      const desc = cleanOptionalString(updates.description, 5000);
      if (desc === undefined) return { success: false, error: "Descrição demasiado longa." };
      payload.description = desc;
    }
    if (updates.notes !== undefined) {
      const notes = cleanOptionalString(updates.notes, 5000);
      if (notes === undefined) return { success: false, error: "Notas demasiado longas." };
      payload.notes = notes;
    }
    if (updates.subtasks !== undefined) {
      if (!Array.isArray(updates.subtasks) || updates.subtasks.length > 50) {
        return { success: false, error: "Subtarefas inválidas." };
      }
      payload.subtasks = updates.subtasks;
    }
    if (updates.comments !== undefined) {
      if (!Array.isArray(updates.comments) || updates.comments.length > 100) {
        return { success: false, error: "Comentários inválidos." };
      }
      payload.comments = updates.comments;
    }

    const { supabase } = await requireRole(["director", "press_officer", "junior"]);
    const { error } = await supabase
      .from("tasks")
      .update(payload)
      .eq("id", taskId);

    if (error) throw error;
    revalidatePath("/");
    return { success: true };
  } catch (err) {
    console.error("[updateTaskDetailAction]", err);
    return { success: false, error: "Não foi possível atualizar a tarefa." };
  }
}
