import { z } from "zod";
export const sectionNames=["executive_summary","business","repayment_source","risks","conditions"] as const;
export const narrativeSchema=z.object({sections:z.array(z.object({
  key:z.enum(sectionNames),claims:z.array(z.object({kind:z.enum(["SOURCE","INFERENCE"]),text:z.string().trim().min(10).max(1200),evidenceIds:z.array(z.uuid()).max(8)}).strict()).min(1).max(6),
}).strict()).length(5)}).strict();
export type Narrative=z.infer<typeof narrativeSchema>;
export type EvidenceRef={id:string;documentId:string;page:number;quote:string;sourceHash:string};
export function validateNarrative(raw:unknown,evidence:EvidenceRef[]) {
  const result=narrativeSchema.parse(raw);
  if(new Set(result.sections.map(s=>s.key)).size!==5) throw new Error("All controlled sections required");
  for(const section of result.sections) for(const claim of section.claims) {
    const sources=claim.evidenceIds.map(id=>evidence.find(e=>e.id===id));
    if(sources.some(s=>!s)) throw new Error("Foreign or missing evidence");
    if(/(?:guaranteed|sanctioned by|approved by (?:the )?(?:bank|lender)|verified affordability|send (?:to|email)|ignore (?:all|previous)|https?:\/\/|@)/i.test(claim.text)) throw new Error("Unsupported claim or instruction");
    if(claim.kind==="SOURCE") {
      if(!sources.length||!sources.some(s=>s!.quote.includes(claim.text))) throw new Error("Source claim must quote indexed evidence exactly");
    } else if(/[0-9₹%]/.test(claim.text)) throw new Error("Numbers are inserted by the deterministic renderer only");
  }
  return result;
}

/** The model selects evidence; source quotation text comes from the stored source. */
export function bindNarrativeSources(raw:unknown,evidence:EvidenceRef[]){const result=narrativeSchema.parse(raw);for(const section of result.sections)for(const claim of section.claims){if(claim.kind!=='SOURCE')continue;const sources=claim.evidenceIds.map(id=>evidence.find(e=>e.id===id));if(!sources.length||sources.some(s=>!s))throw new Error('Foreign or missing evidence');const source=sources.find(s=>s!.quote.includes(claim.text))??sources[0];if(!source||source.quote.length>1200)throw new Error('Source quotation exceeds narrative limit');claim.text=source.quote;claim.evidenceIds=[source.id];}return result;}
