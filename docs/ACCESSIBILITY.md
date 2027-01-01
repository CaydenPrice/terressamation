# Accessibility Statement

**Effective date:** December 31, 2026

**Plain-language notice:** This statement explains how this free, open-source project approaches accessibility. It is not legal advice, and rights that disability or equality law gives you still apply.

The same statement is on the website at `#/accessibility`. Questions or feedback: <kidder797@gmail.com> with the subject “Terressamation accessibility”.

## Our commitment

Terressamation aims to be usable by as many people as possible, including people who use a keyboard, a screen reader, screen magnification, voice control, or reduced motion. We aim to meet the Web Content Accessibility Guidelines (WCAG) 2.2 Level AA for the studio web app.

**Current status: partially conformant.** We have built and checked the core pages against WCAG 2.2 AA practices, but an independent external audit has not been done yet. We describe known limits below instead of claiming full conformance.

## Accessibility features in the app

- **Skip link:** A “Skip to main content” link is the first focusable item so keyboard and screen reader users can bypass the sidebar and banner.
- **Semantic structure:** One main landmark, navigation landmarks with labels, headings in order, and lists for menus and steps.
- **Visible focus:** Keyboard focus outlines on links, buttons, inputs, cards, and menu items. Components do not remove focus outlines.
- **Keyboard use:** Full keyboard use for the sidebar, pages, dialogs, forms, and chat. Press Escape to close dialogs and the mobile menu. The mobile menu moves focus into the sidebar, keeps focus inside while it is open, and returns focus to the menu button when it closes.
- **Dialogs:** Dialogs keep keyboard focus inside, make the rest of the page inert, return focus to the control that opened them, and expose `role="dialog"`, `aria-modal`, and a labelled title.
- **Page changes:** The active page is marked with `aria-current`, and page changes update the document title and move focus to the main content.
- **Forms:** Form fields have labels, required markers, help text, and error messages linked with `aria-describedby` and `aria-invalid`. Errors are announced to screen readers. The **Developers** API key form groups scopes in a labelled fieldset with checkboxes and uses a labelled expiry select with inline scope errors.
- **Builder tools:** Multi-select works with keyboard modifiers plus click (Shift/Ctrl/Cmd-click), and copy/cut/paste/duplicate have shortcuts listed in the `?` panel. The **Templates** drawer is a labelled dialog with a search field, focus trap, Escape close, and focus return. The **Checks** panel is a labelled popover with grouped issues and an accessible **Copy report** button. The publish preflight, version Compare, and import preview use dialogs with labelled titles and focus handling; the import preview requires explicit trust confirmation for Code steps.
- **Expression helpers:** Inspector text fields expose suggestion lists with a listbox and option roles, `aria-autocomplete="list"`, expanded state, and active-option tracking. Open suggestions by typing inside `{{ ... }}` or pressing `Ctrl/⌘+Space`; use Arrow Up/Down, Enter or Tab to accept, and Escape to close. A **Live preview** below a field with expressions uses a polite live region, and syntax or evaluation errors use a status role. Suggestions and previews work with keyboard only.
- **Retention dialog:** The Runs page **Retention** button opens a labelled dialog with labelled **Keep last** and **Delete runs older than** controls, help text, and inline error feedback. Invalid values do not close the dialog.
- **Output data views:** Step output tabs use the ARIA tablist / tab / tabpanel pattern with Left/Right/Home/End arrow keys. Tables have captions, header cells, and labelled scroll regions; schema views use nested lists with type text, not color alone. **Copy JSON** is labelled.
- **Links and status:** The Variables page uses real links to **Connections** and **Developers**. Live workflow cards give each **Open form**, **Open chat**, and **Test webhook** link an accessible name with the workflow name, and the run detail **Copy link** button announces when the link is copied.
- **Status messages:** Toasts and status messages use live regions so screen readers announce success and error updates without moving focus.
- **Chat:** The chat page uses a log region for new messages, and forms and chat support keyboard submission.
- **Motion:** Motion respects `prefers-reduced-motion`: animations and transitions are reduced or turned off when you ask for less motion.
- **Zoom and reflow:** Layouts are responsive for small screens and larger text sizes, touch controls meet 44px targets on touch screens, and text does not rely on color alone. A formal 200% zoom audit across every page has not been completed yet.
- **Images and icons:** Images have alternative text. Many icons are paired with text labels or marked `aria-hidden`, but some older decorative icons may still be announced by some screen readers.
- **No distractions:** There is no autoplaying audio or video, no flashing content, and no time limit to finish a form.
- **Documentation:** The Documentation tab explains every node and includes the privacy statement in plain text.

**Useful shortcuts:** press Tab from the top of a page to reach the skip link. In the workflow builder press `N` or `/` to open the node library, and `?` to see the shortcut list. Press Escape to close menus and dialogs.

## Known limitations

- **Workflow canvas connections and box selection.** The visual canvas uses pointer drag actions to draw a connection between steps and to drag a selection box. You can add steps from the node library with a click or keyboard, select several steps with Shift/Ctrl/Cmd-click plus click, edit every setting in the inspector, and run workflows from the toolbar. Moving steps or drawing a new connection on the canvas without a pointer is not fully supported yet.
- **Third-party pages and content.** Provider sign-in pages, API consoles, and the GitHub Pages host are outside our control. AI-generated text and user-submitted form or chat messages come from workflow owners and users and may not be accessible.
- **Formal audit.** This statement is based on self-assessment. We have not yet completed an independent audit with people who use assistive technology, or a full screen-reader audit on physical devices and phones, or a formal 200% zoom audit across every new panel and data view.

## Standards and compatibility

We use WCAG 2.2 Level AA and WAI-ARIA authoring practices as our target. The app is built to work in current versions of Chrome, Edge, Firefox, and Safari, with screen readers such as NVDA, JAWS, VoiceOver, and TalkBack, and with operating system settings for reduced motion and larger text. The layout is responsive from small phone widths up to large desktops.

| Area | Target | How we check it |
| --- | --- | --- |
| Perceivable | Text contrast, resize text, alternatives for images | Color contrast review, semantic images and labels, responsive checks |
| Operable | Keyboard access, focus order, skip link, no traps | Manual keyboard pass, modal focus trap, escape handling, automated checks |
| Understandable | Clear labels, errors, consistent navigation, page titles | Form error messaging with `aria-describedby`, route titles, plain-language docs |
| Robust | Valid semantics, ARIA used only when needed, live regions | Source review and static accessibility tests in the self-check |

## Assessment and testing

This statement was prepared on December 31, 2026. We reviewed the app with a keyboard-only pass, checked heading order and landmarks, reviewed focus styles and color contrast, tested dialogs and mobile navigation, checked forms and chat with labels and live regions, and ran automated accessibility checks in the test suite. We also check pages in a real browser at phone and desktop widths. New panels and data views added since then (Checks, Templates drawer, version compare, import preview, retention, expression suggestions and previews, and JSON / Table / Schema tabs) have static accessibility tests and source review; they have not yet had a full screen-reader pass on physical devices or a dedicated 200% zoom audit.

## Feedback and enforcement

If you find a barrier, email <kidder797@gmail.com> with the subject “Terressamation accessibility”. Please include:

1. The page address.
2. What you tried to do.
3. Your device and browser.
4. The assistive technology you use, if any.

We aim to reply in a reasonable time and will fix confirmed issues as soon as we can. If you are not satisfied with our reply, you can use the equality, disability, or accessibility complaint process available where you live.

The app also shows this statement at `#/accessibility`. See [Usage guide](USAGE.md) and [Node reference](NODES.md).
