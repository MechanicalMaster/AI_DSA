import { ZodError } from "zod";
import { ExtractionUnavailable } from "../../adapters/extraction";
export function extractionDiagnostic(error:unknown) {
 const message=error instanceof Error?error.message:"";
 if(message==="Composite classification requires review")return {code:"COMPOSITE_REVIEW",message:"The PDF contains pages that could not be assigned confidently. Review the source or upload the sections separately."};
 if(error instanceof ExtractionUnavailable)return {code:"PROVIDER_UNAVAILABLE",message:"The extraction provider is unavailable. Check model access and configuration before retrying."};
 if(message==="Document entity needs review")return {code:"ENTITY_MISMATCH",message:"The business named in this document does not match the application business. Check the profile and source PDF; retrying unchanged inputs will not resolve this."};
 if(message==="Document entity unsupported by source")return {code:"SOURCE_EVIDENCE_INVALID",message:"The extracted document identity could not be verified in the source. Analyst review is required."};
 if(message==="Confirmed GSTIN mismatch")return {code:"GSTIN_MISMATCH",message:"The GSTIN in the source report differs from the selected business GST registration. Select the correct registration or supply its report."};
 if(message==="GST Entity Profile needs review")return {code:"GST_IDENTITY_MISMATCH",message:"The GST Entity Profile does not match the independently confirmed business name and GSTIN. Verify both before retrying."};
 if(error instanceof ZodError)return {code:"SCHEMA_INVALID",message:"The model response did not match the required extraction structure. No extracted facts were saved."};
 if(/source evidence|Unsupported|source page|supplier row|supplier rank|Month missing|Fiscal period/i.test(message))return {code:"SOURCE_EVIDENCE_INVALID",message:"Extracted values could not be verified against the source pages. Review the searchable PDF and retry only after checking the source."};
 if(/bank|transaction|balance|statement|credit|debit/i.test(message))return {code:"BANK_RECONCILIATION_FAILED",message:"The transcribed bank transactions or balances did not reconcile with the statement. Review the complete source statement."};
 if(message==="Integrity mismatch")return {code:"INTEGRITY_MISMATCH",message:"The stored document hash does not match the uploaded file. Ask the administrator to check private storage."};
 if(/Incomplete|GST|Conflicting|duplicate field|decimal/i.test(message))return {code:"SOURCE_VALIDATION_FAILED",message:"The document summary is incomplete, conflicting or outside the required source format. Check the source and required periods."};
 return {code:"EXTRACTION_FAILED",message:"Extraction failed before validated facts could be saved. Check the document and model configuration; the precise legacy/provider cause is unavailable."};
}
