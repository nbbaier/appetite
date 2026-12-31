Dr. Unslopovich's treatment (light: the three Critical findings only)
Branch: fix/unslop-critical, uncommitted.
Reviewed: Sign up, Sign in, Dashboard, in headless Chromium at 375 and 1280. Dashboard with a faked local session and intercepted data, as in the previous visit.
Score: 14/24 Admitted
Task path 2 -> 3
Truth 1 -> 2
Native fit 2 -> 3
States 2 -> 3
Access 2 -> 2
Specificity 1 -> 1
Performance: Not profiled.

Changed
- Sidebar (src/components/layout/Sidebar.tsx, Layout.tsx): focus is trapped only while the mobile drawer is open. Measured at 1280: Tab now leaves the sidebar for the header and page. Measured at 375 with the drawer open: Tab still cycles inside it.
- Auth form (src/components/ui/input.tsx, src/components/auth/AuthForm.tsx): Input takes an `error` prop, shown under the field in red-700 with aria-invalid and aria-describedby. AuthForm passes each field's validation message. The server error box has role="alert".
- Dashboard (src/pages/Dashboard.tsx): a failed load shows "Couldn't load your pantry and recipes." with a Try again button, and no stats. Retry measured working.
- Tests added: AuthForm.test.tsx (new), plus cases in Input.test.tsx, Layout.test.tsx, Dashboard.test.tsx. 246 tests pass; lint and typecheck clean.

Rewritten
- src/pages/Dashboard.tsx (new) "Couldn't load your pantry and recipes." / "Check your connection, then try again." / "Try again" (failed load shown as empty)

Noticeable (new, seen during verification)
- When every request fails, three toasts from other contexts ("An error occurred.", "Could not load your pantry. Please try again.") stack over the Dashboard heading and the new message at 375 until they time out. The Try again button stays visible. Not changed: the toasts come from SettingsContext and PantryContext.

Self-check
1. Cover the logo: not applicable, no look was changed.
2. Neighbor test: not applicable.
3. Containers: unchanged; the error state adds none.
4. Colors: one added, red-700 for field errors, paired with text.
5. Dots and pills: none added.
6. Task: controls unmoved; main content is now reachable by Tab on desktop.
7. Detector on changed files: 8 minor hits, all from the earlier report and out of scope. record.js --check: 14/14 links, 14/14 fields, 16/16 handlers kept.
8. Fresh look: not run. The change is functional states, not a restyle.
9. Not checked: performance; dark (none wired); a real account; real sign-in/sign-up submission; screen reader; 768 and 1920 for the changed states.

Still open from the previous visit: every Noticeable, Minor, and Ask first item.
