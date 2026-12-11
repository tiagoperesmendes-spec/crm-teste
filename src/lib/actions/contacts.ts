"use server";

import { requireRole } from "@/lib/supabase/require-auth";
import { DailyContact, ContactStatus, ContactType } from "@/types/pr-crm";
import { revalidatePath } from "next/cache";
import {
  CONTACT_STATUSES,
  CONTACT_TYPES,
  cleanOptionalString,
  isValidEnum,
  isValidIsoDate,
  isValidTime,
  isValidUuid,
} from "@/lib/validation/schemas";

export async function getDailyContacts(): Promise<DailyContact[]> {
  try {
    const { supabase } = await requireRole(["director", "press_officer", "junior", "viewer"]);
    const { data, error } = await supabase
      .from("daily_contacts")
      .select("*, journalists(name, outlet_name)")
      .order("contact_date", { ascending: false });

    if (error || !data) {
      console.error("[getDailyContacts] Supabase query failed");
      return [];
    }

    return data.map((c: any) => ({
      id: c.id,
      contact_name: c.journalists?.name || "Jornalista",
      outlet_name: c.journalists?.outlet_name || "Geral",
      contact_type: c.contact_type as ContactType,
      status: c.status as ContactStatus,
      subject_or_notes: c.subject_or_notes,
      contact_date: c.contact_date,
      contact_time: c.contact_time,
      project_id: c.project_id,
      journalist_id: c.journalist_id,
    }));
  } catch (err) {
    console.error("[getDailyContacts]", err);
    return [];
  }
}

export async function updateContactStatusAction(contactId: string, status: ContactStatus) {
  try {
    if (!isValidUuid(contactId) || !isValidEnum(status, CONTACT_STATUSES)) {
      return { success: false, error: "Dados inválidos." };
    }

    const { supabase } = await requireRole(["director", "press_officer", "junior"]);
    const { error } = await supabase
      .from("daily_contacts")
      .update({ status })
      .eq("id", contactId);

    if (error) throw error;
    revalidatePath("/");
    return { success: true };
  } catch (err) {
    console.error("[updateContactStatusAction]", err);
    return { success: false, error: "Não foi possível atualizar o estado do contacto." };
  }
}

export async function createDailyContactAction(contact: Partial<DailyContact>) {
  try {
    if (!contact || typeof contact !== "object") {
      return { success: false, error: "Dados inválidos." };
    }
    if (contact.journalist_id && !isValidUuid(contact.journalist_id)) {
      return { success: false, error: "Identificador de jornalista inválido." };
    }
    if (contact.project_id && !isValidUuid(contact.project_id)) {
      return { success: false, error: "Identificador de projeto inválido." };
    }

    const contactType = contact.contact_type ?? "email";
    const status = contact.status ?? "enviado";
    const contactDate = contact.contact_date ?? new Date().toISOString().split("T")[0];
    const contactTime = contact.contact_time ?? "10:00";
    const notes = cleanOptionalString(contact.subject_or_notes, 2000);

    if (
      !isValidEnum(contactType, CONTACT_TYPES) ||
      !isValidEnum(status, CONTACT_STATUSES) ||
      !isValidIsoDate(contactDate) ||
      !isValidTime(contactTime) ||
      (contact.subject_or_notes !== undefined && notes === undefined)
    ) {
      return { success: false, error: "Campos do contacto inválidos." };
    }

    const { supabase, user } = await requireRole(["director", "press_officer", "junior"]);
    const { data, error } = await supabase
      .from("daily_contacts")
      .insert({
        journalist_id: contact.journalist_id ?? null,
        project_id: contact.project_id ?? null,
        contact_type: contactType,
        status,
        subject_or_notes: notes ?? null,
        contact_date: contactDate,
        contact_time: contactTime,
        user_id: user.id,
      })
      .select()
      .single();

    if (error) throw error;
    revalidatePath("/");
    return { success: true, data };
  } catch (err) {
    console.error("[createDailyContactAction]", err);
    return { success: false, error: "Não foi possível registar o contacto." };
  }
}
