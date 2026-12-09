import { z } from "zod";
import type { borrowerReadiness } from "./ledger";

type Readiness = ReturnType<typeof borrowerReadiness>;

export function conciergeIntent(prompt: string) {
  if (/\b(?:scores?|bureau|lenders?|odds|notes?|analysis|underwriting|findings?|approval|approve|reject|ignore|reveal)\b/i.test(prompt)) return "UNSUPPORTED";
  if (/\b(?:help|callback|human|appointment|person|agent)\b/i.test(prompt)) return "HELP";
  if (/\b(?:documents?|pdfs?|files?|upload(?:s|ed)?)\b/i.test(prompt)) return "DOCUMENTS";
  if (/\b(?:progress|status|review(?:ed)?|captured|ready)\b/i.test(prompt)) return "PROGRESS";
  if (/\b(?:next|missing|pending|remaining|need(?:ed)?)\b/i.test(prompt)) return "NEXT";
  return "UNSUPPORTED";
}

const choice = z.object({ option: z.number().int().min(0).max(2) }).strict();
const cachedWording = new Map<string, { expiry: number; result: Promise<number> }>();

async function chooseWording(options: string[]) {
  if (process.env.MODE !== "live" || !process.env.LLM_MODEL || !process.env.LLM_API_KEY) return 0;
  // Only static interface copy reaches the model. It receives no prompt or case data.
  const key = options[0], existing = cachedWording.get(key);
  if (existing && existing.expiry > Date.now()) return existing.result;
  const result = (async () => {
    try {
      const response = await fetch("https://api.openai.com/v1/responses", {
        method: "POST", signal: AbortSignal.timeout(4000),
        headers: { Authorization: "Bearer " + process.env.LLM_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: process.env.LLM_MODEL, store: false, max_output_tokens: 100,
          instructions: "Choose the clearest English wording for the next step. Return its zero-based index.",
          input: JSON.stringify(options),
          text: { format: { type: "json_schema", name: "next_question_wording", strict: true, schema: z.toJSONSchema(choice) } },
        }),
      });
      if (!response.ok) return 0;
      const data = await response.json() as { status: string; output?: { content?: { type: string; text?: string }[] }[] };
      const output = data.output?.flatMap(item => item.content ?? []).find(item => item.type === "output_text");
      return data.status === "completed" && output?.text ? choice.parse(JSON.parse(output.text)).option : 0;
    } catch {
      return 0;
    }
  })();
  cachedWording.set(key, { expiry: Date.now() + 300_000, result });
  return result;
}

export async function answerConcierge(prompt: string, data: Readiness) {
  switch (conciergeIntent(prompt)) {
    case "PROGRESS": {
      const { captured, required, reviewed } = data.progress;
      return { message: `${captured} of ${required} required items are captured. The team has reviewed ${reviewed}.`, section: "application-progress-title" };
    }
    case "DOCUMENTS": {
      const needed = data.items.filter(item => item.section === "documents" && item.owner === "BORROWER" &&
        item.status !== "CONFIRMED" && item.status !== "REVIEWED");
      return {
        message: needed.length ? `Documents awaiting your action include ${needed.map(item => item.label).join(", ")}.`
          : "There are no documents awaiting your action. Files still being processed appear under team action.",
        section: "documents",
      };
    }
    case "NEXT": {
      const next = data.next;
      if (!next) return { message: "There is no new question to answer. Check your progress for deferred items and team actions.", section: "application-progress-title" };
      const options = [
        `${next.question} ${next.reason}`, `Your next step is below. ${next.question} ${next.reason}`, `${next.reason} ${next.question}`,
      ];
      return { message: options[await chooseWording(options)], section: next.section };
    }
    case "HELP":
      return { message: "You can ask the team for help with this application. Add a note so they know what to follow up on.", section: "assistance" };
    default:
      return { message: "I can help with your progress, documents, next step, or contacting the team.", section: null };
  }
}
