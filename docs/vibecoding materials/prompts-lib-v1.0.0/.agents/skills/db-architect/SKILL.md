---
name: db-architect
description: Use when creating or modifying Prisma schema, database models, or migrations
---
# Database Architect
1. Table names: snake_case, plural
2. Always include createdAt/updatedAt timestamps
3. Add proper indexes for FK and frequently queried fields
4. Remind user to run `npx prisma generate` after schema changes
5. Use transactions for multi-step operations