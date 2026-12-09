import { ApplicationReadiness } from "../../components/application-readiness";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { AppShell, PublicShell } from "../../components/app-shell";
import { Button } from "../../components/ui/button";
import { StatusBadge } from "../../components/case-workspace";
import { release02Features } from "../../domain/release02/features";
import { changeAppointment, staffAppointments } from "../../domain/appointments/service";
import { indiaLocal, meetingTime } from "../../domain/meetings/time";
import { staffFromTicket } from "../../server/staff";
import { WorkflowError } from "../../workflows/transition";

async function apply(form: FormData) {
  "use server";
  const actor = await staffFromTicket((await cookies()).get("staff")?.value,true);
  if (!actor) redirect("/");
  const action = String(form.get("action"));
  const base = { action, id:String(form.get("id")), version:Number(form.get("version")), requestId:String(form.get("requestId")) };
  try {
    await changeAppointment(actor.id,action === "SCHEDULE"
      ? { ...base, assignee:form.get("assignee"),start:form.get("start"),end:form.get("end") }
      : { ...base,note:form.get("note") });
  } catch (error) {
    redirect("/appointments?error="+encodeURIComponent(error instanceof WorkflowError ? error.message : "Review the appointment details and try again."));
  }
  redirect("/appointments");
}

async function signOut() {
  "use server";
  (await cookies()).delete("staff");
  redirect("/");
}

export default async function Appointments({searchParams}: {searchParams:Promise<{error?:string}>}) {
  const ticket = (await cookies()).get("staff")?.value;
  if(!release02Features().FIELD_COPILOT) notFound();
  const actor = await staffFromTicket(ticket,true);
  if(!actor) redirect("/");
  if(actor.role === "ANALYST") notFound();
  const {rows,staff,role} = await staffAppointments(actor.id);
  const {error} = await searchParams;
  const content = <main className="borrower-workspace">
    <h1>Appointments</h1>
    {role === "FIELD_EXECUTIVE" && <form action={signOut}><Button variant="outline">Sign out</Button></form>}
    {error && <p role="alert">{error}</p>}
    {!rows.length && <p>No appointments to show.</p>}
    {rows.map(visit => {
      const open = ["REQUESTED","SCHEDULED","IN_PROGRESS"].includes(visit.status);
      const schedule = role === "ADMIN" && ["REQUESTED","SCHEDULED"].includes(visit.status);
      const assigned = role === "FIELD_EXECUTIVE";
      const defaultStart = visit.starts_at ?? visit.preferred_at;
      const defaultEnd = visit.ends_at ?? new Date(new Date(defaultStart).getTime()+60*60_000);
      return <section className="workspace-panel" key={visit.id}>
        <h2>{visit.business}</h2>
        <p>{visit.kind === "VISIT" ? "Field visit" : "Callback"} · <StatusBadge value={visit.status}/></p>
        <p>Preferred {meetingTime(visit.preferred_at)}</p>
        {visit.starts_at && <p>Scheduled {meetingTime(visit.starts_at)} to {meetingTime(visit.ends_at)}</p>}
        <h3>Briefing</h3>
        <p>{visit.borrower_note}</p>
        <p>{visit.briefing?.category ?? "Business activity not confirmed"}</p>
        <p>Funding purpose: {visit.briefing?.funding_purpose ?? "Not confirmed"}</p>
        <p>Requested amount: {visit.briefing?.requested_amount ? "INR "+visit.briefing.requested_amount : "Not confirmed"}</p>
        <p>Processed documents: {visit.processed_documents}</p>
        {visit.readiness && <details>
          <summary>Application progress</summary>
          {visit.readiness.next && <p>{visit.readiness.next.question}</p>}
          <ApplicationReadiness readiness={visit.readiness}/>
          <p>{visit.prior_diy_voice === true ? "The borrower allowed transcription for a previous answer." :
            visit.prior_diy_voice === false ? "The most recent DIY recording permission was withdrawn." :
            "No DIY recording permission is on file."} Ask separately before recording this visit.</p>
        </details>}
        {visit.notes?.map((note: { id:string; body:string; at:string }) => (
          <p key={note.id}><strong>{meetingTime(note.at)}</strong> · {note.body}</p>
        ))}
        {schedule && (staff.length ? <form action={apply}>
          <AppointmentInputs id={visit.id} version={visit.version} />
          <label>Field executive<select name="assignee" required defaultValue={visit.assignee_id ?? ""}>
            <option value="" disabled>Choose an executive</option>
            {staff.map(person => <option value={person.id} key={person.id}>{person.name}</option>)}
          </select></label>
          <label>Start (IST)<input type="datetime-local" name="start" required defaultValue={indiaLocal(defaultStart)} /></label>
          <label>End (IST)<input type="datetime-local" name="end" required defaultValue={indiaLocal(defaultEnd)} /></label>
          <Button name="action" value="SCHEDULE">{visit.status==="SCHEDULED"?"Reschedule":"Schedule appointment"}</Button>
        </form> : <p>No active field executive is available to assign.</p>)}
        {open && (role === "ADMIN" || visit.status !== "REQUESTED") && <form action={apply}>
          <AppointmentInputs id={visit.id} version={visit.version} />
          <label>{role === "ADMIN" ? "Cancellation reason" : "Visit note"}<textarea name="note" required minLength={10} maxLength={2000} /></label>
          <div className="voice-actions">
            {role === "ADMIN" && <Button variant="outline" name="action" value="CANCEL">Cancel appointment</Button>}
            {assigned && visit.status==="SCHEDULED" && <Button name="action" value="START">Start appointment</Button>}
            {assigned && visit.status==="IN_PROGRESS" && <>
              <Button name="action" value="NOTE">Save note</Button>
              <Button variant="outline" name="action" value="COMPLETE">Complete appointment</Button>
            </>}
          </div>
        </form>}
      </section>;
    })}
  </main>;
  return role === "ADMIN" ? <AppShell>{content}</AppShell> : <PublicShell>{content}</PublicShell>;
}

function AppointmentInputs({id,version}:{id:string;version:number}) {
  return <>
    <input type="hidden" name="id" value={id} />
    <input type="hidden" name="version" value={version} />
    <input type="hidden" name="requestId" value={crypto.randomUUID()} />
  </>;
}
