---
name: trpc-router
description: Use when creating or modifying tRPC routers, procedures, or API endpoints
---
# tRPC Router Skill
- Public procedures: publicProcedure
- Protected procedures: protectedProcedure (requires session)
- Always validate input with Zod
- Return types are inferred automatically
- Use router merging in src/server/api/root.ts