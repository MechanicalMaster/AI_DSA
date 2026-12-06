import { z } from "zod";
export const dialogueVersion = "interest-web-v1";
export type Language = "en" | "hi";
export type Dialogue = {
  stage: string;
  language: Language;
  record_consent: boolean;
  candidate_email: string | null;
  confirmed_email: string | null;
  invite_consent: boolean;
  callback_at: string | null;
  disposition: string | null;
};
const lines: Record<string, [string, string]> = {
  PERMISSION: [
    "Hello, I am the CreditOS AI assistant for this synthetic DSA demo. May I discuss your interest in a secure application link? Say yes or no. I will never ask for an OTP or banking credentials.",
    "नमस्ते, मैं इस काल्पनिक DSA डेमो की CreditOS AI सहायक हूँ। क्या मैं सुरक्षित आवेदन लिंक में आपकी रुचि के बारे में बात कर सकती हूँ? हाँ या नहीं कहें। मैं OTP या बैंक पासवर्ड नहीं माँगूँगी।",
  ],
  RECORD_PERMISSION: [
    "May we save a transcript of this demo conversation? Say yes or no. You may continue without saving a transcript.",
    "क्या हम इस डेमो बातचीत का लिखित विवरण सुरक्षित रख सकते हैं? हाँ या नहीं कहें। बिना विवरण सुरक्षित किए भी आगे बढ़ सकते हैं।",
  ],
  INTEREST: [
    "Are you interested in receiving a secure application invitation? You can also request a callback or opt out.",
    "क्या आप सुरक्षित आवेदन का आमंत्रण पाना चाहते हैं? आप बाद में बात करने के लिए समय बता सकते हैं या आगे संपर्क से मना कर सकते हैं।",
  ],
  EMAIL: [
    "Please say your approved test email address, using at and dot if needed.",
    "कृपया अपना स्वीकृत टेस्ट ईमेल पता बताएं। एट और डॉट बोल सकते हैं।",
  ],
  EMAIL_CONFIRM: [
    "Is this the correct email address? Say yes or no.",
    "क्या यह ईमेल पता सही है? हाँ या नहीं कहें।",
  ],
  INVITE_CONSENT: [
    "Do you explicitly consent to one secure application invitation at this confirmed email? Say yes or no. This is not a lending decision.",
    "क्या आप इस पुष्टि किए ईमेल पर एक सुरक्षित आवेदन आमंत्रण भेजने की स्पष्ट अनुमति देते हैं? हाँ या नहीं कहें। यह ऋण स्वीकृति नहीं है।",
  ],
  CALLBACK_TIME: [
    "Please give a callback date and time as YYYY-MM-DD HH:MM, India time. It is a manual request, not a booked call.",
    "कृपया बाद में बात करने की तारीख और समय YYYY-MM-DD HH:MM, भारत समय में बताएं। यह केवल मैन्युअल अनुरोध है, बुक की गई कॉल नहीं।",
  ],
  DONE: [
    "Thank you. Your preference has been recorded. You may end this demo conversation.",
    "धन्यवाद। आपकी पसंद दर्ज कर ली गई है। अब आप डेमो बातचीत समाप्त कर सकते हैं।",
  ],
};
export function prompt(d: Dialogue) {
  return (
    (d.stage === "EMAIL_CONFIRM" ? `${d.candidate_email}. ` : "") +
    (lines[d.stage] ?? lines.DONE)[d.language === "hi" ? 1 : 0]
  );
}
export function advance(
  current: Dialogue,
  text: string,
  now = new Date(),
): Dialogue {
  const d = { ...current },
    s = text.normalize("NFKC").trim().toLowerCase();
  const yes =
      /^(yes|yes please|yes i agree|i agree|हाँ|हां|जी|जी हाँ|जी हां|haan|han)[.!।]*$/u.test(
        s,
      ),
    no = /^(no|no thanks|नहीं|नही|nahin|nahi)[.!।]*$/u.test(s);
  const finish = (disposition: string) => ({
    ...d,
    stage: "DONE",
    disposition,
  });
  if (d.stage === "DONE") return d;
  if (/stop recording|do not save|don.t save|रिकॉर्ड मत|रिकॉर्डिंग बंद/u.test(s))
    return {
      ...d,
      record_consent: false,
      stage: d.stage === "RECORD_PERMISSION" ? "INTEREST" : d.stage,
    };
  if (
    /^(stop|रुको)[.!।]*$|\b(opt out|do not call|don't call|stop calling|unsubscribe)\b|संपर्क मत|फोन मत|कॉल मत|बंद करो/u.test(
      s,
    )
  )
    return finish("OPTED_OUT");
  if (/wrong number|गलत नंबर/u.test(s)) return finish("WRONG_NUMBER");
  if (/^(hindi|हिंदी|हिन्दी)$/u.test(s)) return { ...d, language: "hi" };
  if (/^(english|अंग्रेजी|अंग्रेज़ी)$/u.test(s)) return { ...d, language: "en" };
  if (/not interested|रुचि नहीं/u.test(s)) return finish("NOT_INTERESTED");
  if (d.stage === "PERMISSION")
    return yes
      ? { ...d, stage: "RECORD_PERMISSION" }
      : no
        ? finish("NOT_INTERESTED")
        : d;
  if (d.stage === "RECORD_PERMISSION")
    return yes || no ? { ...d, record_consent: yes, stage: "INTEREST" } : d;
  if (d.stage === "INTEREST") {
    if (/callback|call later|बाद में/u.test(s))
      return { ...d, stage: "CALLBACK_TIME" };
    return yes ? { ...d, stage: "EMAIL" } : no ? finish("NOT_INTERESTED") : d;
  }
  if (d.stage === "EMAIL") {
    const email = s
      .replace(/\s+(at|एट)\s+/gu, "@")
      .replace(/\s+(dot|डॉट)\s+/gu, ".")
      .replaceAll(" ", "");
    return z.email().safeParse(email).success
      ? { ...d, candidate_email: email, stage: "EMAIL_CONFIRM" }
      : d;
  }
  if (d.stage === "EMAIL_CONFIRM")
    return yes
      ? { ...d, confirmed_email: d.candidate_email, stage: "INVITE_CONSENT" }
      : no
        ? { ...d, candidate_email: null, stage: "EMAIL" }
        : d;
  if (d.stage === "INVITE_CONSENT")
    return yes
      ? { ...finish("INTERESTED"), invite_consent: true }
      : no
        ? finish("NOT_INTERESTED")
        : d;
  if (d.stage === "CALLBACK_TIME") {
    const match = /^(20\d\d-\d\d-\d\d)[ t](\d\d:\d\d)$/.exec(s);
    if (!match) return d;
    const date = new Date(match[1] + "T" + match[2] + ":00+05:30");
    if (
      !Number.isFinite(date.getTime()) ||
      date <= now ||
      date.getTime() > now.getTime() + 90 * 86400000
    )
      return d;
    // Reject JS date rollover, not just unparsable timestamps.
    if (
      new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(date) !== match[1]
    )
      return d;
    return { ...finish("CALLBACK_REQUESTED"), callback_at: date.toISOString() };
  }
  return d;
}
export function faq(text: string, language: Language): string | null {
  const hi = language === "hi";
  if (
    /rate|interest rate|eligib|approved|guarantee|ब्याज|स्वीकृत|गारंटी/i.test(text)
  )
    return hi
      ? "यह केवल रुचि और आमंत्रण का डेमो है। दर, पात्रता या ऋण की गारंटी नहीं दी जाती।"
      : "This demo records interest and invitation permission only. No rate, eligibility or loan approval is promised.";
  if (/otp|password|credentials|ओटीपी|पासवर्ड/i.test(text))
    return hi
      ? "फोन पर OTP या बैंक पासवर्ड कभी साझा न करें।"
      : "Never share an OTP or banking password by voice.";
  if (/who|what is|कौन|क्या है/i.test(text))
    return hi
      ? "मैं CreditOS की AI सहायक हूँ। यह काल्पनिक DSA आवेदन डेमो है।"
      : "I am the CreditOS AI assistant for a synthetic DSA application demo.";
  return null;
}
