# Chart

Stack: React 19, TypeScript, Vite (vite-plus), Tailwind CSS 4, Radix UI with shadcn-style components, Supabase, react-router 7
Platforms: web (app behind sign-in, plus a public landing page); used mostly on phones
Visits: on

## Top tasks
1. Find what to cook from what is in the pantry. Starts on the Dashboard ("What Can I Cook?"), continues in Recipes.
2. See what to use up: items expiring or running low. Starts on the Dashboard.

## Users and context
Home cooks, on a phone in the kitchen or in a shop, often one-handed. Weigh 375 wide and thumb reach above desktop.

## Brand
- Color: none fixed. Currently green, `--primary: 142.1 76.2% 36.3%` in `src/index.css`, with hard-coded emerald-600 in the header, sidebar, and auth form.
- Type: none fixed. Currently Nunito, loaded from Google Fonts in `src/index.css`.
- Keep: nothing. The owner said on 2026-12-31 that no part of the look is a brand decision; color, typeface, and the chef hat tile may all change. A change of visual identity still gets asked first.
- Style: none

## Accepted
- none

## Off limits
- none

## Notes
- The "Built with" logo row (`src/pages/LandingPage.tsx`) and the Bolt badge (`src/components/layout/Sidebar.tsx`) were a submission requirement of the hackathon this app was built for (owner, 2026-12-31). The hackathon was in 2025 and is long over, so the requirement no longer binds: they are leftovers and free to remove. Do not flag them as invented claims.
- The "Beta" pills are free to remove (owner, 2026-12-31).
- No dark theme is wired: `.dark` tokens exist in `src/index.css` but the class is never applied.
- Analytics: `web-vitals` in `src/main.tsx`. No ad SDK.
- Navigation: sidebar (drawer below `lg`) with Dashboard, Pantry, Recipes, Shopping List, Leftovers, AI Assistant, Settings.
- `docs/prd.md` calls the product "SmartRecipe"; the app calls itself Appetite.
