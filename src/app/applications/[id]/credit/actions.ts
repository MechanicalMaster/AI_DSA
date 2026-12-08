"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { staffFromTicket } from "../../../../server/staff";
import { resolveQuery } from "../../../../domain/credit/review";
import { reviewDocument } from "../../../../domain/credit/gates";
import { z } from "zod";

export async function resolve(form:FormData) {
  const appId=z.uuid().parse(form.get("applicationId"));
  const staff=await staffFromTicket((await cookies()).get("staff")?.value);
  if(!staff) redirect("/");
  try {
    await resolveQuery(staff.id,String(form.get("queryId")),{reason:String(form.get("reason")),evidenceId:form.get("evidenceId")?String(form.get("evidenceId")):undefined,expectedVersion:Number(form.get("expectedVersion"))});
  } catch {redirect("/applications/"+appId+"/credit?status=failed");}
  revalidatePath("/applications/"+appId+"/credit");
  redirect("/applications/"+appId+"/credit?status=resolved");
}
export async function markReviewed(form:FormData) {
  const appId=z.uuid().parse(form.get("applicationId"));
  const staff=await staffFromTicket((await cookies()).get("staff")?.value);
  if(!staff) redirect("/");
  try {await reviewDocument(staff.id,String(form.get("documentId")),Number(form.get("expectedVersion")));}
  catch {redirect("/applications/"+appId+"/credit?status=failed");}
  revalidatePath("/applications/"+appId+"/credit");
  redirect("/applications/"+appId+"/credit");
}
