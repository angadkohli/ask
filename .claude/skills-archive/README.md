# Archived skills

These skills are installed but **not auto-loaded** (they live outside `.claude/skills/`,
so Claude Code doesn't read their descriptions every session). This keeps the active
set focused and reduces token/latency overhead.

## Restore one
```bash
mv .claude/skills-archive/<name> .claude/skills/<name>
```

## Archive one
```bash
mv .claude/skills/<name> .claude/skills-archive/<name>
```

Changes take effect on the next session.

## What's archived (26)
- **caveman, caveman-compress, caveman-review** — token-compression / terse review
- **brand-guidelines** — Anthropic brand styling
- **hyperframes, website-to-hyperframes** — HTML-to-video (heavy; restore for video ads)
- **ai-second-brain** — Obsidian/Karpathy-wiki personal knowledge setup
- **seo-backlinks, seo-cluster, seo-competitor-pages, seo-content, seo-content-brief,
  seo-dataforseo, seo-drift, seo-flow, seo-geo, seo-google, seo-hreflang, seo-image-gen,
  seo-images, seo-local, seo-maps, seo-plan, seo-programmatic, seo-sitemap, seo-sxo** —
  specialist SEO skills (the core SEO set stays active: seo, seo-ecommerce, seo-schema,
  seo-technical, seo-audit, seo-page)

## Active set (22)
Build: frontend-design, web-design-guidelines, react-best-practices, composition-patterns,
react-view-transitions, react-native-skills, theme-factory, canvas-design, webapp-testing, gstack
Ship: deploy-to-vercel, vercel-cli-with-tokens, vercel-optimize
Sell: copywriting, humanizer, seo, seo-ecommerce, seo-schema, seo-technical, seo-audit, seo-page
Infra: supermemory

Plus 3 plugins (superpowers, designer, social-media-manager) — see `.claude/settings.json`.
