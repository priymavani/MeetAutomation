import { FormTemplate } from "./models.js";

const normText = (s = "") =>
  String(s)
    .toLowerCase()
    .replace(/colour/g, "color")
    .replace(/\bascale\b/g, "a scale")
    .replace(/\bal\s+fools?\b/g, "ai tools")
    .replace(/\bal\s+tool/g, "ai tool")
    .replace(/\balmode\b/g, "ai mode")
    .replace(/\bmeta\s+al\b/g, "meta ai")
    .replace(/\bldea\b/g, "idea")
    .replace(/\bld\b/g, "id")
    .replace(/\bistyear\b/g, "1st year")
    .replace(/\bsthyear\b/g, "5th year")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export { normText };

const tokensOf = (s = "") =>
  new Set(
    normText(s)
      .split(" ")
      .filter((t) => t.length >= 2),
  );

function similarity(a, b) {
  const na = normText(a);
  const nb = normText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) {
    const ratio = Math.min(na.length, nb.length) / Math.max(na.length, nb.length);
    return Math.max(0.76, ratio);
  }
  const ta = tokensOf(na);
  const tb = tokensOf(nb);
  if (!ta.size || !tb.size) return 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common++;
  return (2 * common) / (ta.size + tb.size);
}

const f = (
  canonicalId,
  kind,
  section,
  label,
  aliases,
  fieldType,
  required,
  source,
  mapping = "",
  extra = {},
) => ({
  canonicalId,
  kind,
  section,
  label,
  aliases,
  fieldType,
  required,
  source,
  mapping,
  options: extra.options || [],
  rules: extra.rules || {},
  validation: extra.validation || {},
  toolSlot: extra.toolSlot || "",
  knownInconsistency: extra.knownInconsistency || "",
  description: extra.description || "",
  verified: true,
});

export const DEFAULT_TEMPLATE_KEY = "gsa-monthly-default";

export const DEFAULT_TEMPLATE_FIELDS = [
  // ---- Pre-survey (8 verified recurring families) ----
  f(
    "participant.name",
    "pre",
    "",
    "Full Name",
    ["Full Name", "Your Name", "Participant Name", "Student Name"],
    "SHORT_TEXT",
    true,
    "PARTICIPANT_PROFILE",
    "name",
  ),
  f(
    "participant.email",
    "pre",
    "",
    "Your Gmail ID",
    ["Your Gmail ID", "Your Gmail", "Email ID", "Email Id", "Gmail Address", "Registered Email"],
    "EMAIL",
    true,
    "PARTICIPANT_PROFILE",
    "email",
  ),
  f(
    "ambassador.gid",
    "pre",
    "",
    "Ambassador's GID",
    ["Ambassador's GID", "Ambassador GID", "GSA GID"],
    "SHORT_TEXT",
    true,
    "AMBASSADOR_PROFILE",
    "gid",
  ),
  f(
    "ambassador.email",
    "pre",
    "",
    "Ambassador's Email ID",
    ["Ambassador's Email ID", "Ambassador Email", "Ambassador's Gmail Address"],
    "EMAIL",
    true,
    "AMBASSADOR_PROFILE",
    "email",
  ),
  f(
    "survey.ai_tool_most_often",
    "pre",
    "",
    "Among the following, which AI tool do you use most often?",
    [
      "which AI tool do you use most often",
      "AI tool you use most often",
      "preferred AI tool before session",
    ],
    "RADIO",
    true,
    "PARTICIPANT_CONFIRMED_FEEDBACK",
    "",
    {
      options: [
        "Google Gemini",
        "AI Mode",
        "ChatGPT",
        "Perplexity",
        "Claude",
        "Copilot",
        "Other",
      ],
    },
  ),
  f(
    "survey.ai_frequency",
    "pre",
    "",
    "How frequently do you use AI tools?",
    ["How frequently do you use AI tools", "AI tool usage frequency"],
    "RADIO",
    true,
    "PARTICIPANT_CONFIRMED_FEEDBACK",
    "",
    {
      options: [
        "Multiple times a day",
        "Daily",
        "Once every 2-3 days",
        "Weekly",
        "Monthly",
        "Occasionally",
      ],
    },
  ),
  f(
    "survey.ai_confidence",
    "pre",
    "",
    "On a scale of 1-5, how confident are you in using AI tools?",
    [
      "how confident are you in using AI tools",
      "confidence in using AI tools",
      "On ascale of 1-5, how confident are you in using Al fools?",
    ],
    "LINEAR_SCALE",
    true,
    "PARTICIPANT_CONFIRMED_FEEDBACK",
    "",
    {
      rules: { min: 1, max: 5 },
      knownInconsistency:
        "Source wording states 1–5 while visible rendered ticks show 0–10. Verify against the live form.",
    },
  ),
  f(
    "survey.ai_perception_grid",
    "pre",
    "",
    "What's your perception of the following tools:",
    ["perception of the following tools", "tool perception grid"],
    "MULTIPLE_CHOICE_GRID",
    true,
    "PARTICIPANT_CONFIRMED_FEEDBACK",
    "",
    {
      options: [
        "Very positive",
        "Somewhat positive",
        "Somewhat negative",
        "Very negative",
        "Don't know / have not used",
      ],
      rules: {
        columns: [
          "Very positive",
          "Somewhat positive",
          "Somewhat negative",
          "Very negative",
          "Don't know / have not used",
        ],
        rows: [
          "AI Mode",
          "Gemini",
          "Claude",
          "Copilot",
          "Meta AI",
          "ChatGPT",
          "Perplexity",
        ],
      },
    },
  ),

  // ---- Feedback: A. Participant details ----
  f("participant.name", "feedback", "Your Details", "Full Name", ["Full Name", "Your Name"], "SHORT_TEXT", true, "PARTICIPANT_PROFILE", "name"),
  f("participant.email", "feedback", "Your Details", "Email Id", ["Email Id", "Email ID", "Your Gmail", "Gmail Address"], "EMAIL", true, "PARTICIPANT_PROFILE", "email"),
  f("participant.phone", "feedback", "Your Details", "Phone Number", ["Phone Number", "Mobile Number", "Contact Number"], "PHONE", true, "PARTICIPANT_PROFILE", "phone"),
  f("participant.college", "feedback", "Your Details", "College / University Name", ["College / University Name", "College Name", "University"], "SHORT_TEXT", true, "PARTICIPANT_PROFILE", "college"),
  f("participant.year", "feedback", "Your Details", "Year of Study", ["Year of Study", "Academic Year"], "RADIO", true, "PARTICIPANT_PROFILE", "year", { options: ["1st year", "2nd year", "3rd year", "4th year", "5th year"] }),
  f("participant.branch", "feedback", "Your Details", "Branch / Major", ["Branch / Major", "Department", "Major"], "SHORT_TEXT", true, "PARTICIPANT_PROFILE", "department"),
  f("participant.state", "feedback", "Your Details", "Select State", ["Select State", "State"], "DROPDOWN", true, "PARTICIPANT_PROFILE", "state"),
  f("participant.city", "feedback", "Your Details", "City", ["City", "Town"], "SHORT_TEXT", true, "PARTICIPANT_PROFILE", "city"),

  // ---- Feedback: B. Ambassador details ----
  f("ambassador.name", "feedback", "Ambassador Details", "Ambassador Name", ["Ambassador Name", "Ambassador's Name", "Full Name"], "SHORT_TEXT", true, "AMBASSADOR_PROFILE", "name"),
  f("ambassador.email", "feedback", "Ambassador Details", "Ambassador's Gmail Address", ["Ambassador's Gmail Address", "Ambassador Email", "Ambassador's Email ID"], "EMAIL", true, "AMBASSADOR_PROFILE", "email"),
  f("ambassador.gid", "feedback", "Ambassador Details", "Ambassador's GID", ["Ambassador's GID", "Ambassador GID", "GID"], "SHORT_TEXT", true, "AMBASSADOR_PROFILE", "gid"),

  // ---- Feedback: C. Build reflections ----
  f("reflection.win", "feedback", "Build Reflections", "The Win", ["The Win", "5 The Win"], "PARAGRAPH", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", { description: "One thing that came together beautifully." }),
  f("reflection.friction", "feedback", "Build Reflections", "The Friction", ["The Friction", "4 The Friction"], "PARAGRAPH", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", { description: "One moment where you had to push through." }),
  f("reflection.idea", "feedback", "Build Reflections", "The Idea", ["The Idea", "The ldea"], "PARAGRAPH", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", { description: "One thing you'd love to see improved in the next build." }),

  // ---- Feedback: D. Tool usage ----
  f("tools.used_tonight", "feedback", "Tools", "Tools You Used Tonight", ["Tools You Used Tonight", "Tools Used"], "CHECKBOX", true, "PARTICIPANT_CONFIRMED_FEEDBACK"),
  f("tools.usage_details", "feedback", "Tools", "How did you use above mentioned tools?", ["How did you use above mentioned tools?", "How did you use the tools?"], "PARAGRAPH", false, "PARTICIPANT_CONFIRMED_FEEDBACK"),

  // ---- Feedback: E. Product deep dive (tool-agnostic slots) ----
  f("product.primary.prior_use", "feedback", "Deep Dive", "Had you used the primary creative tool before this session?", ["Had you used Nano Banana before this session?", "Had you used * before this session?"], "RADIO", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", { toolSlot: "primary_tool" }),
  f("product.secondary.prior_use", "feedback", "Deep Dive", "Had you used the secondary creative tool before this session?", ["Had you used Lyria before this session?"], "RADIO", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", { toolSlot: "secondary_tool" }),
  f("product.primary.first_usability", "feedback", "Deep Dive", "How usable was your first primary tool output?", ["How usable was your first Nano Banana output?", "How usable was your first output?"], "LINEAR_SCALE", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", { toolSlot: "primary_tool" }),
  f("product.secondary.first_usability", "feedback", "Deep Dive", "How usable was your first secondary tool output?", ["How usable was your first track from Lyria?"], "LINEAR_SCALE", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", { toolSlot: "secondary_tool" }),
  f("product.primary.iterations", "feedback", "Deep Dive", "How many iterations did the primary output take?", ["How many iterations it took before the Nano Banana vision board felt complete?", "iterations before the vision board felt complete"], "SHORT_TEXT", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", { toolSlot: "primary_tool" }),
  f("product.secondary.iterations", "feedback", "Deep Dive", "How many iterations did the secondary output take?", ["How many iterations it took before the Lyria track felt complete?", "iterations before the track felt complete"], "SHORT_TEXT", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", { toolSlot: "secondary_tool" }),

  // ---- Feedback: F. Tool perception (independent 4-col grid!) ----
  f("feedback.tool_perception_grid", "feedback", "Deep Dive", "What's your perception of the following tools:", ["perception of the following tools"], "MULTIPLE_CHOICE_GRID", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", {
    options: ["Very positive", "Somewhat positive", "Somewhat negative", "Very negative"],
    rules: {
      columns: ["Very positive", "Somewhat positive", "Somewhat negative", "Very negative"],
      rows: ["Gemini", "ChatGPT", "Claude", "Copilot", "Meta AI", "Perplexity"],
    },
  }),
  f("feedback.preferred_tool", "feedback", "Deep Dive", "Based on this event, which of these generative AI tools do you prefer to use most in the future?", ["which of these generative AI tools do you prefer to use most in the future", "preferred generative AI tool"], "RADIO", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", {
    options: ["Gemini", "ChatGPT", "Claude", "Copilot", "Meta AI", "Perplexity"],
  }),

  // ---- Feedback: G. Ratings ----
  f("rating.overall_gemini", "feedback", "Ratings Section", "How was your overall experience using Google Gemini?", ["overall experience using Google Gemini"], "LINEAR_SCALE", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", { rules: { min: 1, max: 5 } }),
  f("rating.primary_output_quality", "feedback", "Ratings Section", "How well did the creative tool bring your concept to life?", ["How well did Nano Banana bring your dream concept to life?"], "LINEAR_SCALE", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", { toolSlot: "primary_tool", rules: { min: 1, max: 5 } }),
  f("rating.future_tool_likelihood", "feedback", "Ratings Section", "How likely are you to use the creative tool again in the future?", ["How likely are you to use Nano Banana again in the future?"], "LINEAR_SCALE", true, "PARTICIPANT_CONFIRMED_FEEDBACK", "", { toolSlot: "primary_tool", rules: { min: 1, max: 10 } }),

  // ---- Nomination (12 recurring patterns) ----
  f("ambassador.name", "nomination", "Ambassador Details", "Full Name", ["Full Name", "Ambassador Name"], "SHORT_TEXT", true, "AMBASSADOR_PROFILE", "name"),
  f("ambassador.email", "nomination", "Ambassador Details", "Registered Gmail Address", ["Registered Gmail Address", "Ambassador Gmail"], "EMAIL", true, "AMBASSADOR_PROFILE", "email"),
  f("ambassador.gid", "nomination", "Ambassador Details", "GID", ["GID", "Ambassador GID"], "SHORT_TEXT", true, "AMBASSADOR_PROFILE", "gid"),
  f("event.media_photos_videos", "nomination", "Event Media Upload", "Upload at least 3 photos or short videos from your event", ["Upload at least 3 photos or short videos"], "FILE_UPLOAD", true, "ACTUAL_EVENT_EVIDENCE"),
  f("event.session_recording", "nomination", "Event Media Upload", "Product Trial Session Recording (Drive Link)", ["Product Trial Session Recording", "Session Recording"], "URL", true, "ACTUAL_EVENT_EVIDENCE"),
  f("event.feedback_confirmation", "nomination", "Event Media Upload", "Feedback Form Confirmation", ["Feedback Form Confirmation"], "CHECKBOX", true, "ADMINISTRATOR_INPUT"),
  f("winner.participant_name", "nomination", "Would Play This Game", "Participant Name", ["Participant Name", "Selected Participant Name", "Nominee Name"], "SHORT_TEXT", true, "PARTICIPANT_PROFILE", "name"),
  f("winner.participant_email", "nomination", "Would Play This Game", "Participant Gmail", ["Participant Gmail", "Selected Participant Gmail", "Nominee Email"], "EMAIL", true, "PARTICIPANT_PROFILE", "email"),
  f("nomination.best_entry_details", "nomination", "Would Play This Game", "Details of the Best Entry", ["Details of the Best Entry", "Best Entry Justification"], "PARAGRAPH", true, "ADMINISTRATOR_INPUT"),
  f("nomination.overall_event_rating", "nomination", "Event Insights", "Overall Event Rating", ["Overall Event Rating"], "LINEAR_SCALE", true, "ADMINISTRATOR_INPUT"),
  f("nomination.participant_engagement", "nomination", "Event Insights", "How engaged were participants?", ["How engaged were participants"], "LINEAR_SCALE", true, "ADMINISTRATOR_INPUT"),
  f("nomination.promotional_channel", "nomination", "Event Insights", "Which promotional channel worked the best?", ["Which promotional channel worked the best"], "SHORT_TEXT", true, "ADMINISTRATOR_INPUT"),
];

export async function ensureDefaultTemplate() {
  const existing = await FormTemplate.findOne({ key: DEFAULT_TEMPLATE_KEY }).sort({ version: -1 });
  if (existing) return existing;
  return FormTemplate.create({
    key: DEFAULT_TEMPLATE_KEY,
    version: 1,
    name: "GSA Monthly Event Recurring Template",
    description: "Verified recurring question families from monthly GSA events. Always verified against each event's uploaded PDFs.",
    approved: true,
    approvedAt: new Date(),
    active: true,
    fields: DEFAULT_TEMPLATE_FIELDS,
    history: [{ at: new Date(), action: "seed", note: "Initial verified recurring families" }],
  });
}

export async function getActiveTemplate(key = DEFAULT_TEMPLATE_KEY) {
  await ensureDefaultTemplate();
  return FormTemplate.findOne({ key, approved: true, active: true }).sort({ version: -1 }).lean();
}

export async function saveTemplateVersion({
  key = DEFAULT_TEMPLATE_KEY,
  name,
  description = "",
  fields,
  approve = false,
  sourceEventId,
}) {
  const prev = await FormTemplate.findOne({ key }).sort({ version: -1 });
  const version = (prev?.version || 0) + 1;
  if (approve) {
    await FormTemplate.updateMany({ key, active: true }, { $set: { active: false } });
  }
  return FormTemplate.create({
    key,
    version,
    name: name || prev?.name || "Monthly Form Template",
    description: description || prev?.description || "",
    approved: !!approve,
    approvedAt: approve ? new Date() : undefined,
    active: !!approve,
    sourceEventId,
    fields,
    history: [
      ...(prev?.history || []),
      { at: new Date(), version, action: approve ? "approved" : "draft" },
    ],
  });
}

export async function approveTemplateById(templateId) {
  const tpl = await FormTemplate.findById(templateId);
  if (!tpl) return null;
  await FormTemplate.updateMany({ key: tpl.key, active: true }, { $set: { active: false } });
  tpl.approved = true;
  tpl.approvedAt = new Date();
  tpl.active = true;
  tpl.history.push({ at: new Date(), version: tpl.version, action: "approved" });
  await tpl.save();
  return tpl;
}

const sectionHeadingPattern =
  /^[^\p{L}\d]*(?:\d+[.,)]?\s*)?(?:[£®©A-Za-z{|}]{1,3}\s+)?(?:your details|ambassador details|your 2027 plan|build reflections|tools you used|.*deep dive|ratings section|event media upload|would play this game.*|event insights)$/iu;

const cleanSectionHeading = (raw = "") =>
  raw
    .replace(/^[^\p{L}]+/u, "")
    .replace(/^(?:\{?il|lil|A|£|®|©)\s+/i, "")
    .replace(/\s*\(.*\)\s*$/, "")
    .replace(/LyDeep/i, "Lyria Deep")
    .trim();

const boilerPlatePattern =
  /^(?:please use the same|if the email id|the participation points|will not be validated|note:|winner nomination|post-event guidelines|participants must fulfil|click to choose|accepts |size ?limit|saelimit|saolmit|#team|google student|product trial:|gemini\s+\d|<5\s|<p>|nde\b|“ii|\[oa|lv\)|ere\s+\d|very\s+somewhat|don't\s*$|positive\s+positive|used\s*$|1\s*=\s*|o\s+\d|\d+\.?\s*(?:pre-survey|google meet|participant feedback|1st|2nd|3rd|4th|5th)|0\s+(?:is|2n|gemini)|3\s+sth|0b\s|@|©\s*$|pp?\s*$|4\s*$|cd\s*$|b\s+perplexity|b\s+daily|b\s+weekly|b\s+chatgpt|b\s+copilot|3\s+claude|3\s+monthly|3\s+meta|db\s+chatgpt|bo\s+|oo\s+)/i;

const knownOptionPattern =
  /^(?:google gemini|gemini|ai ?mode|al ?mode|chatgpt|perplexity|claude|copilot|meta ai|other|multiple times a day|daily|once every 2-3 days|weekly|monthly|occasionally|\d+(?:st|nd|rd|th)\s*year)$/i;

const gridRowWord =
  /^(?:ai ?mode|al ?mode|gemini|claude|copilot|meta ?ai|meta ?al|chatgpt|perplexity)$/i;

const reflectionWrappedContinuation =
  /^(?:visual that surprised|output you had to fight|make the next build|one thing that came|one moment where|one thing you'd love|prompts that helped|important ones\.|paste the shareable|the prompt (?:you|or script)|everything\.|i confirm that all participants|submitted forms are counted|provide the video link|double-check that access|access is not restricted|link opens without|track's title,|how the vision board|room\.\)|\(.*\)|i\s+&\s*,|i\s+2\s*,|\|\s*accepts|\|\s*sae|\|\s*sao)/i;

const knownLabelPattern =
  /^(?:[^\p{L}\d]{0,3}\s*)?(?:full name|your gmail|your email|email id|email ld|phone number|college|year of study|branch|select state|city|ambassador(?:'s)? |gid\b|registered gmail|participant (?:name|gmail)|among the following|which area of your life|your 2027|what does your 2027|share the link|google document link|your nano banana|nano banana generation link|key follow-up prompts|your lyria|(?:\d+\s*)?the win\b|(?:\d+\s*)?the friction\b|(?:\d+\s*)?the (?:idea|ldea)\b|tools you used|how did you use above mentioned tools|had you used|how usable|how many iterations|what's your perception|based on this event|how was your overall|how well did|how likely are you|upload at least 3 photos|product trial session recording|feedback form confirmation|2027 (?:vision board|motivational track|plan)|details of the best entry|overall event rating|how engaged|which promotional channel)/i;

const isWrappedQuestionContinuation = (prevLine, nextLine) => {
  if (!nextLine || nextLine.length > 100) return false;
  if (/[.?)=*✱«]\s*$/.test(prevLine)) return false;
  if (knownLabelPattern.test(nextLine) || sectionHeadingPattern.test(nextLine)) return false;
  if (boilerPlatePattern.test(nextLine) || reflectionWrappedContinuation.test(nextLine)) return false;
  if (gridRowWord.test(nextLine) || knownOptionPattern.test(nextLine)) return false;
  return /^[a-z]/.test(nextLine) && (/[?*✱+=«]\s*$/.test(nextLine) || /\)\s*[*✱+=«]?\s*$/.test(nextLine));
};

export function parseDocumentBlocks(doc) {
  const sections = [];
  const questions = [];
  const descriptionFragments = [];
  const ignored = [];
  let currentSection = "";

  for (const page of doc.pages || []) {
    const rawLines = (page.text || "").split(/\r?\n/);
    for (let i = 0; i < rawLines.length; i++) {
      let raw = rawLines[i].trim();
      if (!raw || raw.length < 3) continue;
      if (sectionHeadingPattern.test(raw)) {
        currentSection = cleanSectionHeading(raw);
        sections.push({ document: doc.id, page: page.page, text: currentSection });
        continue;
      }
      if (gridRowWord.test(raw) || knownOptionPattern.test(raw)) {
        ignored.push({ document: doc.id, page: page.page, text: raw, kind: "option_or_grid_row" });
        continue;
      }
      if (reflectionWrappedContinuation.test(raw)) {
        if (questions.length) {
          const prev = questions.at(-1);
          prev.description = (prev.description ? prev.description + " " : "") + raw;
        }
        descriptionFragments.push({ document: doc.id, page: page.page, text: raw });
        continue;
      }
      if (boilerPlatePattern.test(raw) && !knownLabelPattern.test(raw)) {
        ignored.push({ document: doc.id, page: page.page, text: raw, kind: "boilerplate" });
        continue;
      }
      const isLabelStart = knownLabelPattern.test(raw);
      // Merge single wrapped question line (e.g. "Among the following... Select only" + "one. *")
      if (isLabelStart || /\?/.test(raw)) {
        let nextIdx = i + 1;
        while (nextIdx < rawLines.length && !rawLines[nextIdx].trim()) nextIdx++;
        const nextLine = nextIdx < rawLines.length ? rawLines[nextIdx].trim() : "";
        if (isWrappedQuestionContinuation(raw, nextLine)) {
          raw = raw + " " + nextLine;
          i = nextIdx;
        }
      }
      const markedRequired = /[*✱+=«]\s*$/.test(raw);
      const isQuestion = /\?\s*$/.test(raw) || /\?\s*[*✱+=«]+\s*$/.test(raw);
      if (markedRequired || isQuestion || isLabelStart) {
        questions.push({
          document: doc.id,
          page: page.page,
          section: currentSection,
          text: raw
            .replace(/^[^\p{L}\d]+/u, "")
            .replace(/[\s*✱+=«]+$/g, "")
            .replace(/\s+/g, " ")
            .trim(),
          raw,
          requiredHint: markedRequired,
          description: "",
        });
      } else if (raw.length <= 160 && questions.length && !/^(?:\d+[.)]\s)/.test(raw)) {
        // Attach short trailing lines as description context of previous question
        const prev = questions.at(-1);
        prev.description = (prev.description ? prev.description + " " : "") + raw;
        descriptionFragments.push({ document: doc.id, page: page.page, text: raw });
      }
    }
  }
  return { sections, questions, descriptionFragments, ignored };
}

function sectionMatches(tplSection, blockSection) {
  if (!tplSection) return true;
  if (!blockSection) return false;
  const ts = normText(tplSection);
  const bs = normText(blockSection);
  return bs.includes(ts) || ts.includes(bs);
}

export function matchFieldsToTemplate(kind, extractedFields, template) {
  const tplFields = (template?.fields || []).filter((tf) => tf.kind === kind);
  const matched = [];
  const modified = [];
  const newFields = [];
  const ambiguous = [];
  const matchedTemplateIds = new Set();

  for (const field of extractedFields || []) {
    if (field.type === "section") continue;
    const candidates = [];
    for (const tf of tplFields) {
      const names = [tf.label, ...(tf.aliases || [])];
      let bestScore = 0;
      for (const n of names) {
        const sc = similarity(field.question, n);
        if (sc > bestScore) bestScore = sc;
      }
      // Boost/disambiguate by section context (critical for ambassador vs participant Full Name / Email!)
      if (sectionMatches(tf.section, field.section)) bestScore += 0.12;
      else if (tf.section && field.section) bestScore -= 0.2;
      if (bestScore >= 0.72)
        candidates.push({
          tf,
          score: Math.min(1, bestScore),
          rawSim:
            bestScore -
            (sectionMatches(tf.section, field.section)
              ? 0.12
              : tf.section && field.section
                ? -0.2
                : 0),
        });
    }
    candidates.sort((a, b) => b.score - a.score);
    if (!candidates.length) {
      newFields.push({
        fieldId: field.id,
        question: field.question,
        section: field.section || "",
        page: field.page,
        status: "NEW",
      });
      continue;
    }
    if (
      candidates.length > 1 &&
      Math.abs(candidates[0].score - candidates[1].score) < 0.05 &&
      candidates[0].tf.canonicalId !== candidates[1].tf.canonicalId
    ) {
      ambiguous.push({
        fieldId: field.id,
        question: field.question,
        candidates: candidates.slice(0, 3).map((c) => c.tf.canonicalId),
        status: "AMBIGUOUS",
      });
      continue;
    }

    const best = candidates[0].tf;
    matchedTemplateIds.add(best.canonicalId);

    const diffs = [];
    const exactName = [best.label, ...(best.aliases || [])].some(
      (n) => normText(n) === normText(field.question),
    );
    if (!exactName && candidates[0].rawSim < 0.95) {
      diffs.push(`wording changed from "${best.label}"`);
    }
    const curType = field.fieldType || field.type;
    if (best.fieldType && curType && curType.toUpperCase() !== best.fieldType.toUpperCase() && !["SHORT_TEXT", "TEXT"].includes(curType.toUpperCase())) {
      diffs.push(`type: ${best.fieldType} → ${curType}`);
    }
    if (typeof best.required === "boolean" && typeof field.required === "boolean" && best.required !== field.required) {
      diffs.push(`required: ${best.required} → ${field.required}`);
    }
    if (best.rules?.min != null && field.rules?.min != null && (best.rules.min !== field.rules.min || best.rules.max !== field.rules.max)) {
      diffs.push(`scale: ${best.rules.min}-${best.rules.max} → ${field.rules.min}-${field.rules.max}`);
    }
    if (best.options?.length && field.options?.length) {
      const bo = best.options.map(normText).sort().join("|");
      const fo = field.options.map(normText).sort().join("|");
      if (bo !== fo) diffs.push("options changed");
    }
    const status =
      best.knownInconsistency
        ? "REVIEW_REQUIRED"
        : best.options?.length && ["RADIO", "CHECKBOX", "DROPDOWN"].includes(best.fieldType) && !field.options?.length
          ? "OPTIONS_UNKNOWN"
          : diffs.length
            ? "MODIFIED"
            : "MATCHED";
    const entry = {
      fieldId: field.id,
      canonicalId: best.canonicalId,
      question: field.question,
      templateLabel: best.label,
      section: field.section || best.section || "",
      page: field.page,
      score: Number(candidates[0].score.toFixed(2)),
      status,
      diffs,
      knownInconsistency: best.knownInconsistency || "",
      toolSlot: best.toolSlot || "",
    };
    if (status === "MATCHED") matched.push(entry);
    else modified.push(entry);
  }

  const notPresent = tplFields
    .filter((tf) => !matchedTemplateIds.has(tf.canonicalId))
    .map((tf) => ({
      canonicalId: tf.canonicalId,
      label: tf.label,
      section: tf.section,
      status: "NOT_PRESENT",
    }));

  return {
    matched,
    modified,
    newFields,
    ambiguous,
    notPresent,
    summary: {
      matched: matched.length,
      modified: modified.length,
      new: newFields.length,
      ambiguous: ambiguous.length,
      notPresent: notPresent.length,
    },
  };
}

const isTemplateFieldComplete = (tf) => {
  if (tf.knownInconsistency) return false;
  if (["RADIO", "CHECKBOX", "DROPDOWN"].includes(tf.fieldType))
    return Array.isArray(tf.options) && tf.options.length > 0;
  if (["MULTIPLE_CHOICE_GRID", "CHECKBOX_GRID"].includes(tf.fieldType))
    return (
      Array.isArray(tf.rules?.rows) &&
      tf.rules.rows.length > 0 &&
      Array.isArray(tf.rules?.columns) &&
      tf.rules.columns.length > 0
    );
  if (["LINEAR_SCALE", "RATING"].includes(tf.fieldType))
    return tf.rules?.min != null && tf.rules?.max != null;
  if (tf.fieldType === "FILE_UPLOAD")
    return tf.validation && Object.keys(tf.validation).length > 0;
  return true;
};

export function matchPageForSkip(kind, doc, pageNumber, template, usedIds = new Set()) {
  const tplFields = (template?.fields || []).filter((tf) => tf.kind === kind);
  if (!tplFields.length) return { canSkipAI: false, reason: "no_template_fields", fields: [] };
  const parsed = parseDocumentBlocks(doc);
  const pageBlocks = parsed.questions.filter((q) => q.page === pageNumber);
  if (!pageBlocks.length) return { canSkipAI: false, reason: "no_blocks_detected", fields: [] };

  const out = [];
  const seenIds = new Set();
  for (let i = 0; i < pageBlocks.length; i++) {
    const blk = pageBlocks[i];
    const candidates = [];
    for (const tf of tplFields) {
      const names = [tf.label, ...(tf.aliases || [])];
      let bestScore = 0;
      for (const n of names) {
        const sc = similarity(blk.text, n);
        if (sc > bestScore) bestScore = sc;
      }
      if (sectionMatches(tf.section, blk.section)) bestScore += 0.12;
      else if (tf.section && blk.section) bestScore -= 0.2;
      if (bestScore >= 0.72)
        candidates.push({
          tf,
          score: Math.min(1, bestScore),
          rawSim:
            bestScore -
            (sectionMatches(tf.section, blk.section)
              ? 0.12
              : tf.section && blk.section
                ? -0.2
                : 0),
        });
    }
    candidates.sort((a, b) => b.score - a.score);
    if (!candidates.length)
      return { canSkipAI: false, reason: "new_field_detected", fields: [] };
    if (
      candidates.length > 1 &&
      Math.abs(candidates[0].score - candidates[1].score) < 0.05 &&
      candidates[0].tf.canonicalId !== candidates[1].tf.canonicalId
    )
      return { canSkipAI: false, reason: "ambiguous_field_detected", fields: [] };

    const best = candidates[0].tf;
    if (seenIds.has(best.canonicalId))
      return { canSkipAI: false, reason: "duplicate_template_match", fields: [] };
    seenIds.add(best.canonicalId);

    const exactName = [best.label, ...(best.aliases || [])].some(
      (n) => normText(n) === normText(blk.text),
    );
    if (!exactName) return { canSkipAI: false, reason: "wording_changed", fields: [] };
    if (typeof best.required === "boolean" && blk.requiredHint !== best.required)
      return { canSkipAI: false, reason: "required_status_changed", fields: [] };
    if (!isTemplateFieldComplete(best))
      return { canSkipAI: false, reason: "incomplete_or_inconsistent_template", fields: [] };
    if (best.source === "CREATIVE_ARTIFACT")
      return { canSkipAI: false, reason: "creative_artifact_requires_ai", fields: [] };

    let baseId = `${kind}_${best.canonicalId.replace(/[^A-Za-z0-9_]/g, "_")}`.slice(0, 52);
    let fid = baseId;
    let n = 1;
    while (usedIds.has(fid)) fid = `${baseId}_${n++}`;
    usedIds.add(fid);

    out.push({
      id: fid,
      question: blk.text,
      description: blk.description || best.description || "",
      section: blk.section || best.section || "",
      type: best.fieldType || "SHORT_TEXT",
      required: !!best.required,
      uncertain: false,
      options: Array.isArray(best.options) ? [...best.options] : [],
      rules: best.rules ? structuredClone(best.rules) : {},
      validation: best.validation ? structuredClone(best.validation) : {},
      source: best.source || "MANUAL_REVIEW",
      mapping: best.mapping || "",
      artifactId: null,
      document: doc.id,
      page: pageNumber,
      confidence: 0.96,
    });
  }

  return { canSkipAI: true, reason: "all_blocks_matched", fields: out };
}
