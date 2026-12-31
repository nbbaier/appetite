Dr. Unslopovich's diagnosis
Verdict: On desktop the keyboard never gets past the sidebar, the sign-up form swallows its own errors, and a failed load congratulates you on a well-managed pantry.
Stack: React 19, Vite, Tailwind 4, Radix/shadcn, Supabase. Web app (profile: web app with source).
Reviewed: Landing, Sign in, Sign up, Dashboard. Tasks: create an account; see what is expiring and what can be cooked. Running app in headless Chromium at 375, 768, 1280, 1920. Landing and auth are the real pages. Dashboard was rendered with a faked local session and intercepted sample data (populated, empty, all requests failing), not a real account.
Score: 10/24 Intensive care  Task path 2 · Truth 1 · Native fit 2 · States 2 · Access 2 · Specificity 1
Performance: Not profiled. Static leads: Nunito loaded through a CSS @import from Google Fonts (src/index.css:1); a full-size Pexels JPEG fetched for a 48px thumbnail (src/pages/Dashboard.tsx:415).

Critical
- src/components/layout/Sidebar.tsx:55-72, src/components/layout/Layout.tsx:36 The mobile focus trap also runs on desktop, because onClose is always passed. At 1280, Tab stops at "Settings" and stays there (22 presses measured): it wraps to the hidden close button, which cannot take focus. Keyboard users cannot reach the header or any page content. -> Trap focus only while the drawer is open below lg.
- src/components/auth/AuthForm.tsx:50 formState.errors is never read, so validation failures show nothing. Submitting sign-up with a 3-character password and mismatched confirmation, or sign-in with a short password, does nothing visible. -> Render each field's error under the field, with aria-invalid and aria-describedby.
- src/pages/Dashboard.tsx:101-103 A failed load is logged and then rendered as data: every stat reads 0 and the card says "No items expiring soon. Your pantry is well managed!" The only signal is a toast reading "An error occurred." -> Add an error state with a retry, and show no numbers when there are none.

Noticeable
- src/pages/Dashboard.tsx:228, src/components/alerts/ExpirationMonitor.tsx:91 The monitor badge counts the 5 rows it was given, the stat tile counts the total: "5 items" beside "Expiring Soon 9". Same pattern at src/components/alerts/LowStockAlert.tsx:51. -> Pass the totals in.
- src/pages/Dashboard.tsx:202,493 An item expiring today is labelled "Expired"; the monitor calls the same day "Expires today". -> Use one formatter.
- src/pages/Dashboard.tsx:149-367 The same facts appear three times: expiring items in the monitor, a stat tile, and the Expiring Soon card; low stock in an alert and a tile; leftovers in an alert and a tile. At 375 the first recipe is several screens down. -> One expiring list, one count.
- src/pages/Dashboard.tsx:232 Six tiles in a five-column grid: labels truncate to "Pantry Ite...", "Total Reci...", "Expiring S..." at 1280 and the sixth tile wraps alone. Tiles are not links.
- src/components/ui/button.tsx:12, src/index.css:69-70 Primary button text is 3:1 on the green (needs 4.5). Also orange-600 on orange-50 at 3.38 (Dashboard.tsx:490, ExpirationMonitor.tsx:210), the name link at 3.3 and avatar initials at 2.46 (Header.tsx:55,66).
- src/index.css:4-41 No secondary-* or primary-* scale exists in the theme, so text-secondary-600/900, bg-secondary-50 and hover:text-primary-700 do nothing. Measured: "secondary" text is the body color. 19 files use them. Titles and their captions carry the same weight of ink.
- src/pages/Dashboard.tsx:212,395,430,444,501,516 A button nested inside a link (invalid, two tab stops in one). src/pages/Dashboard.tsx:152 "View Pantry" sets window.location.href and reloads the app. -> Button asChild around Link; navigate().
- src/components/layout/Layout.tsx:17-39 Escape does not close the mobile menu (measured).
- src/components/auth/AuthForm.tsx:145-180 No autocomplete on any field (email, new-password, current-password, name), so password managers guess.
- src/pages/Dashboard.tsx:413-416 A recipe with no image gets the same stock photo, presented as that dish. -> A neutral placeholder.
- src/pages/Dashboard.tsx:139-146, 232, 527 The generated dashboard: "Welcome back!" greeting, a stat row, bordered cards in a grid, and "quick actions" that repeat the sidebar. Sparkles for Can Cook (255, 374). Landing: a pulsing sparkle on the logo (LandingPage.tsx:36), "Features" as five cards with pill badges for titles (70), no view of the product.
- src/components/layout/Header.tsx:39 Two h1 on every app page ("Appetite" and the page title). Sidebar.tsx:90,120 nav inside nav. Sign in and Sign up have no h1.

Minor
- src/components/layout/Sidebar.tsx:145-151 "Powered by AI • Made with ❤️", "Version 1.0 • Beta". Beta pill in three places (Header.tsx:42, AuthForm.tsx:117).
- src/components/auth/AuthForm.tsx:109-114 "Welcome Back", "Your intelligent cooking companion awaits".
- src/components/auth/AuthForm.tsx:135 "Click 'Connect to Supabase' in the top right" points at a control this app does not have.
- src/pages/Dashboard.tsx:514 An empty pantry is told it is "well managed".
- src/pages/LandingPage.tsx:86-120 Logo row is unevenly spaced: images keep their width attribute while the height is overridden.
- src/index.css:30 --font-family-sans names Inter; the body uses Nunito. Dead token.
- src/components/alerts/LowStockAlert.tsx:114, src/pages/Dashboard.tsx:217 Arrows typed into link labels.

Ask first
- src/pages/LandingPage.tsx:80-121 "Built with" logo row (Bolt, Anthropic, Entri, Netlify, Supabase) and the Bolt badge in the sidebar (Sidebar.tsx:154). No Entri reference found in src or supabase. Keep, trim, or remove?
- src/pages/LandingPage.tsx:18 "share shopping lists": no sharing code found in src. Remove the claim or point me at the feature.
- Dashboard structure: replacing greeting, tiles, and quick actions with one "use it soon / cook tonight" view changes the main screen.

Worth keeping
- The can-cook card has real loading, error, and empty states, loaded separately so its failure stays local.
- Focus rings are visible and in the palette. Every control has a name. No horizontal overflow at any width.
- Nunito and the green are a recognisable start. Labels sit above inputs. The mobile drawer hides its links from Tab when closed.

Not checked
- Performance not profiled.
- Dashboard with a real account and real data; real sign-in and sign-up submissions (no credentials used, nothing sent to Supabase).
- Dark: no dark theme is wired (.dark is never applied), so nothing to check.
- 200% zoom: screenshots taken, not inspected.
- Screen reader pass; Lighthouse.
- Detector: 73 files scanned, 58 hits repo-wide, only those in scope triaged. It skips tests.
