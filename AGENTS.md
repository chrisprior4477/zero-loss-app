<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Publishing fixes

When the owner asks to fix Zero Loss, publish the verified changes by default. Push to the `openai-homepage-experiment` branch on GitHub and confirm Vercel serves that commit at https://zero-loss-app-git-openai-homepage-experiment-zero-loss.vercel.app/. Honor explicit requests for local-only work or a different destination.

# MVP testing

Read and follow `.cursor/rules/mvp-demo-testing.mdc` for the owner's standing demo-testing permissions and feature-preservation requirements.

Read and follow `.cursor/rules/demo-purchase-policy.mdc` for the owner's site-wide no-demo-quota and no-customer-ticket-cap policy. Preserve the required financial and security safeguards.

# Ticket geometry

Read and follow `.cursor/rules/ticket-geometry.mdc` whenever creating or editing ticket-style UI. The approved shape has inward circular cutouts at all four corners, not 45-degree cuts.

# Design walkthroughs

Read and follow `.cursor/rules/design-walkthroughs.mdc` when showing proposed changes for review.
