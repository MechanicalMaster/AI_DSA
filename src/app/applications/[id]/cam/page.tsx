import { cookies } from "next/headers";
import { notFound,redirect } from "next/navigation";
import { staffFromTicket } from "../../../../server/staff";
import { visibleCase } from "../../../../domain/applications/cases";
import { jobConnection } from "../../../../workflows/document-jobs";
import { creditReadiness } from "../../../../domain/credit/gates";
import { Command } from "./controls";
export default async function Cam({params}:{params:Promise<{id:string}>}) {
 const staff=await staffFromTicket((await cookies()).get("staff")?.value);if(!staff)redirect("/");
 const app=await visibleCase(staff.id,(await params).id);if(!app)notFound();
 const db=await jobConnection();
 try {
  const cams=(await db.query("SELECT * FROM cams WHERE application_id=$1 ORDER BY revision DESC",[app.id])).rows;
  const cam=cams.find(c=>c.id===app.current_cam_id);
  const approvals=(await db.query("SELECT * FROM approvals WHERE application_id=$1 ORDER BY created_at DESC",[app.id])).rows;
  const credit=approvals.find(a=>a.kind==="CREDIT"&&a.status==="ACTIVE"&&a.input_version===app.material_version);
  const consent=(await db.query("SELECT * FROM consents WHERE application_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1",[app.id])).rows[0];
  const evaluation=(await db.query("SELECT id FROM evaluations WHERE analysis_id=$1 ORDER BY created_at DESC LIMIT 1",[app.current_analysis_id])).rows[0];
  const jobs=(await db.query("SELECT status,last_error FROM jobs WHERE type='cam.generate' AND payload->>'applicationId'=$1 ORDER BY created_at DESC LIMIT 1",[app.id])).rows;
  const analyst=staff.role==="ANALYST"&&app.analyst_id===staff.id;
  const blockers=analyst&&app.current_analysis_id&&!credit?await creditReadiness(staff.id,app.id,app.current_analysis_id,app.version):[];
  return <main style={{maxWidth:1100,margin:"32px auto",padding:24,fontFamily:"system-ui",lineHeight:1.6}}>
   <a href={"/applications/"+app.id}>Application detail</a><h1>CAM review and submission</h1><p>{app.borrowers.display_name} · {app.state}</p>
   <p>SYNTHETIC DEMO. Independent lender review required. Replay is not live model or mailbox evidence.</p>
   <p><a href={"/applications/"+app.id+"/credit"}>Credit evidence and queries</a> · <a href={"/applications/"+app.id+"/policy"}>Policy match</a> · <a href={"/applications/"+app.id+"/cam"}>Refresh CAM</a></p>
   <h2>Credit approval</h2>{blockers.map(b=><p key={b}>{b}</p>)}
   {credit?<p>Current credit approval: {credit.id}</p>:analyst&&app.current_analysis_id&&evaluation&&<Command path={"/api/applications/"+app.id+"/credit-approve"} body={{analysisId:app.current_analysis_id,evaluationId:evaluation.id,expectedVersion:app.version}} label="Approve current credit snapshot" fields={[{key:"repaymentReview",label:"Repayment timing, recovery source and proposed cost review",multiline:true}]}/>}
   <h2>Sharing consent</h2><p>{consent?.value?"Sharing consent recorded":"Sharing consent missing or revoked"}. Analyst attestation records evidence reviewed outside this staff screen.</p>
   {analyst&&app.state!=="SUBMITTED"&&<Command path={"/api/applications/"+app.id+"/share-consent"} body={{expectedVersion:app.version}} label="Record sharing consent decision" fields={[{key:"value",label:"I verified explicit consent to share this synthetic CAM with the approved test mailbox",checkbox:true},{key:"note",label:"Consent source and scope reviewed",multiline:true}]}/>}
   <h2>Draft and revisions</h2>{jobs.map((j,i)=><p role="status" key={i}>Generation: {j.status} {j.last_error}</p>)}
   {analyst&&credit&&["CREDIT_APPROVED","CAM_DRAFT","CAM_APPROVED"].includes(app.state)&&<Command path={"/api/applications/"+app.id+"/cam"} body={{expectedVersion:app.version,creditApprovalId:credit.id}} label="Generate CAM draft"/>}
   {cam&&<><h3>Current revision {cam.revision} · {cam.mode}</h3><p>SHA256 {cam.sha256}</p>
    <p><a href={"/api/cams/"+cam.id+"/view"}>Download current CAM PDF</a></p><iframe title="Current CAM preview" src={"/api/cams/"+cam.id+"/view"} style={{width:"100%",height:650,border:"1px solid #ccd"}}/>
    {analyst&&credit&&["CAM_DRAFT","CAM_APPROVED"].includes(app.state)&&<><p>Source claims must quote indexed evidence exactly. Other text is labelled inference; financial numbers come from the renderer. Saving creates an immutable new revision and requires approval again.</p>
     <Command path={"/api/cams/"+cam.id} body={{expectedVersion:app.version,creditApprovalId:credit.id}} label="Save narrative as new revision" fields={[{key:"sections",label:"Structured narrative sections",value:JSON.stringify(cam.sections_json,null,2),multiline:true}]}/>
     {app.state==="CAM_DRAFT"&&consent?.value&&<Command path={"/api/cams/"+cam.id+"/approve"} body={{expectedVersion:app.version,sha256:cam.sha256,consentId:consent.id}} label="Approve exact CAM revision"/>}
    </>}
   </>}
   <h2>Revision history</h2>{cams.map(c=><p key={c.id}>v{c.revision} · {c.mode} · <a href={"/api/cams/"+c.id+"/view"}>PDF</a> · {c.sha256}</p>)}
  </main>;
 }finally{await db.end();}
}
