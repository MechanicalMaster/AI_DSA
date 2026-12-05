"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { staffFromTicket } from "../../../../server/staff";
import { saveAssumptions, requestAnalysis } from "../../../../domain/financials/snapshots";

export async function confirmAssumptions(form: FormData) {
  const applicationId = z.uuid().parse(form.get("applicationId"));
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  try {
    await saveAssumptions(staff.id,applicationId,Number(form.get("expectedVersion")),String(form.get("requestId")),{
      asOf:String(form.get("asOf")),minimumReserve:String(form.get("minimumReserve")),
      cashBasisVerified:form.get("cashBasisVerified") === "on",
      headroomVerified:form.get("headroomVerified") === "on",
      inventoryPurposeVerified:form.get("inventoryPurposeVerified") === "on",
      reviewNote:String(form.get("reviewNote")),
    });
  } catch { redirect("/applications/" + applicationId + "/financials?status=failed"); }
  revalidatePath("/applications/" + applicationId + "/financials");
  redirect("/applications/" + applicationId + "/financials?status=queued");
}

export async function recompute(form: FormData) {
  const applicationId = z.uuid().parse(form.get("applicationId"));
  const staff = await staffFromTicket((await cookies()).get("staff")?.value);
  if (!staff) redirect("/");
  try { await requestAnalysis(staff.id,applicationId); }
  catch { redirect("/applications/" + applicationId + "/financials?status=failed"); }
  revalidatePath("/applications/" + applicationId + "/financials");
  redirect("/applications/" + applicationId + "/financials?status=queued");
}
