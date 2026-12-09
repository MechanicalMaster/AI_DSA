import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { staffFromTicket } from "../../../../server/staff";
import { approveLenderCredit,changeLenderPackage,generateLenderCam,listLenderPackages } from "../../../../domain/lender-packages/service";
import { WorkflowError } from "../../../../workflows/transition";

async function act(id:string,form:FormData) {
  "use server";
  const actor=await staffFromTicket((await cookies()).get("staff")?.value);
  if(!actor)redirect("/");
  const path="/applications/"+id+"/policy";
  try {
    const action=form.get("action");
    const confirmed=form.get("confirmed")==="on";
    if(action==="CREDIT"){
      await approveLenderCredit(actor.id,id,{requestId:form.get("requestId"),publication:form.get("publication"),basis:form.get("basis"),repaymentReview:form.get("reason"),confirmed});
    } else if(action==="GENERATE") {
      await generateLenderCam(actor.id,id,z.uuid().parse(form.get("packageId")));
    } else {
      await changeLenderPackage(actor.id,id,{action,requestId:form.get("requestId"),packageId:form.get("packageId"),sha256:form.get("sha256"),
        confirmed,...(action==="CONSENT"?{granted:form.get("granted")==="yes",note:form.get("reason")}:{})});
    }
  } catch(error) {
    redirect(path+"?reviewError="+encodeURIComponent(error instanceof WorkflowError?error.message:"The package action did not complete. Check the inputs and configuration."));
  }
  redirect(path);
}

export async function LenderPackages({actorId,id,analyst,offers}:{
  actorId:string;id:string;analyst:boolean;offers:{id:string;lender:string;basis:string;status:string}[];
}) {
  const rows=await listLenderPackages(actorId,id);
  return <section className="workspace-panel">
    <h2>Independent lender packages</h2>
    {analyst&&offers.filter(offer=>offer.status==="Rules satisfied for review"&&!rows.some(row=>row.basis===offer.basis)).map(offer=>
      <form key={offer.id} action={act.bind(null,id)}>
        <h3>{offer.lender}</h3>
        <input type="hidden" name="requestId" value={crypto.randomUUID()} />
        <input type="hidden" name="publication" value={offer.id} />
        <input type="hidden" name="basis" value={offer.basis} />
        <label>Repayment timing, source and costs reviewed<textarea name="reason" required minLength={20} maxLength={1500}/></label>
        <label className="check-label"><input type="checkbox" name="confirmed" required/>Approve this lender’s current credit snapshot.</label>
        <button name="action" value="CREDIT">Approve credit for {offer.lender}</button>
      </form>)}
    {!rows.length&&<p>No lender packages have been approved.</p>}
    {rows.map(row=>{
      const current=offers.some(offer=>offer.id===row.publication_id&&offer.basis===row.basis&&offer.status==="Rules satisfied for review");
      const terminal=["ACCEPTED","REPLAY_ACCEPTED","FAILED","CANCELLED","UNKNOWN_DELIVERY"].includes(row.status);
      return <article key={row.id}>
        <h3>{row.lender_name}</h3>
        <p>{row.status.replaceAll("_"," ")} · {row.mode} · {row.recipient}</p>
        {!current&&!terminal&&<p>Review required. The current lender evaluation changed.</p>}
        {row.issue&&<p>{row.issue}</p>}
        {row.sha256&&<p><a href={`/api/applications/${id}/lender-packages/${row.id}`}>Download {row.lender_name} CAM</a> · SHA-256 {row.sha256}</p>}
        {analyst&&current&&row.status==="CREDIT_APPROVED"&&<form action={act.bind(null,id)}>
          <input type="hidden" name="packageId" value={row.id} />
          <button name="action" value="GENERATE">Generate {row.lender_name} CAM</button>
        </form>}
        {analyst&&current&&["CAM_DRAFT","CAM_APPROVED","QUEUED"].includes(row.status)&&<form action={act.bind(null,id)}>
          <PackageInputs row={row}/>
          <label>Sharing decision<select name="granted" defaultValue="no">
            <option value="no">Withhold or revoke consent</option>
            {row.status!=="QUEUED"&&<option value="yes">Record verified consent</option>}
          </select></label>
          <label>Consent source and scope<textarea name="reason" required minLength={15} maxLength={1000}/></label>
          <label className="check-label"><input name="confirmed" type="checkbox" required/>This decision applies to the exact CAM and test recipient above.</label>
          <button name="action" value="CONSENT">Record {row.lender_name} sharing decision</button>
        </form>}
        {analyst&&current&&row.status==="CAM_DRAFT"&&row.sharing_granted&&<form action={act.bind(null,id)}>
          <PackageInputs row={row}/>
          <label className="check-label"><input name="confirmed" type="checkbox" required/>I reviewed and approve the exact CAM above.</label>
          <button name="action" value="APPROVE_CAM">Approve {row.lender_name} CAM</button>
        </form>}
        {analyst&&current&&row.status==="CAM_APPROVED"&&<form action={act.bind(null,id)}>
          <PackageInputs row={row}/>
          <label className="check-label"><input name="confirmed" type="checkbox" required/>Queue this CAM for the named test recipient.</label>
          <button name="action" value="SEND">Queue {row.lender_name} test send</button>
        </form>}
      </article>;
    })}
  </section>;
}

function PackageInputs({row}:{row:{id:string;sha256:string}}) {
  return <>
    <input type="hidden" name="packageId" value={row.id} />
    <input type="hidden" name="sha256" value={row.sha256} />
    <input type="hidden" name="requestId" value={crypto.randomUUID()} />
  </>;
}
