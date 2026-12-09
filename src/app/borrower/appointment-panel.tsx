"use client";

import { useEffect,useState,type FormEvent } from "react";
import { Button } from "../../components/ui/button";
import { meetingTime } from "../../domain/meetings/time";

type Appointment = {
  id:string; kind:"CALLBACK"|"VISIT"; status:string;
  preferred_at:string; starts_at:string|null; ends_at:string|null;
};

export function AppointmentPanel({ id }: { id:string }) {
  const url = "/api/borrower/applications/"+id+"/appointments";
  const [rows,setRows] = useState<Appointment[]>();
  const [status,setStatus] = useState("");
  const [busy,setBusy] = useState(false);

  async function load() {
    const response = await fetch(url);
    const body = await response.json();
    if (!response.ok) throw Error(body.error?.message ?? "Unable to load appointments.");
    setRows(body.data);
  }

  useEffect(() => {
    void load().catch(() => setStatus("Unable to load appointments. Refresh to try again."));
  },[url]);

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setStatus("");
    try {
      const response = await fetch(url,{ method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({
        requestId:crypto.randomUUID(),kind:form.get("kind"),preferred:form.get("preferred"),note:form.get("note"),
      }) });
      const body = await response.json();
      if (!response.ok) throw Error(body.error?.message ?? "Unable to request an appointment.");
      await load();
      setStatus("Request received. Check here for a scheduled time.");
    } catch(error) {
      setStatus(error instanceof Error ? error.message : "Unable to request an appointment.");
    } finally { setBusy(false); }
  }

  const hasOpen = rows?.some(row => ["REQUESTED","SCHEDULED","IN_PROGRESS"].includes(row.status));
  return <section className="journey-panel" aria-labelledby="borrower-appointments">
    <h2 id="borrower-appointments">Appointments</h2>
    <p>Request a callback or a field visit. Our team will schedule a time.</p>
    {rows?.map(row => <p key={row.id}>{row.kind==="VISIT"?"Field visit":"Callback"} · {row.status.toLowerCase().replaceAll("_"," ")}
      {" · "}{row.starts_at ? meetingTime(row.starts_at) : "Preferred "+meetingTime(row.preferred_at)}</p>)}
    {rows && !hasOpen && <form onSubmit={submit}>
      <label>Appointment type<select name="kind"><option value="VISIT">Field visit</option><option value="CALLBACK">Callback</option></select></label>
      <label>Preferred date and time (IST)<input name="preferred" type="datetime-local" required /></label>
      <label>What would you like to discuss?<textarea name="note" required minLength={10} maxLength={2000}/></label>
      <Button disabled={busy}>{busy?"Requesting…":"Request appointment"}</Button>
    </form>}
    <Button type="button" variant="outline" onClick={() => void load().catch(() => setStatus("Unable to load appointments."))}>
      Refresh appointments
    </Button>
    <p role="status">{status}</p>
  </section>;
}
