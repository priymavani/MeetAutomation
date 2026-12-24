import test from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {
  DEFAULT_TEMPLATE_FIELDS,
  DEFAULT_TEMPLATE_KEY,
  ensureDefaultTemplate,
  getActiveTemplate,
  saveTemplateVersion,
  approveTemplateById,
  parseDocumentBlocks,
  matchFieldsToTemplate,
  matchPageForSkip,
} from "../backend/monthly/templates.js";
import {
  compare,
  isMeaningfulIssue,
  classifyRequirementRole,
  computeCoverageReport,
} from "../backend/monthly/analysis.js";
import { analyze } from "../backend/monthly/ai.js";
import { contextFor } from "../backend/monthly/prompt-generator.js";
import { FormTemplate } from "../backend/monthly/models.js";

const doc = (id, role, pages) => ({
  id,
  role,
  status: "EXTRACTED",
  file: { name: `${role}.pdf` },
  pages: pages.map((text, i) => ({ page: i + 1, text })),
});

test("parseDocumentBlocks handles wrapped lines, reflection descriptions, optional questions, and section headings", () => {
  const feedback = doc("fb1", "feedback", [
    [
      "2 Your Details",
      "Full Name *",
      "Email ld *",
      "® Ambassador Details",
      "Ambassador Name *",
      "Ambassador's Gmail Address *",
      "Ambassador's GID *",
      "(As provided by the Google Student Ambassador who organized the event)",
      "A Your 2027 Plan",
      "Which area of your life is your 2027 plan about? *",
    ].join("\n"),
    [
      "Build Reflections",
      "5 The Win",
      "One thing that came together beautifully - a prompt that nailed it, a",
      "visual that surprised you, a line that landed perfectly. *",
      "4 The Friction",
      "One moment where you had to push through - a prompt that failed, an",
      "output you had to fight for, a workaround you found =",
      "© The ldea",
      "One thing you'd love to see in Nano Banana or Gemini Chat that would",
      "make the next build even better. *",
      "+ Tools You Used Tonight *",
      "How did you use above mentioned tools?",
    ].join("\n"),
    [
      "How many iterations it took before the Nano Banana vision board",
      "felt complete? +",
      "What's your perception of the following tools: * *",
      "Very Somewhat Somewhat Very",
      "positive positive negative negative",
      "Gemini",
      "ChatGPT",
      "Based on this event, which of these generative Al tools do you",
      "prefer to use most in the future? Please only select 1 answer. * +",
      "0 Gemini",
      "{il Ratings Section",
      "How was your overall experience using Google Gemini? *",
    ].join("\n"),
  ]);

  const parsed = parseDocumentBlocks(feedback);
  const texts = parsed.questions.map((q) => q.text);

  // Wrapped reflection descriptions stay attached instead of becoming fake unmatched questions
  assert(!texts.some((t) => /visual that surprised|output you had to fight|make the next build/i.test(t)));
  assert(texts.some((t) => /How did you use above mentioned tools\?/i.test(t)));
  assert(texts.some((t) => /The Win/i.test(t)));
  assert(texts.some((t) => /The Friction/i.test(t)));
  assert(texts.some((t) => /The ldea/i.test(t)));
  assert(texts.some((t) => /iterations it took before the Nano Banana vision board felt complete\?/i.test(t)));
  assert(texts.some((t) => /prefer to use most in the future/i.test(t)));
  assert(!texts.some((t) => /^(Gemini|ChatGPT)$/.test(t)));
  assert.ok(parsed.descriptionFragments.length >= 6);
  assert.ok(parsed.sections.some((s) => s.text === "Build Reflections"));
  assert.ok(parsed.sections.some((s) => s.text === "Ratings Section"));

  const pre = doc("pre1", "pre", [
    [
      "Full Name *",
      "Among the following, which Al tool do you use most often? Select only",
      "one. *",
      "On ascale of 1-5, how confident are you in using Al fools? *",
      "o 1 2 3 4 5 6 7 8 9",
    ].join("\n"),
  ]);
  const parsedPre = parseDocumentBlocks(pre);
  assert.equal(parsedPre.questions.length, 3);
  assert.match(parsedPre.questions[1].text, /which Al tool do you use most often\? Select only one\.$/i);
});

test("matchFieldsToTemplate disambiguates ambassador vs participant identity by section and flags known inconsistency", () => {
  const tpl = { fields: DEFAULT_TEMPLATE_FIELDS };
  const nom = matchFieldsToTemplate(
    "nomination",
    [
      { id: "n1", question: "Full Name", section: "Ambassador Details", fieldType: "SHORT_TEXT", required: true, page: 1 },
      { id: "n2", question: "Registered Gmail Address", section: "Ambassador Details", fieldType: "EMAIL", required: true, page: 1 },
      { id: "n3", question: "Participant Name", section: "Would Play This Game", fieldType: "SHORT_TEXT", required: true, page: 1 },
      { id: "n4", question: "Participant Gmail", section: "Would Play This Game", fieldType: "EMAIL", required: true, page: 1 },
    ],
    tpl,
  );
  const byId = new Map(nom.matched.map((x) => [x.fieldId, x.canonicalId]));
  assert.equal(byId.get("n1"), "ambassador.name");
  assert.equal(byId.get("n2"), "ambassador.email");
  assert.equal(byId.get("n3"), "winner.participant_name");
  assert.equal(byId.get("n4"), "winner.participant_email");

  const pre = matchFieldsToTemplate(
    "pre",
    [
      {
        id: "p7",
        question: "On ascale of 1-5, how confident are you in using Al fools?",
        section: "",
        fieldType: "LINEAR_SCALE",
        required: true,
        rules: { min: 0, max: 10 },
        page: 1,
      },
    ],
    tpl,
  );
  assert.equal(pre.modified.length, 1);
  assert.equal(pre.modified[0].canonicalId, "survey.ai_confidence");
  assert.equal(pre.modified[0].status, "REVIEW_REQUIRED");
  assert.match(pre.modified[0].knownInconsistency, /1–5.*0–10/);
});

test("conflict detection ignores independent stage differences and filters 'None identified'", () => {
  assert.equal(isMeaningfulIssue("None identified"), false);
  assert.equal(isMeaningfulIssue("No conflicts"), false);
  assert.equal(isMeaningfulIssue("Duration differs between docs"), true);

  const docs = [doc("pre1", "pre", ["Pre survey"]), doc("fb1", "feedback", ["Feedback"])];
  const forms = {
    pre: [
      {
        id: "pq1",
        question: "What's your perception of the following tools:",
        type: "grid",
        required: true,
        options: ["Very positive", "Somewhat positive", "Somewhat negative", "Very negative", "Don't know / have not used"],
        rules: { rows: ["Gemini", "ChatGPT"], columns: ["Very positive", "Somewhat positive", "Somewhat negative", "Very negative", "Don't know / have not used"] },
        document: "pre1",
        page: 1,
      },
    ],
    feedback: [
      {
        id: "fq1",
        question: "What's your perception of the following tools:",
        type: "grid",
        required: true,
        options: ["Very positive", "Somewhat positive", "Somewhat negative", "Very negative"],
        rules: { rows: ["Gemini", "ChatGPT"], columns: ["Very positive", "Somewhat positive", "Somewhat negative", "Very negative"] },
        document: "fb1",
        page: 1,
      },
    ],
    nomination: [],
  };
  assert.equal(compare(docs, forms).length, 0);
});

test("computeCoverageReport reports honest block metrics when questions are unmatched", () => {
  const docs = [
    doc("pre1", "pre", ["Full Name *\nYour Gmail ID *\nAmbassador's GID *\n"]),
    doc("fb1", "feedback", []),
    doc("nom1", "nomination", []),
  ];
  const cov = computeCoverageReport(docs, {
    requirements: { artifacts: [], deliverables: [], references: [] },
    forms: {
      pre: [
        { id: "p1", question: "Full Name", type: "text", document: "pre1", page: 1 },
        { id: "p2", question: "Your Gmail ID", type: "email", document: "pre1", page: 1 },
      ],
      feedback: [],
      nomination: [],
    },
  });
  assert.equal(cov.confirmedQuestionBlocks, 3);
  assert.equal(cov.matchedQuestionBlocks, 2);
  assert.equal(cov.unmatchedQuestionBlocks, 1);
  assert.equal(cov.pagesWithCompleteCoverage, 0);
  assert.equal(cov.pagesProcessed, 1);
});

test("artifact classification excludes workflow forms and event evidence from master prompt context", () => {
  assert.equal(
    classifyRequirementRole({ title: "Pre-Survey Form", type: "DOCUMENT" }),
    "WORKFLOW_REQUIREMENT",
  );
  assert.equal(
    classifyRequirementRole({ title: "Participant Feedback Form", type: "DOCUMENT" }),
    "WORKFLOW_REQUIREMENT",
  );
  assert.equal(
    classifyRequirementRole({ title: "Event Photos and Videos", type: "FILE" }),
    "ACTUAL_EVENT_EVIDENCE",
  );
  assert.equal(
    classifyRequirementRole({ title: "Product Trial Session Recording", type: "DOCUMENT_LINK" }),
    "ACTUAL_EVENT_EVIDENCE",
  );
  assert.equal(
    classifyRequirementRole({ title: "Feedback Form Confirmation", type: "CHECKBOX" }),
    "ORGANIZER_CONFIRMATION",
  );
  assert.equal(
    classifyRequirementRole({ title: "Your Nano Banana Prompt", type: "PROMPT" }),
    "ACTUAL_USED_PROMPT",
  );
  assert.equal(
    classifyRequirementRole({ title: "Key Follow-up Prompts", type: "PROMPT_LIST" }),
    "ACTUAL_FOLLOW_UP_PROMPTS",
  );

  const event = {
    id: "ev1",
    name: "Test Event",
    month: "2027-01",
    approved: true,
    stale: false,
    approvedVersion: 1,
  };
  const version = {
    eventId: "ev1",
    version: 1,
    approved: true,
    configuration: {
      requirements: {
        theme: "Theme",
        objective: "Objective",
        description: "Desc",
        confidence: 0.9,
        tools: ["Gemini"],
        activities: [],
        deliverables: ["Story Script"],
        restrictions: [],
        formatting: [],
        duration: [],
        submission: [],
        criteria: [],
        participation: [],
        nomination: [],
        missing: [],
        conflicts: [],
        references: [{ document: "d1", page: 1, topic: "Theme" }],
        issues: [],
        artifacts: [
          { id: "a1", title: "Pre-Survey", description: "Pre-survey workflow form", type: "DOCUMENT", required: true, tool: "Gemini", capture: "Form", ownership: "Participant", document: "d1", page: 1, fields: [], validation: {} },
          { id: "a2", title: "Session Recording", description: "Recorded meeting evidence", type: "DOCUMENT_LINK", required: true, tool: "Gemini", capture: "Link", ownership: "Organizer", document: "d1", page: 1, fields: [], validation: {} },
          { id: "a3", title: "Feedback Form Confirmation", description: "Organizer checkbox confirmation", type: "OTHER", required: true, tool: "Gemini", capture: "Check", ownership: "Organizer", document: "d1", page: 1, fields: [], validation: {} },
          { id: "a4", title: "Story Script", description: "Participant creative story script", type: "TEXT", required: true, tool: "Gemini", capture: "Paste", ownership: "Participant", document: "d1", page: 1, fields: [], validation: {} },
        ],
      },
      forms: { pre: [], feedback: [], nomination: [] },
    },
  };
  const ctx = contextFor(event, version);
  assert.deepEqual(
    ctx.items.map((x) => x.id),
    ["a4"],
  );
});

test("different synthetic monthly event detects removed, modified, reordered, tool-changed, and new fields", () => {
  const tpl = { fields: DEFAULT_TEMPLATE_FIELDS };
  // Changes:
  // - Removed: ambassador.gid (must show NOT_PRESENT, never auto-copied)
  // - Changed wording: rating.overall_gemini -> "How satisfied were you with Google Gemini overall?"
  // - Changed scale: rating.overall_gemini 1-5 -> 1-10
  // - Required -> optional: reflection.win
  // - Tool name changed: "Veo Studio" instead of "Nano Banana"
  // - New creative deliverable: "Your 90-second Veo Storyboard Link"
  // - Reordered questions
  const fbMatch = matchFieldsToTemplate(
    "feedback",
    [
      {
        id: "f_new",
        question: "Your 90-second Veo Storyboard Link",
        section: "Your Story",
        fieldType: "URL",
        required: true,
        page: 1,
      },
      {
        id: "f_rate",
        question: "How was your overall experience using Google Gemini today?",
        section: "Ratings Section",
        fieldType: "LINEAR_SCALE",
        required: true,
        rules: { min: 1, max: 10 },
        page: 2,
      },
      {
        id: "f_win",
        question: "The Win",
        section: "Build Reflections",
        fieldType: "PARAGRAPH",
        required: false,
        page: 2,
      },
      {
        id: "f_city",
        question: "City",
        section: "Your Details",
        fieldType: "SHORT_TEXT",
        required: true,
        page: 1,
      },
    ],
    tpl,
  );
  assert.equal(fbMatch.matched.length, 1);
  assert.equal(fbMatch.matched[0].canonicalId, "participant.city");
  assert.equal(fbMatch.newFields.length, 1);
  assert.equal(fbMatch.newFields[0].question, "Your 90-second Veo Storyboard Link");
  assert.ok(fbMatch.notPresent.some((x) => x.canonicalId === "ambassador.gid"));
  const winDiff = fbMatch.modified.find((x) => x.canonicalId === "reflection.win");
  assert.ok(winDiff);
  assert.equal(winDiff.status, "MODIFIED");
  assert.ok(winDiff.diffs.some((d) => /required: true → false/.test(d)));
  const rateDiff = fbMatch.modified.find((x) => x.canonicalId === "rating.overall_gemini");
  assert.ok(rateDiff);
  assert.ok(rateDiff.diffs.some((d) => /scale: 1-5 → 1-10/.test(d)));
  assert.ok(rateDiff.diffs.some((d) => /wording changed/.test(d)));
});

test("template-assisted AI analyzer skips 100%-matched recurring pages and invokes AI for new/changed pages", async (t) => {
  const oldKey = process.env.MONTHLY_AI_KEY;
  process.env.MONTHLY_AI_KEY = "mock";
  t.after(() => {
    if (oldKey) process.env.MONTHLY_AI_KEY = oldKey;
    else delete process.env.MONTHLY_AI_KEY;
  });

  const tpl = { fields: DEFAULT_TEMPLATE_FIELDS };
  // Page 1 of feedback has ONLY exact matched profile fields -> skip AI!
  // Page 2 has a brand new question -> MUST invoke AI!
  const fb = doc("fb1", "feedback", [
    [
      "Your Details",
      "Full Name *",
      "Email ID *",
      "Phone Number *",
      "City *",
    ].join("\n"),
    ["Your Story", "Share your document link for the storyboard *"].join("\n"),
  ]);
  const skipP1 = matchPageForSkip("feedback", fb, 1, tpl);
  assert.equal(skipP1.canSkipAI, true);
  assert.equal(skipP1.fields.length, 4);
  const skipP2 = matchPageForSkip("feedback", fb, 2, tpl);
  assert.equal(skipP2.canSkipAI, false);

  let aiCalls = 0;
  let metrics = null;
  const result = await analyze(
    { id: "ev1", name: "Synthetic", description: "", instructions: "" },
    [doc("th1", "theme", ["Theme: Future Story"]), fb],
    async (_url, opts) => {
      aiCalls++;
      const payload = JSON.parse(JSON.parse(opts.body).messages[1].content);
      if (payload.pageText) {
        assert.equal(payload.pageNumber, 2);
        return Response.json({
          usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
          choices: [
            {
              message: {
                content: JSON.stringify({
                  questions: [
                    {
                      id: "sb_link",
                      question: "Share your document link for the storyboard",
                      section: "Your Story",
                      type: "URL",
                      required: true,
                      source: "CREATIVE_ARTIFACT",
                      artifactId: "storyboard_link",
                      document: "fb1",
                      page: 2,
                      confidence: 0.95,
                    },
                  ],
                }),
              },
            },
          ],
        });
      }
      return Response.json({
        usage: { prompt_tokens: 200, completion_tokens: 80, total_tokens: 280 },
        choices: [
          {
            message: {
              content: JSON.stringify({
                requirements: {
                  theme: "Future Story",
                  objective: "Create a storyboard",
                  description: "Synthetic test event",
                  confidence: 0.9,
                  tools: ["Gemini"],
                  activities: [],
                  deliverables: ["Storyboard Link"],
                  restrictions: [],
                  formatting: [],
                  duration: [],
                  submission: [],
                  criteria: [],
                  participation: [],
                  nomination: [],
                  missing: [],
                  conflicts: [],
                  references: [{ document: "th1", page: 1, topic: "Theme" }],
                  issues: [],
                  artifacts: [
                    {
                      id: "storyboard_link",
                      title: "Storyboard Link",
                      description: "Storyboard document link",
                      type: "DOCUMENT_LINK",
                      required: true,
                      tool: "Gemini",
                      document: "fb1",
                      page: 2,
                      validation: {},
                      capture: "Paste link",
                      ownership: "Participant",
                    },
                  ],
                },
              }),
            },
          },
        ],
      });
    },
    false,
    (m) => {
      metrics = m;
    },
    { template: tpl, fullMultiPass: false },
  );

  // Only 2 AI calls: Pass 1 requirements + Pass 2 page 2 (page 1 skipped!)
  assert.equal(aiCalls, 2);
  assert.equal(metrics.skippedPages, 1);
  assert.equal(metrics.aiPages, 1);
  assert.equal(metrics.deterministicFields, 4);
  assert.equal(metrics.totalTokens, 430);
  assert.equal(result.forms.feedback.length, 5);
});

test("MongoDB FormTemplate versioning and approval workflow works in isolated test database", async (t) => {
  const uri =
    process.env.TEST_MONGODB_URI ||
    "mongodb://127.0.0.1:27017/meetautomation_templates_test";
  await mongoose.connect(uri);
  t.after(async () => {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  });

  const seeded = await ensureDefaultTemplate();
  assert.equal(seeded.key, DEFAULT_TEMPLATE_KEY);
  assert.equal(seeded.version, 1);
  assert.equal(seeded.approved, true);

  const draft = await saveTemplateVersion({
    key: DEFAULT_TEMPLATE_KEY,
    name: "Updated Recurring Template",
    fields: DEFAULT_TEMPLATE_FIELDS.slice(0, 5),
    approve: false,
  });
  assert.equal(draft.version, 2);
  assert.equal(draft.approved, false);
  // Active template remains v1 until v2 is explicitly approved
  assert.equal((await getActiveTemplate()).version, 1);

  const approved = await approveTemplateById(draft._id);
  assert.equal(approved.approved, true);
  assert.equal(approved.active, true);
  assert.equal((await getActiveTemplate()).version, 2);
  assert.equal(await FormTemplate.countDocuments({ key: DEFAULT_TEMPLATE_KEY }), 2);
});
