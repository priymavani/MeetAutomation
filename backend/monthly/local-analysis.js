import { classify, digest } from "./analysis.js";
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
            id:
              "q" + digest([doc.id, page.page, target.length, q]).slice(0, 16),
            uncertain: true,
            question: q,
            type: url ? "url" : email ? "email" : phone ? "phone" : "text",
            required: /[*✱]\s*$/.test(q),
            source: classify(q, source),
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
      description: event.description || "",
      references: docs
        .filter((d) => d.pages.length)
        .map((d) => ({
          document: d.id,
          page: d.pages[0].page,
          topic: d.role + " · manual review",
        })),
      objective: event.instructions || event.description || "",
      tools: [],
      deliverables: [],
      restrictions: [],
      criteria: [],
      participation: [],
      nomination: [],
      conflicts: [],
      missing: [
        ...doubts,
        "Review question wording, choices, required flags, field sources and deliverables against the originals.",
      ],
    },
    forms,
  };
}
