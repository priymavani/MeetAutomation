export function decemberForms(documents) {
  const forms = { pre: [], feedback: [], nomination: [] };
  const choices = [
    "Gemini",
    "ChatGPT",
    "Claude",
    "Copilot",
    "Meta AI",
    "Perplexity",
  ];
  function add(
    kind,
    page,
    question,
    type = "text",
    source = "PARTICIPANT_CONFIRMED_FEEDBACK",
    extra = {},
  ) {
    forms[kind].push({
      id: kind + (forms[kind].length + 1),
      question,
      type,
      source,
      page,
      document: documents.find((d) => d.role === kind)._id,
      confidence: 0.85,
      required: true,
      ...extra,
    });
  }
  function profile(kind, mapping, label, amb = false) {
    add(
      kind,
      1,
      label,
      mapping === "email" ? "email" : mapping === "phone" ? "phone" : "text",
      amb ? "AMBASSADOR_PROFILE" : "PARTICIPANT_PROFILE",
      { mapping },
    );
  }
  for (const kind of ["pre", "feedback"]) {
    profile(kind, "name", "Full Name");
    profile(kind, "email", "Registered Gmail");
    if (kind === "feedback") {
      for (const [k, label] of Object.entries({
        phone: "Phone Number",
        college: "College / University Name",
        year: "Year of study",
        branch: "Branch / Major",
        state: "State",
        city: "City",
      }))
        profile(kind, k, label);
      profile(kind, "name", "Ambassador Name", true);
    }
    profile(kind, "gid", "Ambassador GID", true);
    profile(kind, "email", "Ambassador Gmail", true);
  }
  add("pre", 1, "Which AI tool do you use most often?", "radio", undefined, {
    options: [
      "Google Gemini",
      "AI Mode",
      "ChatGPT",
      "Perplexity",
      "Claude",
      "Copilot",
      "Other",
    ],
  });
  add("pre", 1, "How frequently do you use AI tools?", "radio", undefined, {
    options: [
      "Multiple times a day",
      "Daily",
      "Once every 2–3 days",
      "Weekly",
      "Monthly",
      "Occasionally",
    ],
  });
  add(
    "pre",
    1,
    "How confident are you in using AI tools?",
    "rating",
    undefined,
    { rules: { min: 1, max: 5 } },
  );
  for (const kind of ["pre", "feedback"])
    add(
      kind,
      kind === "pre" ? 1 : 3,
      "What is your perception of these tools?",
      "grid",
      undefined,
      {
        rules: { rows: kind === "pre" ? ["AI Mode", ...choices] : choices },
        options: [
          "Very positive",
          "Somewhat positive",
          "Somewhat negative",
          "Very negative",
          ...(kind === "pre" ? ["Don't know / have not used"] : []),
        ],
      },
    );
  for (const [i, artifact] of [
    "2027 focus area",
    "One-line motto",
    "Detailed 2027 plan",
    "Gemini planning conversation link",
    "Google Document link",
    "Nano Banana generation prompt",
    "Actual Nano Banana session link",
    "Actual follow-up prompts",
    "Lyria generation prompt",
    "Shareable Lyria track link",
  ].entries())
    add(
      "feedback",
      i < 2 ? 1 : 2,
      artifact,
      /link/i.test(artifact) ? "url" : "paragraph",
      "GENERATED_ARTIFACT",
      { artifact, required: i !== 7 },
    );
  for (const question of [
    "The Win",
    "The Friction",
    "The Idea",
    "Tools you used tonight",
    "How did you use those tools?",
    "Had you used Nano Banana before this session?",
  ])
    add("feedback", 2, question, "paragraph", undefined, {
      required: !question.startsWith("How did"),
    });
  for (const question of [
    "Had you used Lyria before this session?",
    "How usable was your first Nano Banana output?",
    "How usable was your first Lyria track?",
  ])
    add("feedback", 3, question);
  for (const tool of ["Nano Banana", "Lyria"])
    add(
      "feedback",
      3,
      "How many iterations did you need with " + tool + "?",
      "number",
      undefined,
      { rules: { min: 0 } },
    );
  add("feedback", 3, "Preferred tool for future use", "radio", undefined, {
    options: choices,
  });
  for (const [i, q] of [
    "Overall Google Gemini experience",
    "How well did Nano Banana bring your concept to life?",
    "Likelihood of using Nano Banana again",
  ].entries())
    add("feedback", 3, q, "rating", undefined, {
      rules: { min: 1, max: i === 2 ? 10 : 5 },
    });
  for (const k of ["name", "email", "gid"])
    profile("nomination", k, "Ambassador " + k, true);
  add(
    "nomination",
    1,
    "Event photos or videos (supply three evidence links above)",
    "section",
    "ACTUAL_EVENT_EVIDENCE",
  );
  add(
    "nomination",
    1,
    "Session recording Drive link",
    "url",
    "ACTUAL_EVENT_EVIDENCE",
  );
  add(
    "nomination",
    1,
    "Feedback completion confirmation",
    "text",
    "ADMINISTRATOR_INPUT",
  );
  profile("nomination", "name", "Participant name");
  profile("nomination", "email", "Participant Gmail");
  for (const artifact of [
    "Vision board image",
    "Shareable Lyria track link",
    "Google Document link",
  ])
    add(
      "nomination",
      artifact.startsWith("Google") ? 2 : 1,
      artifact,
      artifact.includes("image") ? "file" : "url",
      "GENERATED_ARTIFACT",
      { artifact },
    );
  for (const q of [
    "Details of the best entry",
    "Overall event rating",
    "Participant engagement rating",
    "Best promotional channel",
  ])
    add("nomination", 2, q, "text", "ADMINISTRATOR_INPUT");
  return forms;
}
