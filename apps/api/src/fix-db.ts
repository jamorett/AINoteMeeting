import { db } from './db/connection.js';
import { sql } from 'drizzle-orm';

async function fix() {
  console.log('Applying manual schema fixes...');
  try {
    try {
      await db.execute(sql`CREATE TYPE "public"."plan_tier" AS ENUM('free', 'pro');`);
      await db.execute(sql`ALTER TABLE "organizations" ADD COLUMN "plan_tier" "plan_tier" DEFAULT 'free' NOT NULL;`);
      await db.execute(sql`ALTER TABLE "organizations" ADD COLUMN "revenuecat_app_user_id" varchar(255);`);
      await db.execute(sql`ALTER TABLE "meetings" ADD COLUMN "share_token" varchar(128);`);
      await db.execute(sql`ALTER TABLE "meetings" ADD CONSTRAINT "meetings_share_token_unique" UNIQUE("share_token");`);
      console.log('Added missing columns successfully.');
    } catch (e: any) {
      console.log('Columns already exist or error:', e.message);
    }
    console.log('Truncated meetings table.');
    await db.execute(sql`
      CREATE TABLE IF NOT EXISTS "folders" (
        "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
        "org_id" uuid NOT NULL,
        "name" varchar(255) NOT NULL,
        "description" text,
        "created_at" timestamp with time zone DEFAULT now() NOT NULL,
        "updated_at" timestamp with time zone DEFAULT now() NOT NULL
      );
    `);
    console.log('Table folders created.');

    await db.execute(sql`
      ALTER TABLE "meetings" ADD COLUMN IF NOT EXISTS "folder_id" uuid;
    `);
    console.log('Column folder_id added to meetings.');

    try {
      await db.execute(sql`
        ALTER TABLE "folders" ADD CONSTRAINT "folders_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
      `);
    } catch (e) {}
    
    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS "idx_folders_org_id" ON "folders" USING btree ("org_id");
    `);

    try {
      await db.execute(sql`
        ALTER TABLE "meetings" ADD CONSTRAINT "meetings_folder_id_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."folders"("id") ON DELETE set null ON UPDATE no action;
      `);
    } catch (e) {}

    await db.execute(sql`
      CREATE INDEX IF NOT EXISTS "idx_meetings_folder_id" ON "meetings" USING btree ("folder_id");
    `);

    console.log('Database fixed successfully.');
    process.exit(0);
  } catch (err) {
    console.error('Failed to fix database', err);
    process.exit(1);
  }
}

fix();
