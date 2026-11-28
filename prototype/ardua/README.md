# Ardua: PROTOTYPE (throwaway)

Polished prototype of the Phase 1 screens for the wayfinder ticket "What are the Phase 1 screens and flows?".
Not production code. Everything is fictional and in memory. Lives only on the `prototype/phase1-screens` branch.

```
cd prototype/ardua && npm install && npm run dev
```

The black bar at the bottom switches:
- **Who's looking:** Signed out · New User (setup) · Real User · Demo
- **Variants:** job details (overlay / side panel, also ← →) · list (cards / rows) · label (pill / dot) · accent (indigo / teal / amber)

Theme follows the system; the sidebar toggle overrides it. In job details, `j` / `k` move between jobs and `Esc` closes.
State is mirrored to the URL (e.g. `?mode=demo&screen=jobs&job=8&detail=panel`), so any view can be shared.
