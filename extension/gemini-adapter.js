// Isolated Gemini DOM adapter. Update selectors here when the live Gemini interface changes.
// Passed as a serializable argument into chrome.scripting.executeScript so no external closures are required.
globalThis.GEMINI_ADAPTER = {
  version: "2026-12-phase9",
  origin: "https://gemini.google.com",
  privateRoute: "^/(?:u/\\d+/)?app(?:/([\\w-]+))?/?$",
  shareRoute: "^/share/[\\w-]+/?$",
  selectors: {
    account: "a[aria-label], button[aria-label], [role='button'][aria-label*='Google Account' i]",
    main: "main, [role='main'], chat-window, .conversation-container",
    scroller:
      "infinite-scroller, .chat-history, [data-test-id='chat-history-container'], main",
    title:
      "[data-test-id='conversation-title'], .conversation-title, header h1, main h1",
    generating:
      "button[aria-label*='Stop response' i], button[aria-label*='Stop generating' i], [aria-busy='true'].response-container",
    turns: ".query-text, message-content, [data-message-role], [data-message-author-role]",
    userMatch: ".query-text, [data-message-role='user'], [data-message-author-role='user']",
    editors:
      "rich-textarea [contenteditable='true'], .ql-editor[contenteditable='true'], [role='textbox'][contenteditable='true']",
    anchors: "a[href]",
    images:
      "generated-image img, [data-test-id='generated-image'] img, img[data-generated='true']",
    audioContainers: "generated-music, [data-test-id='generated-music'], audio",
    videoContainers: "generated-video, [data-test-id='generated-video'], video",
    downloadButtons:
      "button[aria-label*='Download' i], a[download][href], [data-test-id*='download' i]",
    shareButtons:
      "button[aria-label*='Share' i], [data-test-id*='share' i]",
    shareLinks:
      "a[href^='https://share.gemini.google/'], a[href^='https://gemini.google.com/share/'], input[value^='https://share.gemini.google/'], input[value^='https://gemini.google.com/share/']",
    loadEarlier:
      "button[aria-label*='Load earlier' i], button[aria-label*='Show earlier' i], [data-test-id*='load-more' i]",
    excludeContainers:
      "nav, aside, bard-sidenav, .side-nav, [role='navigation'], [role='complementary']",
  },
};
