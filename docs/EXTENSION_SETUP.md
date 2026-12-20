# Pair each authorized profile

Version 1.5.0 detects live controls even if the original click was missed or the microphone is unavailable. If the displayed email cannot be verified, use the popup to confirm the identity. Reopen tab in the report rechecks one account, preferring a matching open tab. It does not click Join.

For new workflows in 1.4.0, allow the pre-join page to settle and check that the microphone and camera are off. The extension clicks each clearly labeled English Turn off control at most once, only before joining an assigned meeting. Manually click Join or Ask to join. In 1.5.0 the extension checks identity separately and looks for a leave control plus another in-call control on two successive observations. Report the result manually if the layout or language prevents detection.

In Browsers choose Add browser, select your browser and use Copy address and Copy folder path. The popup suggests a browser and an editable profile label. Pairing and reconnecting automatically trigger discovery in version 1.2.0. Background requests inspect up to 20 Google session slots, stopping after three consecutive misses or repeats. Existing addresses are also checked individually when missing. The worker has a 40-second budget per scan. Google page changes, blocked requests, session gaps or authentication challenges can prevent detection. Use Accounts to add missing identities and verify manually when needed.

Open chrome://extensions, edge://extensions, brave://extensions or opera://extensions in the intended profile. Enable Developer mode and Load unpacked. Select the project's extension directory after npm installation. Pin MeetAutomation. Keep the folder in place.

In Browsers, copy the pairing key. Paste it into the popup, choose the actual browser, give the profile a distinct name, match the controller port and save. Wait for Connected. Clear the clipboard. Disconnect pauses the worker. Save reconnects it.

Chrome uses one instance per profile. For Edge, Opera and Brave, one paired instance discovers multiple signed-in accounts within a shared profile. The email is a Google account hint. Google may ignore it. Always check the account avatar and switch manually before proceeding. Never rely on account index.

Verification opens My Account. If expired, report sign-in required and use Accounts → Sign in. Enter credentials only on Google's own site. Reopen the popup on the assigned tab after login and enter the displayed email. Use Verify again as needed.

For a meeting task, automatic checks open a background Meet tab on an exact match. Use Show tab on the live report. If the status says Verify identity, check the email on the account page and confirm it in the popup. Check the identity again in Meet, then join or ask to join through Meet. Reopen the popup to record a request, denial, or actual participation. The extension checks the assigned URL and looks for a visible English leave button. For unsupported languages or markup, check the manual confirmation box only after observing that you are inside. Never confirm from the lobby. Report leaving or close the tab while connected. A browser going offline alone does not prove departure.
