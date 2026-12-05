"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { staffFromTicket } from "../../../../server/staff";
import { transition } from "../../../../workflows/transition";
import { z } from "zod";

export async function reopen(form:FormData) {
  const applicationId=z.uuid().parse(form.get("applicationId"));
  const staff=await staffFromTicket((await cookies()).get("staff")?.value);
  if(!staff) redirect("/");
  await transition({actorId:staff.id,applicationId,action:"REOPEN",expectedVersion:Number(form.get("expectedVersion")),
    idempotencyKey:crypto.randomUUID(),correlationId:crypto.randomUUID()});
  revalidatePath("/applications/"+applicationId+"/policy");
  redirect("/applications/"+applicationId);
}
