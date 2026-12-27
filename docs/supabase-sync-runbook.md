# Supabase sync runbook

This runbook turns local pilot data into a backend-backed research dataset.

## 1. Create the schema

Run `supabase/schema.sql` in the Supabase SQL editor.

Important 2026 Supabase behavior:

- New tables may not be exposed to the Data API automatically.
- Enable RLS before granting exposed roles.
- Grant only the roles and privileges this app actually needs.

## 2. Create a private crop bucket

Create a private Storage bucket:

```sql
insert into storage.buckets (id, name, public)
values ('gyeol-crop-samples', 'gyeol-crop-samples', false)
on conflict (id) do nothing;
```

Do not make crop objects public. Do not create public URLs for pilot crops.

## 3. Configure env

Set these on the server:

```text
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_SYNC_TOKEN=
SUPABASE_CROP_BUCKET=gyeol-crop-samples
SUPABASE_CROP_RETENTION_DAYS=180
SUPABASE_SYNC_ALLOWED_ORIGINS=https://your-domain.com
```

Keep `SUPABASE_SERVICE_ROLE_KEY` server-only. Never prefix it with
`NEXT_PUBLIC_`.

Runtime validation requires:

- an HTTPS Supabase URL, except loopback HTTP for local development;
- a modern `sb_secret_...` key or a legacy three-part service-role JWT while migrating;
- a sync token of at least 32 characters with no surrounding whitespace.

`vercel env pull` writes placeholders for sensitive values. Values such as
`[sensitive]`, `[encrypted]`, or `[redacted]` are masks, not credentials. Never
upload a pulled mask back to Vercel and never use it to decide whether a secret
is valid.

Then verify the connection:

```bash
npm run supabase:check
```

The check confirms that the server-only Supabase key can reach every pilot table
and that the crop bucket exists and is private.

After changing a Vercel production secret, create a new production deployment.
Then verify `GET /api/sync` reports `configured: true`, an unauthenticated POST
returns 401, and an authenticated empty `dryRun` succeeds before enabling upload.

## 4. Dry-run from `/ops`

1. Open `/ops`.
2. Check the Supabase sync status pill.
3. Paste `SUPABASE_SYNC_TOKEN`.
4. Keep dry-run enabled.
5. Run sync and review warnings.

Expected early warnings:

- Fewer than 30 labels: threshold calibration only.
- Fewer than 30 crop samples: skip CNN training.
- No pilot notes: subgroup/device analysis will be weak.

## 5. Upload

Only disable dry-run after the warnings are understood.

The API uploads:

- `consent_events` by `id`
- `pilot_notes` by `id`
- `labels` by `client_id`
- Storage crop objects with `upsert: false`
- `crop_samples` metadata linked to consent event/version

Crop upload is blocked unless the latest `learning_crop` consent is granted.

A crop past its retention (`SUPABASE_CROP_RETENTION_DAYS` from capture, default 180) is not
uploaded either; the dry run reports how many. Crops already on the server past their date
are not deleted by the sync: that is section 6.

## 6. Deletion and retention

For production, deletion must do all of the following:

- Remove or quarantine the Storage object.
- Set `crop_samples.deleted_at`.
- Set `exclude_reason` so future ML runs skip the sample.
- Keep an audit trail of the request and completion.
- Rebuild training manifests from non-deleted samples only.

Retention expiry is `/api/crops/expire`, run daily at 09:20 UTC by Vercel Cron
(`vercel.json`). For every crop past `retention_until` that is not already deleted, it
removes the Storage object, then sets `deleted_at` and, where none is set, `exclude_reason
= 'retention_expired'`. A row whose object could not be removed is left for the next run.
A row with no `retention_until` is judged by its capture time plus
`SUPABASE_CROP_RETENTION_DAYS` (default 180; a value below one day is held at one day). It
refuses every request until `CRON_SECRET` is set. It removes the image only: the
`crop_samples` row stays, marked deleted. It does not cover a participant's deletion
request, the audit trail of one, or rebuilding training manifests.

The same job deletes consumer usage records: `funnel_events` rows with `metadata.source =
'public-funnel'` whose `metadata.receivedAt` is 50 days old or more. The answer carries the count
as `usageDeleted`. Rows an operator uploaded (`ops-local`) stay. The two halves do not wait for
each other. `POST /api/funnel` stores nothing while `CRON_SECRET` is missing.

Until this is fully wired, keep crop sync limited to controlled pilots.

## Official references checked

- [Supabase changelog](https://supabase.com/changelog.md)
- [Supabase Next.js quickstart](https://supabase.com/docs/guides/getting-started/quickstarts/nextjs)
- [Supabase Storage standard uploads](https://supabase.com/docs/guides/storage/uploads/standard-uploads)
