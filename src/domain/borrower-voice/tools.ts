import { z } from "zod";
import { voiceAnswer } from "../onboarding/voice";

export const voiceFields = ["purpose", "requestedAmount", "ccStatus", "limit", "outstanding"] as const;
export const cards = ["funding", "identity", "documents", "date", "review", "consent"] as const;
export type VoiceCard = typeof cards[number];
const field = z.enum(voiceFields);
const proposal = z.object({
  field, value: z.string().trim().min(1).max(40), quote: z.string().trim().min(1).max(150),
}).strict();
const proposalTool = z.object({ facts: z.array(proposal).min(1).max(5) }).strict();
export const cardTool = z.object({ card: z.enum(cards) }).strict();

export const realtimeTools = [
  { type: "function", name: "application_context", description: "Read the current saved funding, existing draft, outstanding requirements and document status.", parameters: {
    type: "object", properties: {}, additionalProperties: false,
  } },
  { type: "function", name: "propose_funding", description: "Draft all funding details explicitly stated in the latest borrower utterance, including explicit corrections. Quote the exact relevant words for each fact. For money, quote only the full amount phrase plus currency and scale as spoken. Never infer missing facts.", parameters: {
    type: "object", properties: { facts: { type: "array", minItems: 1, maxItems: 5, items: {
      type: "object", properties: {
        field: { type: "string", enum: voiceFields },
        value: { type: "string", description: "Purpose: Inventory, Working capital, Equipment, Other. Cash credit status: NONE, EXISTING, UNKNOWN. For amounts give the spoken amount verbatim, including lakh or crore." },
        quote: { type: "string", description: "Exact borrower words supporting this proposal, copied from the latest utterance only." },
      }, required: ["field", "value", "quote"], additionalProperties: false,
    } } }, required: ["facts"], additionalProperties: false,
  } },
  { type: "function", name: "show_application_card", description: "Show an existing CreditOS control when relevant. funding shows the next question or attestation; identity opens the business profile; documents opens PDF upload; date opens human assistance; review opens final review; consent opens available credit-history permissions. These cards never take actions automatically.", parameters: {
    type: "object", properties: { card: { type: "string", enum: cards } }, required: ["card"], additionalProperties: false,
  } },
] as const;

function ground(text: string) {
  const clean = text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
  return clean.replace(/(?:स्टॉक|इन्वेंट्री|इन्वेंटरी)/gu, "stock")
    .replace(/(?:कैश क्रेडिट|cash credit)(?: (?:की )?(?:सुविधा|facility))?/gu, "cash credit")
    .replace(/(?:नहीं|नही)/gu, "नहीं");
}

export function groundedProposals(raw: unknown, transcript: string) {
  const input = proposalTool.parse(raw);
  const statement = ` ${ground(transcript)} `;
  const accepted: Array<{ field: typeof voiceFields[number]; value: string }> = [];
  const rejected: string[] = [];
  const seen = new Set<string>();
  for (const result of input.facts) {
    const { field, quote } = result;
    if (seen.has(field)) throw new Error("Return one proposal for each field.");
    seen.add(field);
    const exact = ground(quote) && statement.includes(` ${ground(quote)} `);
    let value = result.value;
    if (field === "purpose" || field === "ccStatus") {
      const allowed = field === "purpose" ? ["Inventory", "Working capital", "Equipment", "Other"] : ["NONE", "EXISTING", "UNKNOWN"];
      if (!exact || !allowed.includes(value)) {
        rejected.push(field);
        continue;
      }
    } else {
      const amountField = { requestedAmount: "requested_amount", limit: "cc_limit", outstanding: "cc_outstanding" } as const;
      const key = amountField[field];
      const spoken = voiceAnswer(key, quote);
      // Native audio tokens and the transcription model can represent the
      // same amount as words or digits. Compare canonical, complete amounts.
      const phrases = [...transcript.matchAll(/(?:[\p{L}\p{M}\p{N}.,-]+ +){1,2}(?:lakhs?|लाख|crores?|karod|करोड़)(?![\p{L}\p{M}])/giu)]
        .flatMap(match => {
          const parts = match[0].trim().split(/ +/);
          return [match[0], parts.slice(-2).join(" ")];
        });
      const matchingAmount = phrases.some(phrase => {
        const candidate = voiceAnswer(key, phrase);
        return candidate.valid && candidate.value === spoken.value;
      });
      if (!spoken.valid || !(exact || matchingAmount)) {
        rejected.push(field);
        continue;
      }
      value = spoken.value;
    }
    accepted.push({ field, value });
  }
  return { accepted, rejected };
}
