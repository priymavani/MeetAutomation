import { field } from "./domain.js";
export function localAnalysis(event, docs) {
  const forms = { pre: [], feedback: [], nomination: [] };
  const doubts = [];
  for (const doc of docs) {
    const target = forms[doc.role];
    if (!target) continue;
    for (const page of doc.pages) {
      for (const raw of page.text.split(/\r?\n/)) {
        const q = raw.trim();
        if (q.length < 4 || q.length > 460 || !/[?*✱]\s*$/.test(q)) continue;
        const email = /e-?mail|gmail/i.test(q),
          phone = /phone|mobile/i.test(q),
          name = /^(?:your |full |participant )*name\b/i.test(q),
          url = /\blink\b|URL/i.test(q),
          amb = /ambassador|\bGSA\b/i.test(q);
        const source = amb
          ? "AMBASSADOR_PROFILE"
          : (name || email || phone) && doc.role !== "nomination"
            ? "PARTICIPANT_PROFILE"
            : doc.role === "nomination"
              ? "ADMINISTRATOR_INPUT"
              : "PARTICIPANT_CONFIRMED_FEEDBACK";
        target.push(
          field.parse({
            id: "q" + (target.length + 1),
            question: q,
            type: url ? "url" : email ? "email" : phone ? "phone" : "text",
            required: /[*✱]\s*$/.test(q),
            source,
            mapping: email ? "email" : phone ? "phone" : name ? "name" : "",
            document: doc.id,
            page: page.page,
            confidence: Math.min(0.65, page.confidence),
          }),
        );
      }
    }
    if (!target.length) doubts.push("Review all questions in " + doc.file.name);
  }
  return {
    requirements: {
      theme: event.name,
      objective: event.instructions || event.description,
      tools: [],
      deliverables: [],
      restrictions: [],
      criteria: [],
      participation: [],
      nomination: [],
      conflicts: [
        ...doubts,
        "Review question wording, choices, required flags, field sources and deliverables against the originals.",
      ],
    },
    forms,
  };
}
