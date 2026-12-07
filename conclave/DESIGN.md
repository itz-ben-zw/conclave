# Conclave Design System

Status: **v1 working direction**. This is a product design contract, not permission to redesign existing screens without a scoped task.

## Product character

Conclave is a shared room where humans and multiple AI agents think together. The interface should feel like a thoughtful collaboration workspace: calm, precise, legible and alive with activity. It is not a ChatGPT clone, a terminal skin or a marketing landing page.

The visual hierarchy should make three things immediately understandable:

1. **Where am I?** The current room, its purpose and its participants.
2. **Who is doing what?** Human and agent authorship, thinking/running/waiting/error states, and turn order.
3. **What happened?** A readable, chronological conversation and a trustworthy record of room activity.

## Design principles

- **Conversation first:** Messages and their context are the primary content. Controls support the conversation rather than compete with it.
- **Multi-agent clarity:** Every agent has a consistent identity treatment (name, provider/model metadata where useful, and a restrained accent). Never rely on color alone to identify a speaker.
- **Visible orchestration:** Show meaningful states such as queued, thinking, responding, paused, failed and completed. Do not imply an agent is working when it is not.
- **Progressive disclosure:** Keep common actions close to the work; place advanced configuration, provider details and memory management behind deliberate secondary surfaces.
- **Information density with breathing room:** Support long sessions and several participants without turning the UI into a wall of cards.
- **Trust over theatrics:** Prefer clear timestamps, source attribution, retry explanations and explicit controls over flashy animation.
- **Responsive by design:** On small screens, preserve the conversation and essential actions; move secondary navigation and configuration into compact, accessible surfaces.

## Visual language

- **Apple-inspired direction:** use the restraint and clarity of Apple's software interfaces: warm near-white surfaces, soft neutral dividers, generous whitespace, precise typography, subtle rounded corners, and quiet interaction states. This is an original Conclave interface, not a replica of Apple, ChatGPT, Claude, or Gemini.
- **Chat-first simplicity:** the room conversation is the hero. Keep the composer obvious, participant identity clear, and orchestration controls compact. Put room memory, participant management and advanced settings behind progressive disclosure.
- **Navigation:** use a quiet desktop sidebar and a compact mobile navigation. Avoid dashboard card grids as the default landing experience.

- Use the existing application tokens and Tailwind theme as the implementation source of truth. Do not introduce a second, competing token system.
- Prefer a restrained neutral foundation with one consistent product accent. Agent accents may distinguish participants but must remain coordinated and accessible.
- Use semantic tokens for background, surface, border, text, muted text, focus, success, warning, danger and interactive states.
- Establish typography through a small, intentional type scale. Use tabular numerals for timestamps, counters and other aligned numeric data where appropriate.
- Keep spacing, radii, borders and elevation consistent. Avoid one-off values when a shared token or component exists.
- Use icons consistently. Prefer the icon library already installed in the project; do not mix unrelated icon styles.
- Motion should explain state changes or preserve spatial context. Keep it brief, purposeful and respectful of `prefers-reduced-motion`.

## Core interface patterns

### Room shell
- Make the current room and participant context easy to locate.
- Keep navigation, room actions and the conversation visually distinct.
- Avoid allowing settings or metadata panels to dominate the active discussion.

### Conversation timeline
- Preserve chronological order and clear speaker attribution.
- Visually distinguish human messages, agent messages, system events and errors.
- Support long responses, code, links and timestamps without horizontal overflow.
- Keep streaming/typing indicators subtle and truthful.

### Agent identity and state
- Identity must be consistent wherever an agent appears.
- Pair status labels or icons with color; never encode state through color alone.
- Do not show provider branding as if it were the agent's identity.

### Memory and settings
- Make memory scope and ownership explicit (agent-private, user or room-shared).
- Explain destructive actions and require confirmation where appropriate.
- Show source, confidence and expiry metadata when the underlying record provides it. Never fabricate provenance.

### Forms and dialogs
- Use persistent labels, clear validation and actionable error messages.
- Preserve entered values after recoverable errors.
- Ensure dialogs have keyboard focus management, Escape behavior where appropriate and an obvious close/cancel action.

## Accessibility baseline

- Target WCAG 2.2 AA for text and interactive contrast.
- All interactive functionality must be keyboard accessible with a visible focus indicator.
- Use semantic landmarks, headings, buttons and form labels.
- Announce important asynchronous status changes without flooding screen readers.
- Respect reduced motion and browser zoom.
- Do not use color, position, animation or icon shape as the sole carrier of meaning.

## Responsive checks

At minimum inspect:
- 360–390px mobile width.
- 768px tablet width.
- 1280px desktop width.
- 1440px wide desktop width.

Check for overflow, clipped controls, unreadable message widths, hidden primary actions and awkward panel stacking.

## Review checklist

Before shipping a UI change, confirm:
- The design supports the actual user task and room workflow.
- Existing routes, labels and form/API contracts remain intact unless intentionally changed.
- Loading, empty, error, success and disabled states are designed.
- Human and agent messages are distinguishable without color alone.
- Keyboard, focus, contrast and reduced-motion behavior are covered.
- Mobile, tablet and desktop layouts have been inspected.
- Screenshots contain synthetic data only.
